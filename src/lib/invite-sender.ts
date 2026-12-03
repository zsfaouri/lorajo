/**
 * WhatsApp senders for invitations.
 *
 *  - manual:   no API. The admin opens a wa.me link and marks the guest as sent.
 *  - meta:     official WhatsApp Cloud API (recommended).
 *  - personal: a personal number through the optional bridge in /bridge (QR login).
 *  - openwa:   an OpenWA server.
 *  - pc:       the PC sender app. This site never calls it: messages are queued
 *              and the app pulls them (see invite-pc.ts), so send() is not used.
 *
 * Hardening: every network call has an AbortController timeout, secrets are
 * only ever placed in request headers, and every error that leaves this module
 * is redacted (see invite-redact.ts). Error text never contains a token.
 */
import { safeProviderError } from "@/lib/invite-redact";
import { publicAgent, secretValues, type Provider, type ResolvedSettings } from "@/lib/invite-settings";
import { buildWhatsAppUrl } from "@/lib/invite-template";

/** pc: the PC sender waits 3 to 5 seconds between messages by itself; 4000 is its average, used for time estimates. */
export const THROTTLE_MS: Record<Provider, number> = { manual: 0, meta: 200, personal: 3000, openwa: 3000, pc: 4000 };

const SEND_TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 30_000;
const STATUS_TIMEOUT_MS = 6_000;
/** WhatsApp image captions are limited to 1024 characters. */
export const MAX_CAPTION = 1024;

export class SendError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SendError";
  }
}

export type OutgoingMedia = { bytes?: Buffer; mimeType: string; name: string; url?: string };
export type SendRequest = { phone: string; message: string; media?: OutgoingMedia | null };
export type SendResult = { providerMessageId: string };

export type ProviderStatus = {
  provider: Provider;
  configured: boolean;
  state: string;
  qrDataUrl: string;
  accountPhone: string;
  displayName: string;
  error: string;
  mode: "cloud" | "bridge" | "manual" | "pc";
};

export interface InviteSender {
  readonly id: Provider;
  readonly throttleMs: number;
  isConfigured(): boolean;
  send(request: SendRequest): Promise<SendResult>;
  status(): Promise<ProviderStatus>;
  /** Starts a QR session where the provider supports it (personal bridge). */
  start(): Promise<ProviderStatus>;
}

const QR_RE = /^data:image\/png;base64,[A-Za-z0-9+/=]+$/;
/** Only a PNG data URL of sane size is passed to the browser. */
export function safeQr(value: unknown): string {
  return typeof value === "string" && value.length < 120_000 && QR_RE.test(value) ? value : "";
}

type Fetch = typeof fetch;

type CallOptions = { timeoutMs: number; secrets: string[]; fetchImpl: Fetch };

async function call(url: string, init: RequestInit, opts: CallOptions, errorFrom: (data: Record<string, unknown>) => unknown): Promise<Record<string, unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs);
  let response: Response;
  try {
    response = await opts.fetchImpl(url, { ...init, signal: controller.signal, cache: "no-store", redirect: "error" });
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") throw new SendError("The provider did not answer in time");
    throw new SendError("Could not reach the provider");
  } finally {
    clearTimeout(timer);
  }
  let data: Record<string, unknown> = {};
  try {
    const parsed: unknown = await response.json();
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) data = parsed as Record<string, unknown>;
  } catch {
    // non-JSON body
  }
  if (!response.ok) {
    throw new SendError(safeProviderError(errorFrom(data), opts.secrets, `Provider returned status ${response.status}`));
  }
  return data;
}

const digits = (v: string) => v.replace(/\D/g, "");

/* ------------------------------ manual ------------------------------ */

export type ManualPrepared = { url: string | null };

export function prepareManual(phone: string | null, message: string): ManualPrepared {
  return { url: phone ? buildWhatsAppUrl(phone, message) : null };
}

