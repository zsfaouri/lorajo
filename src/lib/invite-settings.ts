import type { PrismaClient } from "@prisma/client";

import { ApiError } from "@/lib/api-helpers";
import { str } from "@/lib/invite-api";
import { decryptSecret, encryptSecret, isEncryptionReady, secretHint } from "@/lib/invite-crypto";
import { pcAgentInfo, type PcAgentInfo } from "@/lib/invite-pc";
import { normalizePhone } from "@/lib/invite-phone";

/** pc = "WhatsApp from this PC": the PC sender app pulls queued messages (see invite-pc.ts). */
export const PROVIDERS = ["manual", "meta", "personal", "openwa", "pc"] as const;
export type Provider = (typeof PROVIDERS)[number];

export const SECRET_NAMES = ["accessToken", "bridgeToken", "openwaApiKey", "verifyToken", "appSecret", "inboundSecret"] as const;
export type SecretName = (typeof SECRET_NAMES)[number];

/** Database column per secret. The column name is also the AES-GCM context. */
export const SECRET_COLUMNS: Record<SecretName, string> = {
  accessToken: "accessTokenEnc",
  bridgeToken: "bridgeTokenEnc",
  openwaApiKey: "openwaApiKeyEnc",
  verifyToken: "verifyTokenEnc",
  appSecret: "appSecretEnc",
  inboundSecret: "inboundSecretEnc",
};

/** Optional environment fallbacks, used only when the database value is empty. */
const ENV_FALLBACK: Record<SecretName, string> = {
  accessToken: "META_ACCESS_TOKEN",
  bridgeToken: "PERSONAL_WHATSAPP_TOKEN",
  openwaApiKey: "OPENWA_API_KEY",
  verifyToken: "META_VERIFY_TOKEN",
  appSecret: "META_APP_SECRET",
  inboundSecret: "INVITE_INBOUND_SECRET",
};

export type ResolvedSettings = {
  provider: Provider;
  graphVersion: string;
  phoneNumberId: string;
  senderPhone: string;
  bridgeUrl: string;
  openwaApiUrl: string;
  accessToken: string;
  bridgeToken: string;
  openwaApiKey: string;
  verifyToken: string;
  appSecret: string;
  inboundSecret: string;
  /** Manual click-to-chat text gets a line with the guest's card link. */
  includeCardLinkInText: boolean;
  /** PC sender: whether a PC key exists (the key itself is never stored) and the last heartbeat. */
  pcKeySet: boolean;
  agent: Omit<PcAgentInfo, "online"> & { seenAtMs: number | null };
  /** Secrets that exist in the database but could not be decrypted (key changed or data altered). */
  unreadable: SecretName[];
  /** Which secrets currently come from environment variables. */
  fromEnv: SecretName[];
};

type Row = Partial<Record<string, unknown>> | null;

const asText = (v: unknown) => (typeof v === "string" ? v : "");

export function resolveSettings(row: Row): ResolvedSettings {
  const unreadable: SecretName[] = [];
  const fromEnv: SecretName[] = [];
  const secrets = {} as Record<SecretName, string>;
  for (const name of SECRET_NAMES) {
    const col = SECRET_COLUMNS[name];
    const stored = asText(row?.[col]);
    let value = "";
    if (stored) {
      try {
        value = decryptSecret(stored, col);
      } catch {
        unreadable.push(name);
      }
    }
    if (!value && !stored) {
      const envValue = process.env[ENV_FALLBACK[name]] ?? "";
      if (envValue) {
        value = envValue;
        fromEnv.push(name);
      }
    }
    secrets[name] = value;
  }
  const provider = (PROVIDERS as readonly string[]).includes(asText(row?.provider)) ? (asText(row?.provider) as Provider) : "manual";
  const agent = pcAgentInfo(row, 0);
  return {
    provider,
    graphVersion: asText(row?.graphVersion) || process.env.META_GRAPH_VERSION || "v23.0",
    phoneNumberId: asText(row?.phoneNumberId) || process.env.META_PHONE_NUMBER_ID || "",
    senderPhone: asText(row?.senderPhone) || process.env.WHATSAPP_SENDER_PHONE || "",
    bridgeUrl: asText(row?.bridgeUrl) || process.env.PERSONAL_WHATSAPP_API_URL || "",
    openwaApiUrl: asText(row?.openwaApiUrl) || process.env.OPENWA_API_URL || "",
    includeCardLinkInText: row?.includeCardLinkInText === true,
    pcKeySet: /^[0-9a-f]{64}$/.test(asText(row?.agentKeyHash)),
    agent: { state: agent.state, phone: agent.phone, name: agent.name, version: agent.version, seenAt: agent.seenAt, seenAtMs: agent.seenAt ? Date.parse(agent.seenAt) : null },
    ...secrets,
    unreadable,
    fromEnv,
  };
}

