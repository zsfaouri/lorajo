import { vi } from "vitest";

/**
 * Shared test helpers (not a test file). `adminMocks()` must be called inside
 * vi.hoisted-compatible code: use `vi.mock` in the test file with the
 * factories below.
 */
export const SESSION = { email: "admin@example.org", version: "v1" };

export function fakeAdminPrisma(extra: Record<string, unknown>) {
  return {
    adminUser: { findUnique: vi.fn().mockResolvedValue({ passwordHash: "hash" }) },
    auditLog: { create: vi.fn().mockResolvedValue({}) },
    ...extra,
  };
}

export function jsonRequest(url: string, body: unknown, init: RequestInit = {}) {
  return new Request(url, {
    method: "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.1.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`, ...(init.headers ?? {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
    ...init,
  });
}
