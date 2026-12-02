import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, timingSafeEqual, createHash } from "node:crypto";

/**
 * Encryption for provider secrets stored in InviteSettings.
 *
 * AES-256-GCM, random 96-bit IV per value, the column name is bound as
 * additional authenticated data so a ciphertext cannot be moved to another
 * column. The key is derived with HKDF-SHA256 from INVITE_ENC_KEY (preferred)
 * or ADMIN_SECRET or AUTH_SECRET (the same secret that signs admin sessions). There is no default key: without one, encrypting and
 * decrypting both fail closed.
 *
 * Stored format: "v1:" + base64url(iv(12) | authTag(16) | ciphertext).
 * Rotating whichever of these is in use makes stored secrets unreadable; the
 * admin must enter them again.
 */
const VERSION = "v1";
const SALT = Buffer.from("lora-invite-settings-salt-v1");
const INFO = Buffer.from("lora-invite-settings-aes-256-gcm");
const MIN_KEY_LENGTH = 16;

export class InviteCryptoError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InviteCryptoError";
  }
}

function keyMaterial(): string {
  const raw = process.env.INVITE_ENC_KEY || process.env.ADMIN_SECRET || process.env.AUTH_SECRET || "";
  return raw.length >= MIN_KEY_LENGTH ? raw : "";
}

export function isEncryptionReady(): boolean {
  return keyMaterial() !== "";
}

function deriveKey(): Buffer {
  const material = keyMaterial();
  if (!material) throw new InviteCryptoError("Encryption key is not configured");
  return Buffer.from(hkdfSync("sha256", Buffer.from(material, "utf8"), SALT, INFO, 32));
}

export function encryptSecret(plain: string, context: string): string {
  const key = deriveKey();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(context, "utf8"));
  const ct = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${VERSION}:${Buffer.concat([iv, tag, ct]).toString("base64url")}`;
}

export function decryptSecret(stored: string, context: string): string {
  if (!stored) return "";
  const key = deriveKey();
  const [version, payload] = stored.split(":");
  if (version !== VERSION || !payload) throw new InviteCryptoError("Unsupported secret format");
  const raw = Buffer.from(payload, "base64url");
  if (raw.length < 12 + 16) throw new InviteCryptoError("Stored secret is corrupt");
  const iv = raw.subarray(0, 12);
  const tag = raw.subarray(12, 28);
  const ct = raw.subarray(28);
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(Buffer.from(context, "utf8"));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString("utf8");
  } catch {
    // Wrong key or tampered data. Never include any detail.
    throw new InviteCryptoError("Stored secret could not be decrypted");
  }
}

/** Constant-time string comparison (compares fixed-length SHA-256 digests). */
export function safeEqual(a: string, b: string): boolean {
  const ha = createHash("sha256").update(a).digest();
  const hb = createHash("sha256").update(b).digest();
  return timingSafeEqual(ha, hb);
}

/** "••••1234" style hint, only for secrets long enough that 4 characters reveal little. */
export function secretHint(value: string): string | null {
  if (value.length < 16) return null;
  return `••••${value.slice(-4)}`;
}