export async function loadSettings(prisma: PrismaClient): Promise<ResolvedSettings> {
  const row = await prisma.inviteSettings.findUnique({ where: { id: "main" } });
  return resolveSettings(row as Row);
}

/** All secret values currently known, for error redaction. */
export function secretValues(s: ResolvedSettings): string[] {
  return SECRET_NAMES.map((n) => s[n]).filter((v) => v.length > 0);
}

/** Live view of the PC sender for the browser: online means a heartbeat in the last 30 seconds. */
export function publicAgent(s: ResolvedSettings, now: number = Date.now()): PcAgentInfo {
  return pcAgentInfo({ agentSeenAt: s.agent.seenAt, agentState: s.agent.state, agentPhone: s.agent.phone, agentName: s.agent.name, agentVersion: s.agent.version }, now);
}

/** What the browser may see: booleans and short masked hints, never a secret. */
export function publicSettings(s: ResolvedSettings) {
  const secrets = Object.fromEntries(
    SECRET_NAMES.map((n) => [
      n,
      { set: s[n].length > 0, hint: s[n] ? secretHint(s[n]) : null, fromEnv: s.fromEnv.includes(n), unreadable: s.unreadable.includes(n) },
    ]),
  ) as Record<SecretName, { set: boolean; hint: string | null; fromEnv: boolean; unreadable: boolean }>;
  return {
    provider: s.provider,
    graphVersion: s.graphVersion,
    phoneNumberId: s.phoneNumberId,
    senderPhone: s.senderPhone,
    bridgeUrl: s.bridgeUrl,
    openwaApiUrl: s.openwaApiUrl,
    includeCardLinkInText: s.includeCardLinkInText,
    pcKeySet: s.pcKeySet,
    agent: publicAgent(s),
    secrets,
    encryptionReady: isEncryptionReady(),
  };
}

/* ---------- validation of the PUT body ---------- */

export function validateServiceUrl(raw: string, label: string): string {
  if (!raw) return "";
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ApiError(400, `${label} is not a valid URL`);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new ApiError(400, `${label} must start with https://`);
  }
  if (url.username || url.password) throw new ApiError(400, `${label} must not contain a username or password`);
  if (url.search || url.hash) throw new ApiError(400, `${label} must not contain a query string`);
  // Cloud metadata and link-local addresses are never a valid WhatsApp service.
  if (/^169\.254\./.test(url.hostname) || url.hostname === "metadata.google.internal") {
    throw new ApiError(400, `${label} is not allowed`);
  }
  return url.toString().replace(/\/+$/, "");
}

export type SettingsUpdate = {
  plain: Partial<{
    provider: Provider;
    graphVersion: string;
    phoneNumberId: string;
    senderPhone: string;
    bridgeUrl: string;
    openwaApiUrl: string;
    includeCardLinkInText: boolean;
  }>;
  /** New plaintext secret values (write-only). */
  secrets: Partial<Record<SecretName, string>>;
  clear: SecretName[];
};

