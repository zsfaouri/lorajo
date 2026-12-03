// Dry test of the sender's HTTP loop. No WhatsApp and no browser are used:
// LORA_FAKE_WA=1 replaces whatsapp-web.js with a stand-in that is "connected"
// and "sends" successfully, and a tiny local server plays the LORA website.
//
//   npm install   (once)
//   npm test
//
// It proves: heartbeat, pull, card download (with the key, type and size
// checks), report (sent and failed), inbound filtering, the 401 stop, and that
// the key, phone numbers and message texts never reach the console or the page.

import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, copyFileSync, symlinkSync, rmSync } from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = path.resolve(HERE, "..");
const KEY = "dryrun-key-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const PHONES = ["962791234567", "962795550000", "962797654321", "962798887766"];
const TEXTS = ["Dear Test Guest ONE, you are invited", "Dear Test Guest TWO, you are invited", "Dear Test Guest THREE, you are invited", "Dear Test Guest FOUR, you are invited"];
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(2000, 7), Buffer.from([0xff, 0xd9])]);

let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${name}${ok || !detail ? "" : `  (${detail})`}`);
  if (!ok) failures++;
}
const sleep = (t) => new Promise((r) => setTimeout(r, t));
async function until(fn, limit = 15_000) {
  const end = Date.now() + limit;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(50);
  }
  return false;
}

/** A copy of the app in a temp folder, so the test never touches a real lora-key.txt or session. */
function sandbox(key) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "lora-sender-"));
  copyFileSync(path.join(APP, "sender.mjs"), path.join(dir, "sender.mjs"));
  copyFileSync(path.join(APP, "package.json"), path.join(dir, "package.json"));
  symlinkSync(path.join(APP, "node_modules"), path.join(dir, "node_modules"), "junction");
  if (key !== null) writeFileSync(path.join(dir, "lora-key.txt"), key, "ascii");
  return dir;
}

function mockSite({ rejectKey = false } = {}) {
  const seen = { heartbeats: [], pulls: [], reports: [], inbound: [], cards: [], badAuth: 0, redirects: 0 };
  const queue = [
    { id: "msg_000001", phone: PHONES[0], text: TEXTS[0], cardUrl: "https://lorajo.org/api/invite-card/tok_guest_one_000000001" },
    { id: "msg_000002", phone: PHONES[1], text: TEXTS[1], cardUrl: null }, // ends in 000: "not on WhatsApp"
    { id: "msg_000003", phone: PHONES[2], text: TEXTS[2], cardUrl: null },
    { id: "msg_000004", phone: PHONES[3], text: TEXTS[3], cardUrl: "https://lorajo.org/api/invite-card/tok_guest_four_00000004" }, // card is not an image
  ];
  let firstCall = true;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const send = (status, body, headers = {}) => {
        const raw = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body));
        res.writeHead(status, { "content-type": Buffer.isBuffer(body) ? "image/jpeg" : "application/json", "content-length": raw.length, ...headers });
        res.end(raw);
      };
      const authed = req.headers.authorization === `Bearer ${KEY}` && !rejectKey;
      // The first call is redirected from localhost to 127.0.0.1... not a www pair, so instead prove
      // the plain redirect refusal once: a redirect to another site must never be followed.
      if (firstCall && req.url === "/api/pc-sender/heartbeat") {
        firstCall = false;
        seen.redirects++;
        return send(308, {}, { location: "http://evil.invalid/api/pc-sender/heartbeat" });
      }
      if (req.url.startsWith("/api/invite-card/")) {
        seen.cards.push({ url: req.url, authed });
        if (req.url.endsWith("four_00000004")) return send(200, Buffer.from("<html>not an image</html>"), { "content-type": "text/html" });
        return send(200, JPEG);
      }
      if (!authed) {
        seen.badAuth++;
        return send(401, { error: "Unauthorized" });
      }
      let body = {};
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
      } catch {
        return send(400, { error: "Invalid JSON" });
      }
      if (req.url === "/api/pc-sender/heartbeat") {
        seen.heartbeats.push(body);
        return send(200, { ok: true, queued: queue.length, active: true });
      }
      if (req.url === "/api/pc-sender/pull") {
        seen.pulls.push(body);
        return send(200, { ok: true, messages: queue.splice(0, Math.min(Number(body.max) || 1, 5)) });
      }
      if (req.url === "/api/pc-sender/report") {
        seen.reports.push(body);
        return send(200, { ok: true });
      }
      if (req.url === "/api/pc-sender/inbound") {
        seen.inbound.push(body);
        return send(200, { ok: true, outcome: "updated" });
      }
      return send(404, { error: "Not found" });
    });
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve({ server, seen, origin: `http://127.0.0.1:${server.address().port}` })));
}

function runSender(dir, origin) {
  const child = spawn(process.execPath, ["sender.mjs"], {
    cwd: dir,
    env: { ...process.env, LORA_SITE: origin, LORA_FAKE_WA: "1", LORA_NO_OPEN: "1", LORA_HEARTBEAT_MS: "300", LORA_PULL_MS: "200", LORA_GAP_MIN_MS: "30", LORA_GAP_MAX_MS: "60", LORA_RETRY_BASE_MS: "50" },
  });
  const run = { child, out: "", code: null };
  child.stdout.on("data", (d) => (run.out += d));
  child.stderr.on("data", (d) => (run.out += d));
  run.exited = new Promise((resolve) => child.on("exit", (code) => resolve((run.code = code))));
  return run;
}

const leaks = (text) => [KEY, ...PHONES, "962791111111", ...TEXTS].filter((secret) => text.includes(secret));

