import { describe, expect, it, vi } from "vitest";

import { redactSecrets, safeProviderError } from "@/lib/invite-redact";
import { MAX_CAPTION, THROTTLE_MS, createSender, safeQr } from "@/lib/invite-sender";
import { resolveSettings, type ResolvedSettings } from "@/lib/invite-settings";

const TOKEN = "EAAGsecretAccessToken0123456789abcdefghijklmnop";

function settings(over: Partial<ResolvedSettings>): ResolvedSettings {
  return { ...resolveSettings(null), ...over };
}
const meta = (over: Partial<ResolvedSettings> = {}) => settings({ provider: "meta", phoneNumberId: "123456789012", accessToken: TOKEN, ...over });

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

describe("throttle configuration", () => {
  it("3 s for personal and openwa, 200 ms for meta, none for manual", () => {
    expect(THROTTLE_MS).toEqual({ manual: 0, meta: 200, personal: 3000, openwa: 3000, pc: 4000 });
    expect(createSender(meta()).throttleMs).toBe(200);
    expect(createSender(settings({ provider: "personal" })).throttleMs).toBe(3000);
    expect(createSender(settings({ provider: "openwa" })).throttleMs).toBe(3000);
    expect(createSender(settings({ provider: "manual" })).throttleMs).toBe(0);
  });
});

describe("redaction", () => {
  it("removes known secrets, bearer tokens, query tokens and credentials in URLs", () => {
    const text = `bad token ${TOKEN} Authorization: Bearer abc.def-123 https://x.test/?access_token=zzz999&a=1 https://user:pw@host.test/p`;
    const out = redactSecrets(text, [TOKEN]);
    expect(out).not.toContain(TOKEN);
    expect(out).not.toContain("abc.def-123");
    expect(out).not.toContain("zzz999");
    expect(out).not.toContain("user:pw");
  });
  it("caps and flattens provider errors and falls back when empty", () => {
    expect(safeProviderError("line1\nline2\u0000", [])).toBe("line1 line2");
    expect(safeProviderError("x".repeat(1000)).length).toBeLessThan(310);
    expect(safeProviderError("", [], "Send failed")).toBe("Send failed");
    expect(safeProviderError(new Error(`oops ${TOKEN}`), [TOKEN])).toBe("oops [redacted]");
  });
  it("a Meta error that echoes the token never reaches the caller", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply({ error: { message: `Invalid OAuth access token ${TOKEN}` } }, 401));
    const sender = createSender(meta(), fetchImpl);
    const err = await sender.send({ phone: "962791234567", message: "hi" }).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect((err as Error).message).not.toContain(TOKEN);
    expect((err as Error).message).toContain("[redacted]");
  });
  it("network failures give a generic message without the URL", async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError("fetch failed https://graph.facebook.com/v23.0/123456789012/messages"));
    const err = (await createSender(meta(), fetchImpl).send({ phone: "962791234567", message: "hi" }).catch((e: Error) => e)) as Error;
    expect(err.message).toBe("Could not reach the provider");
  });
  it("a timeout (AbortError) is reported as a timeout", async () => {
    const abort = Object.assign(new Error("aborted"), { name: "AbortError" });
    const err = (await createSender(meta(), vi.fn().mockRejectedValue(abort)).send({ phone: "962791234567", message: "hi" }).catch((e: Error) => e)) as Error;
    expect(err.message).toMatch(/did not answer in time/);
  });
  it("passes an AbortSignal to every request", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply({ messages: [{ id: "wamid.1" }] }));
    await createSender(meta(), fetchImpl).send({ phone: "962791234567", message: "hi" });
    expect((fetchImpl.mock.calls[0][1] as RequestInit).signal).toBeInstanceOf(AbortSignal);
  });
});

describe("meta sender", () => {
  it("sends text with the token only in the Authorization header", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply({ messages: [{ id: "wamid.ABC" }] }));
    const r = await createSender(meta(), fetchImpl).send({ phone: "+962 79 123 4567", message: "Hello" });
    expect(r.providerMessageId).toBe("wamid.ABC");
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://graph.facebook.com/v23.0/123456789012/messages");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(String(init.body)).not.toContain(TOKEN);
    expect(JSON.parse(String(init.body))).toMatchObject({ messaging_product: "whatsapp", to: "962791234567", type: "text", text: { body: "Hello" } });
  });

  it("uploads the image once per batch and sends it with the caption", async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(reply({ id: "MEDIA1" }))
      .mockResolvedValue(reply({ messages: [{ id: "wamid.IMG" }] }));
    const sender = createSender(meta(), fetchImpl);
    const media = { bytes: Buffer.from([0xff, 0xd8, 0xff, 0x00]), mimeType: "image/jpeg", name: "i.jpg" };
    await sender.send({ phone: "962791111111", message: "caption A", media });
    await sender.send({ phone: "962792222222", message: "caption B", media });
    const urls = fetchImpl.mock.calls.map((c) => c[0] as string);
    expect(urls.filter((u) => u.endsWith("/media"))).toHaveLength(1);
    const sends = fetchImpl.mock.calls.filter((c) => (c[0] as string).endsWith("/messages"));
    expect(sends).toHaveLength(2);
    expect(JSON.parse(String((sends[0][1] as RequestInit).body))).toMatchObject({ type: "image", image: { id: "MEDIA1", caption: "caption A" } });
  });

  it("can send an image by link when no bytes are available", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply({ messages: [{ id: "w1" }] }));
    await createSender(meta(), fetchImpl).send({ phone: "962791111111", message: "c", media: { mimeType: "image/png", name: "x", url: "https://img.example.org/a.png" } });
    expect(JSON.parse(String((fetchImpl.mock.calls[0][1] as RequestInit).body))).toMatchObject({ type: "image", image: { link: "https://img.example.org/a.png", caption: "c" } });
  });

  it("sends a long message as image then text because captions are limited", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(reply({ id: "M" })).mockResolvedValue(reply({ messages: [{ id: "w" }] }));
    await createSender(meta(), fetchImpl).send({ phone: "962791111111", message: "x".repeat(MAX_CAPTION + 1), media: { bytes: Buffer.from([1]), mimeType: "image/png", name: "n" } });
    const bodies = fetchImpl.mock.calls.filter((c) => (c[0] as string).endsWith("/messages")).map((c) => JSON.parse(String((c[1] as RequestInit).body)));
    expect(bodies.map((b) => b.type)).toEqual(["image", "text"]);
    expect(bodies[0].image.caption).toBeUndefined();
  });

  it("rejects malformed configuration instead of building a URL from it", async () => {
    const sender = createSender(meta({ graphVersion: "v23.0/../x", phoneNumberId: "12/../34" }));
    expect(sender.isConfigured()).toBe(false);
    await expect(sender.send({ phone: "962791111111", message: "x" })).rejects.toThrow(/not configured/);
  });

  it("status reports a live connection check", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply({ display_phone_number: "+962 7 9123 4567", verified_name: "LORA" }));
    const s = await createSender(meta(), fetchImpl).status();
    expect(s).toMatchObject({ provider: "meta", configured: true, state: "ready", accountPhone: "962791234567", displayName: "LORA" });
    expect(JSON.stringify(s)).not.toContain(TOKEN);
  });
});

