import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { InviteCryptoError, decryptSecret, encryptSecret, isEncryptionReady, safeEqual, secretHint } from "@/lib/invite-crypto";

const KEY = "unit-test-key-0123456789abcdef";
const saved = { enc: process.env.INVITE_ENC_KEY, admin: process.env.ADMIN_SECRET };

beforeEach(() => {
  delete process.env.ADMIN_SECRET;
  process.env.INVITE_ENC_KEY = KEY;
});
afterEach(() => {
  if (saved.enc === undefined) delete process.env.INVITE_ENC_KEY;
  else process.env.INVITE_ENC_KEY = saved.enc;
  if (saved.admin === undefined) delete process.env.ADMIN_SECRET;
  else process.env.ADMIN_SECRET = saved.admin;
});

describe("secret encryption (AES-256-GCM, HKDF)", () => {
  it("round trips, including Arabic and long values", () => {
    for (const v of ["EAAGtoken1234567890", "كلمة سر 123", "x".repeat(600)]) {
      const enc = encryptSecret(v, "accessTokenEnc");
      expect(enc.startsWith("v1:")).toBe(true);
      expect(enc).not.toContain(v);
      expect(decryptSecret(enc, "accessTokenEnc")).toBe(v);
    }
  });

  it("uses a random IV: the same value encrypts differently every time", () => {
    const a = encryptSecret("same-secret-value", "accessTokenEnc");
    const b = encryptSecret("same-secret-value", "accessTokenEnc");
    expect(a).not.toBe(b);
  });

  it("detects tampering with the ciphertext, the tag and the IV", () => {
    const enc = encryptSecret("secret-value-12345", "accessTokenEnc");
    const raw = Buffer.from(enc.slice(3), "base64url");
    for (const index of [0, 13, raw.length - 1]) {
      const copy = Buffer.from(raw);
      copy[index] ^= 0x01;
      expect(() => decryptSecret(`v1:${copy.toString("base64url")}`, "accessTokenEnc")).toThrow(InviteCryptoError);
    }
  });

  it("binds the value to its column: a ciphertext moved to another column fails", () => {
    const enc = encryptSecret("secret-value-12345", "accessTokenEnc");
    expect(() => decryptSecret(enc, "verifyTokenEnc")).toThrow(InviteCryptoError);
  });

  it("fails with a different key and never reveals why", () => {
    const enc = encryptSecret("secret-value-12345", "accessTokenEnc");
    process.env.INVITE_ENC_KEY = "another-key-0123456789abcdef";
    try {
      decryptSecret(enc, "accessTokenEnc");
      throw new Error("should not decrypt");
    } catch (err) {
      expect(err).toBeInstanceOf(InviteCryptoError);
      expect((err as Error).message).not.toContain("secret-value");
    }
  });

  it("rejects unknown versions and truncated data", () => {
    expect(() => decryptSecret("v9:abcd", "x")).toThrow(InviteCryptoError);
    expect(() => decryptSecret("v1:abcd", "x")).toThrow(InviteCryptoError);
  });

  it("falls back to ADMIN_SECRET and fails closed with no key or a short key", () => {
    delete process.env.INVITE_ENC_KEY;
    process.env.ADMIN_SECRET = "admin-secret-0123456789";
    expect(isEncryptionReady()).toBe(true);
    expect(decryptSecret(encryptSecret("abc-secret-1234", "c"), "c")).toBe("abc-secret-1234");

    process.env.ADMIN_SECRET = "short";
    expect(isEncryptionReady()).toBe(false);
    expect(() => encryptSecret("abc-secret-1234", "c")).toThrow(InviteCryptoError);
    delete process.env.ADMIN_SECRET;
    expect(isEncryptionReady()).toBe(false);
    expect(() => decryptSecret("v1:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", "c")).toThrow(InviteCryptoError);
  });

  it("empty stored value decrypts to an empty string without needing a key", () => {
    delete process.env.INVITE_ENC_KEY;
    expect(decryptSecret("", "c")).toBe("");
  });
});

describe("helpers", () => {
  it("safeEqual compares exactly", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
    expect(safeEqual("", "x")).toBe(false);
  });
  it("secretHint shows only the last 4 characters of long secrets", () => {
    expect(secretHint("short")).toBeNull();
    expect(secretHint("0123456789abcdefWXYZ")).toBe("••••WXYZ");
  });
});