function manualSender(): InviteSender {
  return {
    id: "manual",
    throttleMs: 0,
    isConfigured: () => true,
    async send() {
      throw new SendError("The manual provider does not send automatically. Choose Meta, Personal or OpenWA in the settings.");
    },
    async status() {
      return { provider: "manual", configured: true, state: "manual", qrDataUrl: "", accountPhone: "", displayName: "Click-to-chat", error: "", mode: "manual" };
    },
    async start() {
      return this.status();
    },
  };
}

/* ------------------------------- meta ------------------------------- */

function metaSender(s: ResolvedSettings, fetchImpl: Fetch): InviteSender {
  const valid = /^v\d{1,2}\.\d{1,2}$/.test(s.graphVersion) && /^\d{5,30}$/.test(s.phoneNumberId) && s.accessToken.length > 0;
  const base = `https://graph.facebook.com/${s.graphVersion}/${s.phoneNumberId}`;
  const secrets = secretValues(s);
  const opts = (timeoutMs: number): CallOptions => ({ timeoutMs, secrets, fetchImpl });
  const authHeader = { Authorization: `Bearer ${s.accessToken}` };
  const metaError = (d: Record<string, unknown>) => (d.error as { message?: string } | undefined)?.message;

  // One upload per sender instance (one batch): Meta media ids stay valid for 30 days.
  let uploaded: { key: Buffer; id: string } | null = null;
  async function mediaId(media: OutgoingMedia): Promise<string> {
    if (uploaded && media.bytes && uploaded.key === media.bytes) return uploaded.id;
    if (!media.bytes) return "";
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", media.mimeType);
    form.append("file", new Blob([new Uint8Array(media.bytes)], { type: media.mimeType }), media.name || "invitation");
    const data = await call(`${base}/media`, { method: "POST", headers: authHeader, body: form }, opts(UPLOAD_TIMEOUT_MS), metaError);
    const id = typeof data.id === "string" ? data.id : "";
    if (!id) throw new SendError("Meta did not return a media id");
    uploaded = { key: media.bytes, id };
    return id;
  }

  async function postMessage(payload: Record<string, unknown>): Promise<string> {
    const data = await call(
      `${base}/messages`,
      { method: "POST", headers: { ...authHeader, "Content-Type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...payload }) },
      opts(SEND_TIMEOUT_MS),
      metaError,
    );
    const first = Array.isArray(data.messages) ? (data.messages[0] as { id?: string } | undefined) : undefined;
    return first?.id ?? "";
  }

  return {
    id: "meta",
    throttleMs: THROTTLE_MS.meta,
    isConfigured: () => valid,
    async send({ phone, message, media }) {
      if (!valid) throw new SendError("Meta WhatsApp Cloud API is not configured");
      const to = digits(phone);
      if (media) {
        const id = await mediaId(media);
        const image = id ? { id } : media.url ? { link: media.url } : null;
        if (!image) throw new SendError("The template image is not available");
        if (message.length <= MAX_CAPTION) {
          return { providerMessageId: await postMessage({ to, type: "image", image: { ...image, caption: message } }) };
        }
        // Caption too long for WhatsApp: image first, then the full text.
        await postMessage({ to, type: "image", image });
      }
      return { providerMessageId: await postMessage({ to, type: "text", text: { preview_url: true, body: message } }) };
    },
    async status() {
      const status: ProviderStatus = { provider: "meta", configured: valid, state: valid ? "configured" : "missing-config", qrDataUrl: "", accountPhone: s.senderPhone, displayName: "Meta WhatsApp Cloud API", error: "", mode: "cloud" };
      if (!valid) return { ...status, error: "Phone number ID and access token are required" };
      try {
        const data = await call(`${base}?fields=display_phone_number,verified_name`, { method: "GET", headers: authHeader }, opts(STATUS_TIMEOUT_MS), metaError);
        return {
          ...status,
          state: "ready",
          accountPhone: digits(typeof data.display_phone_number === "string" ? data.display_phone_number : "") || s.senderPhone,
          displayName: typeof data.verified_name === "string" ? safeProviderError(data.verified_name, secrets, "") || status.displayName : status.displayName,
        };
      } catch (err) {
        return { ...status, state: "error", error: err instanceof SendError ? err.message : "Connection test failed" };
      }
    },
    async start() {
      return this.status();
    },
  };
}

/* ----------------------- personal (bridge) ----------------------- */

function personalSender(s: ResolvedSettings, fetchImpl: Fetch): InviteSender {
  const base = s.bridgeUrl.replace(/\/+$/, "");
  const valid = base !== "" && s.bridgeToken !== "";
  const secrets = secretValues(s);
  const opts = (timeoutMs: number): CallOptions => ({ timeoutMs, secrets, fetchImpl });
  const headers = { Authorization: `Bearer ${s.bridgeToken}`, "Content-Type": "application/json" };
  const bridgeError = (d: Record<string, unknown>) => d.error;

  function toStatus(data: Record<string, unknown>): ProviderStatus {
    const src = typeof data.personal === "object" && data.personal !== null ? (data.personal as Record<string, unknown>) : data;
    const text = (v: unknown, max = 120) => (typeof v === "string" ? safeProviderError(v, secrets, "").slice(0, max) : "");
    return {
      provider: "personal",
      configured: true,
      state: text(src.state, 40) || "unknown",
      qrDataUrl: safeQr(src.qrDataUrl),
      accountPhone: digits(typeof src.accountPhone === "string" ? src.accountPhone : ""),
      displayName: text(src.displayName),
      error: text(src.error, 300),
      mode: "bridge",
    };
  }
  const missing: ProviderStatus = { provider: "personal", configured: false, state: "missing-config", qrDataUrl: "", accountPhone: "", displayName: "", error: "Bridge URL and bridge token are required", mode: "bridge" };
  const failed = (err: unknown): ProviderStatus => ({ ...missing, configured: true, state: "error", error: err instanceof SendError ? err.message : "Connection test failed" });

  return {
    id: "personal",
    throttleMs: THROTTLE_MS.personal,
    isConfigured: () => valid,
    async send({ phone, message, media }) {
      if (!valid) throw new SendError("The personal WhatsApp bridge is not configured");
      const body: Record<string, string> = { phone: digits(phone), message };
      if (media?.bytes) {
        body.mediaData = media.bytes.toString("base64");
        body.mediaMimeType = media.mimeType;
        body.mediaName = media.name;
      }
      const data = await call(`${base}/api/whatsapp/send`, { method: "POST", headers, body: JSON.stringify(body) }, opts(SEND_TIMEOUT_MS * 2), bridgeError);
      return { providerMessageId: typeof data.id === "string" ? data.id : "" };
    },
    async status() {
      if (!valid) return missing;
      try {
        return toStatus(await call(`${base}/api/whatsapp/status`, { method: "GET", headers }, opts(STATUS_TIMEOUT_MS), bridgeError));
      } catch (err) {
        return failed(err);
      }
    },
    async start() {
      if (!valid) return missing;
      try {
        return toStatus(await call(`${base}/api/whatsapp/start`, { method: "POST", headers }, opts(STATUS_TIMEOUT_MS * 2), bridgeError));
      } catch (err) {
        return failed(err);
      }
    },
  };
}

/* ------------------------------ openwa ------------------------------ */

function openwaSender(s: ResolvedSettings, fetchImpl: Fetch): InviteSender {
  const base = s.openwaApiUrl.replace(/\/+$/, "");
  const valid = base !== "";
  const secrets = secretValues(s);
  const opts = (timeoutMs: number): CallOptions => ({ timeoutMs, secrets, fetchImpl });
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (s.openwaApiKey) headers.api_key = s.openwaApiKey;
  const owError = (d: Record<string, unknown>) => d.message ?? d.error;
  const idOf = (d: Record<string, unknown>) => (typeof d.id === "string" ? d.id : typeof d._serialized === "string" ? d._serialized : "");

  return {
    id: "openwa",
    throttleMs: THROTTLE_MS.openwa,
    isConfigured: () => valid,
    async send({ phone, message, media }) {
      if (!valid) throw new SendError("OpenWA is not configured");
      const to = `${digits(phone)}@c.us`;
      if (media?.bytes) {
        const data = await call(
          `${base}/sendImage`,
          { method: "POST", headers, body: JSON.stringify({ args: { to, base64: `data:${media.mimeType};base64,${media.bytes.toString("base64")}`, filename: media.name || "invitation", caption: message } }) },
          opts(SEND_TIMEOUT_MS * 2),
          owError,
        );
        return { providerMessageId: idOf(data) };
      }
      const data = await call(`${base}/sendText`, { method: "POST", headers, body: JSON.stringify({ args: { to, content: message } }) }, opts(SEND_TIMEOUT_MS), owError);
      return { providerMessageId: idOf(data) };
    },
    async status() {
      const base0: ProviderStatus = { provider: "openwa", configured: valid, state: "missing-config", qrDataUrl: "", accountPhone: "", displayName: "", error: "OpenWA API URL is required", mode: "bridge" };
      if (!valid) return base0;
      try {
        const data = await call(`${base}/getConnectionState`, { method: "GET", headers }, opts(STATUS_TIMEOUT_MS), owError);
        const connected = data.connected === true || data.isConnected === true || data.state === "CONNECTED";
        const me = typeof data.me === "object" && data.me !== null ? (data.me as { id?: string; pushname?: string }) : {};
        return {
          ...base0,
          state: connected ? "ready" : "disconnected",
          qrDataUrl: safeQr(data.qrDataUrl ?? data.qr),
          accountPhone: digits((typeof me.id === "string" ? me.id : "").split("@")[0] ?? ""),
          displayName: typeof me.pushname === "string" ? safeProviderError(me.pushname, secrets, "").slice(0, 80) : "OpenWA session",
          error: connected ? "" : "OpenWA is not connected. Scan the QR code in the OpenWA dashboard.",
        };
      } catch (err) {
        return { ...base0, state: "error", error: err instanceof SendError ? err.message : "Connection test failed" };
      }
    },
    async start() {
      return this.status();
    },
  };
}

/* ----------------------------- pc sender ----------------------------- */

const PC_STATE_NOTE: Record<string, string> = {
  starting: "The PC sender is starting. Wait a moment.",
  qr: "The PC sender is waiting for the QR code to be scanned on the PC.",
  disconnected: "WhatsApp is disconnected on the PC. Look at the page the PC sender opened.",
};

/** Status only: the state comes from the PC sender's own heartbeats, nothing is called. */
function pcSender(s: ResolvedSettings): InviteSender {
  return {
    id: "pc",
    throttleMs: THROTTLE_MS.pc,
    isConfigured: () => s.pcKeySet,
    async send() {
      throw new SendError("With the PC sender, messages are queued and sent from the PC. Open an event and use Send there.");
    },
    async status() {
      const base: ProviderStatus = { provider: "pc", configured: s.pcKeySet, state: "missing-config", qrDataUrl: "", accountPhone: "", displayName: "", error: "Create a PC key first", mode: "pc" };
      if (!s.pcKeySet) return base;
      const agent = publicAgent(s);
      if (!agent.online) return { ...base, state: "offline", error: "The PC sender is offline. Start it on the PC." };
      const state = agent.state || "starting";
      return { ...base, state, accountPhone: state === "ready" ? agent.phone : "", displayName: state === "ready" ? agent.name : "", error: PC_STATE_NOTE[state] ?? "" };
    },
    async start() {
      return this.status();
    },
  };
}

export function createSender(settings: ResolvedSettings, fetchImpl: Fetch = fetch): InviteSender {
  switch (settings.provider) {
    case "pc":
      return pcSender(settings);
    case "meta":
      return metaSender(settings, fetchImpl);
    case "personal":
      return personalSender(settings, fetchImpl);
    case "openwa":
      return openwaSender(settings, fetchImpl);
    default:
      return manualSender();
  }
}