/* ------------------------- 1. the normal loop ------------------------- */
console.log("\n1. Heartbeat, pull, card, report, inbound");
{
  const site = await mockSite();
  const dir = sandbox(KEY);
  const run = runSender(dir, site.origin);
  const done = await until(() => site.seen.reports.length >= 4 && site.seen.inbound.length >= 1 && site.seen.heartbeats.some((h) => h.state === "ready"));
  check("the loop finished in time", done, run.out.slice(-400));

  const { seen } = site;
  check("a redirect to another site is not followed, the call is retried", seen.redirects === 1 && seen.heartbeats.length >= 1);
  const ready = seen.heartbeats.find((h) => h.state === "ready");
  check("heartbeat reports state ready with phone, name and version", Boolean(ready && ready.phone === "962790000001" && ready.name === "Test sender" && /^\d+\.\d+\.\d+$/.test(ready.version)));
  check("pull asks for at most 3 messages", seen.pulls.length >= 2 && seen.pulls.every((p) => p.max === 3));
  check("the card is fetched from the website with the key", seen.cards.some((c) => c.url === "/api/invite-card/tok_guest_one_000000001" && c.authed));
  const by = Object.fromEntries(seen.reports.map((r) => [r.id, r]));
  check("message 1 (with card) is reported as sent with a message id", by.msg_000001?.ok === true && /^fake_/.test(by.msg_000001.providerMessageId));
  check("message 2 (number not on WhatsApp) is reported as failed with a clear error", by.msg_000002?.ok === false && by.msg_000002.error === "This number is not on WhatsApp");
  check("message 3 (text only) is reported as sent", by.msg_000003?.ok === true);
  check("message 4 (card is not an image) is reported as failed, nothing sent", by.msg_000004?.ok === false && /card could not be downloaded/.test(by.msg_000004.error) && /JPEG or PNG/.test(by.msg_000004.error));
  check("no report carries a phone number or a message text", leaks(JSON.stringify(seen.reports)).length === 0);
  check("exactly one inbound message is forwarded (private text only, not the group, not the status)", seen.inbound.length === 1 && seen.inbound[0].phone === "962791111111" && seen.inbound[0].text === "yes");

  // The status page: only on 127.0.0.1, shows counters, hides secrets, refuses a foreign Host and a logout without the token.
  const html = await (await fetch("http://127.0.0.1:4310/")).text();
  check("status page shows the connected state and the counters", html.includes("Connected as +962790000001 (Test sender)") && /<b>2<\/b>sent/.test(html) && /<b>2<\/b>failed/.test(html));
  check("status page has no external assets", !/(src|href)="https?:/i.test(html));
  check("status page log masks phones and has no key or text", leaks(html).length === 0 && html.includes("+9627••••••67"));
  const foreign = await new Promise((resolve) => {
    const req = http.request({ host: "127.0.0.1", port: 4310, path: "/", headers: { host: "evil.example:4310" } }, (res) => resolve(res.statusCode));
    req.end();
  });
  check("status page refuses a request with another Host header", foreign === 403);
  const noToken = await fetch("http://127.0.0.1:4310/logout", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "token=wrong" });
  check("logout without the page token is refused", noToken.status === 403);
  const token = /name="token" value="([0-9a-f]+)"/.exec(html)?.[1] ?? "";
  const out = await fetch("http://127.0.0.1:4310/logout", { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: `token=${token}`, redirect: "manual" });
  check("logout with the page token disconnects", out.status === 303);

  // A second copy must refuse to start while the first one runs.
  const second = runSender(sandbox(KEY), site.origin);
  check("a second sender on the same PC exits with code 5", (await second.exited) === 5 && /already running/.test(second.out));

  run.child.kill("SIGINT");
  await Promise.race([run.exited, sleep(10_000)]);
  check("console output has no key, phone number or message text", leaks(run.out).length === 0, leaks(run.out).join(", "));
  check("console output masks phones", run.out.includes("+9627••••••67"));
  site.server.close();
  rmSync(dir, { recursive: true, force: true });
}

/* --------------------------- 2. a wrong key --------------------------- */
console.log("\n2. A wrong or replaced key");
{
  const site = await mockSite({ rejectKey: true });
  const dir = sandbox(KEY);
  const run = runSender(dir, site.origin);
  const code = await Promise.race([run.exited, sleep(15_000).then(() => "timeout")]);
  if (code === "timeout") run.child.kill("SIGKILL");
  check("the sender stops with exit code 2", code === 2, String(code));
  check("it prints the fixed instruction", run.out.includes("The PC key is wrong or was replaced. Delete lora-key.txt and start again."));
  const callsAtExit = site.seen.badAuth;
  await sleep(800);
  check("it stopped calling the website", site.seen.badAuth === callsAtExit && callsAtExit >= 1 && callsAtExit <= 4, String(callsAtExit));
  check("nothing was pulled or reported", site.seen.pulls.length === 0 && site.seen.reports.length === 0);
  check("console output does not contain the key", !run.out.includes(KEY));
  site.server.close();
  rmSync(dir, { recursive: true, force: true });
}

/* ---------------------------- 3. no key file ---------------------------- */
console.log("\n3. No key file");
{
  const dir = sandbox(null);
  const run = runSender(dir, "http://127.0.0.1:9");
  check("the sender exits with code 3 and says what to do", (await run.exited) === 3 && /PC key is missing/.test(run.out));
  rmSync(dir, { recursive: true, force: true });
}

console.log(failures === 0 ? "\nAll checks passed.\n" : `\n${failures} check(s) FAILED.\n`);
process.exit(failures === 0 ? 0 : 1);