describe("personal bridge sender", () => {
  const personal = settings({ provider: "personal", bridgeUrl: "https://bridge.example.org/", bridgeToken: "bridge-token-0123456789abcdef" });

  it("needs both a URL and a token (no unauthenticated mode)", () => {
    expect(createSender(settings({ provider: "personal", bridgeUrl: "https://b.example.org" })).isConfigured()).toBe(false);
    expect(createSender(personal).isConfigured()).toBe(true);
  });

  it("posts to the bridge with the bearer token and base64 media", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply({ ok: true, id: "false_962791111111@c.us_ABC" }));
    const r = await createSender(personal, fetchImpl).send({ phone: "962791111111", message: "hi", media: { bytes: Buffer.from("PNGDATA"), mimeType: "image/png", name: "a.png" } });
    expect(r.providerMessageId).toBe("false_962791111111@c.us_ABC");
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("https://bridge.example.org/api/whatsapp/send");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer bridge-token-0123456789abcdef");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ phone: "962791111111", message: "hi", mediaMimeType: "image/png", mediaData: Buffer.from("PNGDATA").toString("base64") });
    expect(body.mediaUrl).toBeUndefined();
  });

  it("passes through only a valid PNG QR data URL", async () => {
    expect(safeQr("data:image/png;base64,iVBORw0KGgo=")).not.toBe("");
    expect(safeQr("javascript:alert(1)")).toBe("");
    expect(safeQr("data:text/html;base64,PHNjcmlwdD4=")).toBe("");
    expect(safeQr("https://evil.example/x.png")).toBe("");
    const fetchImpl = vi.fn().mockResolvedValue(reply({ state: "qr", qrDataUrl: "data:image/svg+xml;base64,AAAA" }));
    expect((await createSender(personal, fetchImpl).status()).qrDataUrl).toBe("");
    const ok = vi.fn().mockResolvedValue(reply({ state: "qr", qrDataUrl: "data:image/png;base64,iVBORw0KGgo=" }));
    expect((await createSender(personal, ok).status()).qrDataUrl).toBe("data:image/png;base64,iVBORw0KGgo=");
  });

  it("bridge errors are redacted", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply({ error: "boom bridge-token-0123456789abcdef" }, 500));
    const err = (await createSender(personal, fetchImpl).send({ phone: "962791111111", message: "x" }).catch((e: Error) => e)) as Error;
    expect(err.message).not.toContain("bridge-token");
  });
});

describe("openwa sender", () => {
  const owa = settings({ provider: "openwa", openwaApiUrl: "https://owa.example.org", openwaApiKey: "owa-key-0123456789abcdef" });
  it("sends text and images with the api_key header", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(reply({ id: "true_x" }));
    const sender = createSender(owa, fetchImpl);
    await sender.send({ phone: "962791111111", message: "hello" });
    await sender.send({ phone: "962791111111", message: "cap", media: { bytes: Buffer.from("x"), mimeType: "image/jpeg", name: "a.jpg" } });
    const [u1, i1] = fetchImpl.mock.calls[0] as [string, RequestInit];
    const [u2, i2] = fetchImpl.mock.calls[1] as [string, RequestInit];
    expect(u1).toBe("https://owa.example.org/sendText");
    expect(u2).toBe("https://owa.example.org/sendImage");
    expect((i1.headers as Record<string, string>).api_key).toBe("owa-key-0123456789abcdef");
    expect(JSON.parse(String(i1.body)).args).toEqual({ to: "962791111111@c.us", content: "hello" });
    expect(JSON.parse(String(i2.body)).args.caption).toBe("cap");
  });
});

describe("manual sender", () => {
  it("never sends", async () => {
    const sender = createSender(settings({ provider: "manual" }));
    await expect(sender.send({ phone: "962791111111", message: "x" })).rejects.toThrow(/manual/);
  });
});
