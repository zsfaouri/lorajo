import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  findUnique: vi.fn(),
  update: vi.fn(),
}));
vi.mock("@/lib/prisma", () => ({ getPrisma: () => ({ invitee: db }) }));

import * as route from "@/app/api/rsvp/respond/route";

const { POST } = route;

const TOKEN = "AbCdEfGhIjKlMnOpQrStUvWx";
let n = 0;
function call(body: unknown, headers: Record<string, string> = {}) {
  n++;
  return POST(
    new Request("http://x/api/rsvp/respond", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": `10.0.${Math.floor(n / 250)}.${n % 250}`, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
  );
}

beforeEach(() => {
  db.findUnique.mockReset();
  db.update.mockReset();
});

describe("POST /api/rsvp/respond", () => {
  it("returns a generic 404 for malformed tokens without touching the database", async () => {
    const res = await call({ token: "../etc/passwd", rsvp: "YES", partySize: 1 });
    expect(res.status).toBe(404);
    expect(db.findUnique).not.toHaveBeenCalled();
  });

  it("returns the same 404 for unknown tokens and for draft events", async () => {
    db.findUnique.mockResolvedValueOnce(null);
    const a = await call({ token: TOKEN, rsvp: "YES", partySize: 1 });
    db.findUnique.mockResolvedValueOnce({ id: "i1", event: { status: "DRAFT" } });
    const b = await call({ token: TOKEN, rsvp: "YES", partySize: 1 });
    expect(a.status).toBe(404);
    expect(b.status).toBe(404);
    expect(await a.json()).toEqual(await b.json());
    expect(db.update).not.toHaveBeenCalled();
  });

  it("blocks changes once the event is closed", async () => {
    db.findUnique.mockResolvedValueOnce({ id: "i1", event: { status: "CLOSED" } });
    expect((await call({ token: TOKEN, rsvp: "NO" })).status).toBe(403);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("looks up by exact token and writes only the allowed fields", async () => {
    db.findUnique.mockResolvedValueOnce({ id: "i1", event: { status: "OPEN" } });
    db.update.mockResolvedValueOnce({});
    const res = await call({ token: TOKEN, rsvp: "YES", partySize: 3, note: "  See you <b>there</b>\u0000 ", id: "evil", eventId: "evil", sentAt: "x" });
    expect(res.status).toBe(200);
    expect(db.findUnique).toHaveBeenCalledWith(expect.objectContaining({ where: { token: TOKEN } }));
    const arg = db.update.mock.calls[0][0];
    expect(arg.where).toEqual({ id: "i1" });
    expect(Object.keys(arg.data).sort()).toEqual(["note", "partySize", "respondedAt", "rsvp"]);
    expect(arg.data).toMatchObject({ rsvp: "YES", partySize: 3, note: "See you bthere/b" });
    const json = await res.json();
    expect(json).toMatchObject({ ok: true, rsvp: "YES", partySize: 3 });
    // The recorded time is echoed for the "recorded at" line and matches what was written.
    expect(json.respondedAt).toBe(arg.data.respondedAt.toISOString());
    expect(Object.keys(json).sort()).toEqual(["ok", "partySize", "respondedAt", "rsvp"]);
  });

  it("has no GET handler: opening a link (or a preview fetcher) can never record an answer", () => {
    expect("GET" in route).toBe(false);
    expect("HEAD" in route).toBe(false);
    expect(Object.keys(route)).toEqual(["POST"]);
  });

  it("stores party size 1 for a NO answer", async () => {
    db.findUnique.mockResolvedValueOnce({ id: "i1", event: { status: "OPEN" } });
    db.update.mockResolvedValueOnce({});
    await call({ token: TOKEN, rsvp: "NO", partySize: 9 });
    expect(db.update.mock.calls[0][0].data.partySize).toBe(1);
  });

  it.each([
    [{ token: TOKEN, rsvp: "MAYBE" }],
    [{ token: TOKEN, rsvp: "YES", partySize: 0 }],
    [{ token: TOKEN, rsvp: "YES", partySize: 11 }],
    [{ token: TOKEN, rsvp: "YES", partySize: 1.5 }],
    [{ token: TOKEN, rsvp: "YES", partySize: "2" }],
    [{ token: TOKEN, rsvp: "NO", note: "x".repeat(301) }],
    [{ token: TOKEN, rsvp: "NO", note: 5 }],
    ["not json"],
    ["[1,2]"],
  ])("rejects invalid body %j with 400", async (body) => {
    const res = await call(body);
    expect(res.status).toBe(400);
    expect(db.update).not.toHaveBeenCalled();
  });

  it("requires a JSON content type", async () => {
    const res = await call("{}", { "content-type": "text/plain" });
    expect(res.status).toBe(415);
    const form = await call("token=x&rsvp=YES", { "content-type": "application/x-www-form-urlencoded" });
    expect(form.status).toBe(415);
    expect(db.findUnique).not.toHaveBeenCalled();
  });

  it("rate limits per token and per IP", async () => {
    const token = "ZzZzZzZzZzZzZzZzZzZzZzZz";
    db.findUnique.mockResolvedValue({ id: "i2", event: { status: "OPEN" } });
    db.update.mockResolvedValue({});
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await call({ token, rsvp: "NO" })).status);
    expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
    expect(codes[10]).toBe(429);

    const same = { "x-forwarded-for": "203.0.113.9" };
    const ipCodes: number[] = [];
    for (let i = 0; i < 32; i++) ipCodes.push((await call({ token: "short", rsvp: "NO" }, same)).status);
    expect(ipCodes[29]).toBe(404);
    expect(ipCodes[30]).toBe(429);
  });

  it("never leaks internals on a database error", async () => {
    db.findUnique.mockRejectedValueOnce(new Error("connection string postgres://secret"));
    const res = await call({ token: TOKEN, rsvp: "NO" });
    expect(res.status).toBe(500);
    expect(JSON.stringify(await res.json())).not.toContain("secret");
  });
});