export function parseSettingsUpdate(body: Record<string, unknown>): SettingsUpdate {
  const plain: SettingsUpdate["plain"] = {};
  if ("provider" in body) {
    if (typeof body.provider !== "string" || !(PROVIDERS as readonly string[]).includes(body.provider)) throw new ApiError(400, "Provider is invalid");
    plain.provider = body.provider as Provider;
  }
  const graph = str(body, "graphVersion", { max: 10, label: "Graph version" });
  if (graph !== undefined) {
    if (!/^v\d{1,2}\.\d{1,2}$/.test(graph)) throw new ApiError(400, "Graph version must look like v23.0");
    plain.graphVersion = graph;
  }
  const pnid = str(body, "phoneNumberId", { max: 30, label: "Phone number ID" });
  if (pnid !== undefined) {
    if (pnid && !/^\d{5,30}$/.test(pnid)) throw new ApiError(400, "Phone number ID must be digits only");
    plain.phoneNumberId = pnid;
  }
  const sender = str(body, "senderPhone", { max: 40, label: "Sender phone" });
  if (sender !== undefined) {
    if (!sender) plain.senderPhone = "";
    else {
      const n = normalizePhone(sender);
      if (!n) throw new ApiError(400, "Sender phone is not valid");
      plain.senderPhone = n;
    }
  }
  const bridge = str(body, "bridgeUrl", { max: 300, label: "Bridge URL" });
  if (bridge !== undefined) plain.bridgeUrl = validateServiceUrl(bridge, "Bridge URL");
  const openwa = str(body, "openwaApiUrl", { max: 300, label: "OpenWA URL" });
  if (openwa !== undefined) plain.openwaApiUrl = validateServiceUrl(openwa, "OpenWA URL");
  if ("includeCardLinkInText" in body) {
    if (typeof body.includeCardLinkInText !== "boolean") throw new ApiError(400, "includeCardLinkInText must be true or false");
    plain.includeCardLinkInText = body.includeCardLinkInText;
  }

  const secrets: SettingsUpdate["secrets"] = {};
  for (const name of SECRET_NAMES) {
    const v = str(body, name, { max: 600, label: name });
    if (v === undefined || v === "") continue; // empty means "leave unchanged"
    if (v.length < 8) throw new ApiError(400, `${name} is too short`);
    if (/\s/.test(v)) throw new ApiError(400, `${name} must not contain spaces`);
    secrets[name] = v;
  }

  let clear: SecretName[] = [];
  if ("clearSecrets" in body) {
    if (!Array.isArray(body.clearSecrets)) throw new ApiError(400, "clearSecrets must be a list");
    clear = body.clearSecrets.map((n) => {
      if (typeof n !== "string" || !(SECRET_NAMES as readonly string[]).includes(n)) throw new ApiError(400, "clearSecrets contains an unknown name");
      return n as SecretName;
    });
  }
  for (const n of clear) if (n in secrets) throw new ApiError(400, `Cannot set and clear ${n} in the same request`);

  if (Object.keys(plain).length === 0 && Object.keys(secrets).length === 0 && clear.length === 0) throw new ApiError(400, "Nothing to update");
  return { plain, secrets, clear };
}

/** Builds the database patch. Throws when secrets are supplied but no encryption key exists. */
export function buildSettingsPatch(update: SettingsUpdate): Record<string, string | boolean> {
  const patch: Record<string, string | boolean> = { ...update.plain };
  if (Object.keys(update.secrets).length > 0 && !isEncryptionReady()) {
    throw new ApiError(503, "Set INVITE_ENC_KEY, ADMIN_SECRET or AUTH_SECRET on the server before saving secrets");
  }
  for (const [name, value] of Object.entries(update.secrets) as [SecretName, string][]) {
    patch[SECRET_COLUMNS[name]] = encryptSecret(value, SECRET_COLUMNS[name]);
  }
  for (const name of update.clear) patch[SECRET_COLUMNS[name]] = "";
  return patch;
}
