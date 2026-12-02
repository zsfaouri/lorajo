/**
 * OPTIONAL personal-number WhatsApp bridge for LORA invitations.
 *
 * WARNING: sending invitations in bulk from a personal number can get that
 * number banned by WhatsApp. The official Meta WhatsApp Cloud API is the
 * recommended provider. Use this bridge only if you accept that risk.
 *
 * Security: BRIDGE_TOKEN is required (the server refuses to start without a
 * strong one, there is no default). Every endpoint except /healthz needs
 * "Authorization: Bearer <BRIDGE_TOKEN>". Tokens, phone numbers and message
 * text are never logged. Media is accepted only as base64 in the request, the
 * bridge never fetches URLs on behalf of a caller.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import path from "node:path";

import express, { type NextFunction, type Request, type Response } from "express";
import qrcode from "qrcode";
import pkg from "whatsapp-web.js";

const { Client, LocalAuth, MessageMedia } = pkg;

const bridgeToken = process.env.BRIDGE_TOKEN ?? "";
if (bridgeToken.length < 24) {
  console.error("BRIDGE_TOKEN is required and must be at least 24 characters. Refusing to start.");
  process.exit(1);
}

const port = Number(process.env.PORT || 4200);
const appBaseUrl = (process.env.APP_BASE_URL || "").replace(/\/+$/, "");
const inboundSecret = process.env.INBOUND_SECRET || "";
const sessionPath = process.env.WHATSAPP_SESSION_PATH || path.join(process.cwd(), ".wwebjs_auth");
const reconnectMs = Math.max(0, Number(process.env.BRIDGE_RECONNECT_MS || 15000));
const autoStart = process.env.BRIDGE_AUTO_START === "true";
const forwardInboundEnabled = Boolean(appBaseUrl && inboundSecret);

type BridgeState = {
  state: string;
  qrDataUrl: string;
  error: string;
  accountPhone: string;
  displayName: string;
  starting: boolean;
};

const state: BridgeState = { state: "idle", qrDataUrl: "", error: "", accountPhone: "", displayName: "", starting: false };
let client: InstanceType<typeof Client> | null = null;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

const digest = (v: string) => createHash("sha256").update(v).digest();

function authorize(req: Request, res: Response, next: NextFunction) {
  const header = req.header("authorization") ?? "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (given && timingSafeEqual(digest(given), digest(bridgeToken))) {
    next();
    return;
  }
  res.status(401).json({ error: "Unauthorized" });
}

function publicStatus() {
  return {
    provider: "personal",
    configured: true,
    state: state.state,
    qrDataUrl: state.qrDataUrl,
    accountPhone: state.accountPhone,
    displayName: state.displayName,
    error: state.error,
    mode: "bridge",
  };
}

async function forwardInbound(from: string, text: string) {
  if (!forwardInboundEnabled || !text.trim()) return;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(`${appBaseUrl}/api/whatsapp/inbound`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${inboundSecret}` },
      body: JSON.stringify({ phone: from, text: text.slice(0, 500) }),
      signal: controller.signal,
      redirect: "error",
    });
    if (!response.ok) console.warn(`Inbound forward rejected with status ${response.status}`);
  } catch {
    console.warn("Inbound forward failed");
  } finally {
    clearTimeout(timer);
  }
}

function scheduleReconnect(reason: string) {
  if (!reconnectMs || reconnectTimer || /logout|auth/i.test(reason)) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    void startClient();
  }, reconnectMs);
}

async function startClient() {
  if (client || state.starting) return publicStatus();
  state.starting = true;
  state.state = "starting";
  state.error = "";

  const next = new Client({
    authStrategy: new LocalAuth({ clientId: "lora-invitations", dataPath: sessionPath }),
    puppeteer: {
      headless: true,
      executablePath: process.env.PUPPETEER_EXECUTABLE_PATH || undefined,
      args: ["--no-sandbox", "--disable-setuid-sandbox", "--disable-dev-shm-usage", "--disable-gpu", "--no-first-run"],
    },
  });
  client = next;

  next.on("qr", async (qr: string) => {
    state.state = "qr";
    state.error = "";
    try {
      state.qrDataUrl = await qrcode.toDataURL(qr);
    } catch {
      state.error = "QR generation failed";
    }
  });
  next.on("authenticated", () => {
    state.state = "authenticated";
    state.error = "";
  });
  next.on("ready", () => {
    state.state = "ready";
    state.starting = false;
    state.qrDataUrl = "";
    state.accountPhone = next.info?.wid?.user ?? "";
    state.displayName = next.info?.pushname ?? "";
    state.error = "";
  });
  next.on("auth_failure", () => {
    state.state = "auth_failure";
    state.starting = false;
    state.error = "WhatsApp authentication failed";
    client = null;
  });
  next.on("disconnected", (reason: string) => {
    state.state = "disconnected";
    state.starting = false;
    state.error = "WhatsApp disconnected";
    client = null;
    scheduleReconnect(String(reason ?? ""));
  });
  next.on("message", (message: { from?: string; fromMe?: boolean; isStatus?: boolean; body?: string; selectedButtonId?: string }) => {
    if (message.fromMe || message.isStatus) return;
    const from = String(message.from ?? "");
    if (!/@c\.us$/i.test(from)) return; // ignore groups and broadcasts
    void forwardInbound(from.replace(/@c\.us$/i, ""), message.body || message.selectedButtonId || "");
  });

  next.initialize().catch(() => {
    state.state = "error";
    state.starting = false;
    state.error = "WhatsApp session failed to start";
    client = null;
    scheduleReconnect("error");
  });
  return publicStatus();
}

const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "8mb" }));

app.get("/healthz", (_req, res) => {
  res.json({ ok: true, state: state.state });
});

app.get("/api/whatsapp/status", authorize, (_req, res) => {
  res.json(publicStatus());
});

app.post("/api/whatsapp/start", authorize, async (_req, res) => {
  res.json(await startClient());
});

app.post("/api/whatsapp/send", authorize, async (req, res) => {
  if (state.state !== "ready" || !client) {
    res.status(409).json({ error: `Personal WhatsApp is not ready (state: ${state.state})` });
    return;
  }
  const body = (req.body ?? {}) as Record<string, unknown>;
  const phone = typeof body.phone === "string" ? body.phone.replace(/\D/g, "") : "";
  const message = typeof body.message === "string" ? body.message : "";
  if (phone.length < 7 || phone.length > 15) {
    res.status(400).json({ error: "Invalid phone" });
    return;
  }
  if (!message || message.length > 4096) {
    res.status(400).json({ error: "Invalid message" });
    return;
  }
  try {
    const chatId = `${phone}@c.us`;
    let result: { id?: { _serialized?: string } | string };
    if (typeof body.mediaData === "string" && body.mediaData && typeof body.mediaMimeType === "string" && /^image\/(jpeg|png)$/.test(body.mediaMimeType)) {
      const media = new MessageMedia(body.mediaMimeType, body.mediaData, typeof body.mediaName === "string" ? body.mediaName.slice(0, 100) : "invitation");
      result = (await client.sendMessage(chatId, media, { caption: message })) as typeof result;
    } else {
      result = (await client.sendMessage(chatId, message)) as typeof result;
    }
    res.json({ ok: true, id: typeof result.id === "string" ? result.id : (result.id?._serialized ?? "") });
  } catch {
    res.status(502).json({ error: "WhatsApp could not send the message" });
  }
});

app.use((_err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  res.status(400).json({ error: "Bad request" });
});

app.listen(port, "0.0.0.0", () => {
  console.log(`LORA WhatsApp bridge listening on ${port}`);
  if (!forwardInboundEnabled) console.log("Inbound forwarding is off (set APP_BASE_URL and INBOUND_SECRET to enable replies).");
  if (autoStart) void startClient();
});

async function shutdown() {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  const current = client;
  client = null;
  if (current) await current.destroy().catch(() => undefined);
  process.exit(0);
}
process.on("SIGTERM", () => void shutdown());
process.on("SIGINT", () => void shutdown());
