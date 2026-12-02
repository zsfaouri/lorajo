/**
 * Provider errors can echo request data. Everything that is stored in the
 * database, logged or returned to the browser goes through here first.
 */
const MAX_ERROR_LENGTH = 300;

export function redactSecrets(text: string, secrets: readonly string[] = []): string {
  let out = text;
  for (const s of secrets) {
    if (s && s.length >= 4) out = out.split(s).join("[redacted]");
  }
  return out
    .replace(/Bearer\s+[A-Za-z0-9._~+/=-]+/gi, "Bearer [redacted]")
    .replace(/(access_token|api_key|apikey|token|key|secret)=([^&\s"']+)/gi, "$1=[redacted]")
    .replace(/\bEA[A-Za-z0-9]{40,}\b/g, "[redacted]") // Meta access token shape
    .replace(/https?:\/\/[^\s"']*@[^\s"']+/g, "[url]") // URLs with credentials
    .replace(/[\u0000-\u001F\u007F]+/g, " ")
    .trim();
}

/** Safe, short, single-line error text for storage and display. */
export function safeProviderError(message: unknown, secrets: readonly string[] = [], fallback = "Send failed"): string {
  const raw = typeof message === "string" ? message : message instanceof Error ? message.message : "";
  const cleaned = redactSecrets(raw, secrets);
  if (!cleaned) return fallback;
  return cleaned.length > MAX_ERROR_LENGTH ? `${cleaned.slice(0, MAX_ERROR_LENGTH)}...` : cleaned;
}
