import { randomBytes } from "node:crypto";

/** 18 random bytes encode to 24 base64url characters (144 bits of entropy). */
export function generateInviteToken(): string {
  return randomBytes(18).toString("base64url");
}

/** Cheap shape check done before any database lookup. */
export function isWellFormedToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{22,64}$/.test(value);
}
