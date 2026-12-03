// LORA WhatsApp sender.
//
// Runs on the owner's PC. Keeps a WhatsApp Web session (QR scanned once on this
// PC), asks the LORA website for queued invitations, sends them and reports the
// result. Every connection is made FROM this PC to the website: nothing ever
// connects to this PC, so it needs no server, no tunnel and no address.
//
// Privacy rules of this file: the PC key, phone numbers and message texts are
// never written to the console or to the page log. Phones are masked.

import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import express from "express";
import QRCode from "qrcode";

const VERSION = "1.0.1";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const FAKE = process.env.LORA_FAKE_WA === "1"; // test mode: no browser, no WhatsApp
const PORT = 4310;
const HOST = "127.0.0.1";

/* ------------------------------ settings ------------------------------ */

// The timings can only be changed in test mode, so a real run can never be made faster by accident.
const ms = (name, fallback) => (FAKE && Number(process.env[name]) > 0 ? Number(process.env[name]) : fallback);
const HEARTBEAT_MS = ms("LORA_HEARTBEAT_MS", 10_000);
const PULL_MS = ms("LORA_PULL_MS", 5_000);
const GAP_MIN_MS = ms("LORA_GAP_MIN_MS", 3_000);
const GAP_MAX_MS = ms("LORA_GAP_MAX_MS", 5_000);
const RETRY_BASE_MS = ms("LORA_RETRY_BASE_MS", 1_000);
const API_TIMEOUT_MS = 20_000;
const CARD_TIMEOUT_MS = 30_000;
const CARD_MAX_BYTES = 5 * 1024 * 1024;
const SEND_TIMEOUT_MS = 60_000;
const PULL_MAX = 3;
// The website keeps a pulled message for this PC for 120 seconds. A message not started 90 seconds after
// the pull is left alone: the website hands it out again, so it is never sent twice.
const LEASE_SAFE_MS = 90_000;
const MAX_CAPTION = 1024;
const INBOUND_MAX_CHARS = 200;

function readSite() {
  const raw = (process.env.LORA_SITE || "https://www.lorajo.org").trim().replace(/\/+$/, "");
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error("LORA_SITE is not a valid address");
  }
  const local = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new Error("LORA_SITE must start with https://");
  return url.origin;
}

function readKey() {
  const file = path.join(HERE, "lora-key.txt");
  if (!existsSync(file)) return "";
  const key = readFileSync(file, "latin1").replace(/^﻿/, "").trim();
  return /^[A-Za-z0-9_-]{20,200}$/.test(key) ? key : "";
}

let site = ""; // set in main()
const KEY = readKey();

/* -------------------------------- state -------------------------------- */

const state = {
  wa: "starting", // starting | qr | ready | disconnected
  qrDataUrl: "",
  phone: "",
  name: "",
  sent: 0,
  failed: 0,
  queued: 0,
  active: true, // false while another way of sending is selected on the website
  siteOk: null, // null = not tried yet, true / false = last contact with the website
  stopped: "", // set when the sender gave up (wrong key)
  log: [],
};
const PAGE_TOKEN = randomBytes(18).toString("hex");

/** "+9627••••••12": enough to recognise a number, not enough to read it. */
export function maskPhone(value) {
  const digits = String(value ?? "").replace(/\D/g, "");
  if (digits.length < 7) return "+•••";
  return `+${digits.slice(0, 4)}${"•".repeat(Math.max(3, digits.length - 6))}${digits.slice(-2)}`;
}

/** One line for the console and the page. Callers pass fixed wording and masked phones only. */
function log(line) {
  const stamp = new Date().toLocaleTimeString("en-GB");
  const entry = `${stamp}  ${line}`;
  state.log.push(entry);
  if (state.log.length > 50) state.log.shift();
  console.log(entry);
}

/** Error text that is safe to show and to send: no key, no long digit runs (phones), one line, short. */
function safeError(err, fallback) {
  let text = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  if (KEY) text = text.split(KEY).join("[key]");
  text = text.replace(/\d{7,}/g, "[number]").replace(/[\r\n\t]+/g, " ").trim();
  return (text || fallback).slice(0, 200);
}

const sleep = (t) => new Promise((resolve) => setTimeout(resolve, t));
const between = (a, b) => a + Math.floor(Math.random() * (b - a + 1));

/* ------------------------- talking to the website ------------------------- */

class KeyRejected extends Error {}
class HttpError extends Error {
  constructor(status) {
    super(`The website answered with status ${status}`);
    this.status = status;
  }
}

const bareHost = (h) => h.replace(/^www\./i, "");

/**
 * POST to /api/pc-sender/<name> with the key. Time limit on every call, retry
 * with growing pauses on network errors, 429 and 5xx. A redirect between
 * lorajo.org and www.lorajo.org is followed by hand (same site, https only) so
 * the key is never sent anywhere else. 401 means the key is wrong: KeyRejected.
 */
async function api(name, body, tries = 3) {
  let lastError = new Error("The website could not be reached");
  for (let attempt = 0; attempt < tries; attempt++) {
    if (attempt > 0) await sleep(RETRY_BASE_MS * 3 ** (attempt - 1));
    try {
      const response = await fetch(`${site}/api/pc-sender/${name}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
        redirect: "manual",
        signal: AbortSignal.timeout(API_TIMEOUT_MS),
      });
      if (response.status >= 300 && response.status < 400) {
        const next = new URL(response.headers.get("location") || "", site);
        const now = new URL(site);
        if (next.protocol === now.protocol && bareHost(next.hostname) === bareHost(now.hostname) && next.origin !== now.origin) {
          site = next.origin; // www <-> no www of the same site
          attempt--;
          tries--;
          if (tries <= 0) throw new Error("Too many redirects");
          continue;
        }
        throw new Error("The website redirected to another address");
      }
      if (response.status === 401) throw new KeyRejected();
      if (response.status === 429 || response.status >= 500) throw new HttpError(response.status);
      let data = {};
      try {
        data = await response.json();
      } catch {
        data = {};
      }
      state.siteOk = true;
      return { status: response.status, data: data && typeof data === "object" ? data : {} };
    } catch (err) {
      if (err instanceof KeyRejected) throw err;
      lastError = err;
    }
  }
  state.siteOk = false;
  throw lastError;
}

/** The guest's card. Only a path on the LORA website is accepted, only JPEG or PNG, at most 5 MB, 30 second limit. */
async function fetchCard(cardUrl) {
  let pathname;
  try {
    pathname = new URL(cardUrl).pathname;
  } catch {
    throw new Error("The card address is not valid");
  }
  if (!/^\/api\/invite-card\/[A-Za-z0-9_-]{8,200}$/.test(pathname)) throw new Error("The card address is not valid");
  let lastError = new Error("The card could not be downloaded");
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await sleep(RETRY_BASE_MS * 3 ** (attempt - 1));
    try {
      // Always fetched from the website this sender talks to, whatever host the address names.
      const response = await fetch(`${site}${pathname}`, { headers: { Authorization: `Bearer ${KEY}` }, redirect: "error", signal: AbortSignal.timeout(CARD_TIMEOUT_MS) });
      if (response.status === 429 || response.status >= 500) throw new HttpError(response.status);
      if (!response.ok) throw Object.assign(new Error(`The card is not available (status ${response.status})`), { final: true });
      const type = (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
      if (type !== "image/jpeg" && type !== "image/png") throw Object.assign(new Error("The card is not a JPEG or PNG image"), { final: true });
      if (Number(response.headers.get("content-length") || 0) > CARD_MAX_BYTES) throw Object.assign(new Error("The card is larger than 5 MB"), { final: true });
      const chunks = [];
      let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > CARD_MAX_BYTES) throw Object.assign(new Error("The card is larger than 5 MB"), { final: true });
        chunks.push(chunk);
      }
      if (size === 0) throw new Error("The card is empty");
      return { mimeType: type, base64: Buffer.concat(chunks).toString("base64") };
    } catch (err) {
      lastError = err;
      if (err && err.final) break;
    }
  }
  throw lastError;
}

/* ------------------------------ WhatsApp ------------------------------ */

let wa = null; // { client, MessageMedia }
let waStarting = false;
let restartTimer = null;

/** Test stand-in for whatsapp-web.js: pretends to be linked and "sends" successfully. Numbers ending in 000 are "not on WhatsApp". */
function fakeWhatsApp() {
  const handlers = {};
  const client = {
    info: { wid: { user: "962790000001" }, pushname: "Test sender" },
    on(event, fn) {
      handlers[event] = fn;
    },
    async initialize() {
      setTimeout(() => handlers.ready?.(), 50);
      // One incoming private message, one group message and one status update, to exercise the inbound filter.
      setTimeout(() => {
        handlers.message?.({ from: "962791111111@c.us", fromMe: false, type: "chat", body: "yes" });
        handlers.message?.({ from: "120363000000000000@g.us", fromMe: false, type: "chat", body: "yes" });
        handlers.message?.({ from: "status@broadcast", fromMe: false, isStatus: true, type: "chat", body: "yes" });
      }, 400);
    },
    async getNumberId(number) {
      return /000$/.test(number) ? null : { _serialized: `${number}@c.us` };
    },
    async sendMessage() {
      return { id: { _serialized: `fake_${randomBytes(6).toString("hex")}` } };
    },
    async logout() {
      handlers.disconnected?.("LOGOUT");
    },
    async destroy() {},
  };
  class MessageMedia {
    constructor(mimetype, data, filename) {
      Object.assign(this, { mimetype, data, filename });
    }
  }
  return { Client: function () { return client; }, LocalAuth: function () {}, MessageMedia };
}

async function loadWhatsApp() {
  if (FAKE) return fakeWhatsApp();
  const mod = await import("whatsapp-web.js");
  return mod.default ?? mod;
}

async function startWhatsApp() {
  if (waStarting || state.stopped) return;
  waStarting = true;
  state.wa = "starting";
  state.qrDataUrl = "";
  try {
    const { Client, LocalAuth, MessageMedia } = await loadWhatsApp();
    const browser = process.env.LORA_BROWSER || "";
    if (!FAKE && (!browser || !existsSync(browser))) {
      log("Chrome or Edge was not found. Start with the file Start LORA WhatsApp.bat.");
      await shutdown(4);
      return;
    }
    const client = new Client({
      authStrategy: new LocalAuth({ clientId: "lora", dataPath: path.join(HERE, "session") }),
      puppeteer: { headless: true, executablePath: browser || undefined, args: ["--no-first-run", "--no-default-browser-check", "--disable-gpu"] },
    });
    wa = { client, MessageMedia };

    client.on("qr", async (qr) => {
      state.wa = "qr";
      try {
        state.qrDataUrl = await QRCode.toDataURL(qr, { margin: 2, width: 320 });
      } catch {
        state.qrDataUrl = "";
      }
      if (!state.qrShown) log("Scan the QR code on the page with the phone: WhatsApp, Linked devices, Link a device.");
      state.qrShown = true;
    });
    client.on("authenticated", () => log("WhatsApp accepted the link. Loading..."));
    client.on("ready", () => {
      state.wa = "ready";
      state.qrDataUrl = "";
      state.qrShown = false;
      state.phone = String(client.info?.wid?.user ?? "").replace(/\D/g, "");
      state.name = String(client.info?.pushname ?? "").slice(0, 80);
      log(`WhatsApp is connected as ${maskPhone(state.phone)}.`);
      void heartbeat();
    });
    client.on("auth_failure", () => {
      state.wa = "disconnected";
      log("WhatsApp refused the link. A new QR code will appear.");
      scheduleRestart();
    });
    client.on("disconnected", () => {
      state.wa = "disconnected";
      state.phone = "";
      state.name = "";
      log("WhatsApp was disconnected. Starting again...");
      scheduleRestart();
    });
    client.on("message", (message) => void onIncoming(message));

    await client.initialize();
  } catch (err) {
    state.wa = "disconnected";
    log(`WhatsApp could not start: ${safeError(err, "unknown error")}. Trying again in 20 seconds.`);
    scheduleRestart(20_000);
  } finally {
    waStarting = false;
  }
}

function scheduleRestart(delay = 5_000) {
  if (restartTimer || state.stopped) return;
  restartTimer = setTimeout(async () => {
    restartTimer = null;
    const old = wa;
    wa = null;
    try {
      await old?.client.destroy();
    } catch {
      // the browser may already be gone
    }
    void startWhatsApp();
  }, delay);
}

const withTimeout = (promise, limit, message) =>
  Promise.race([promise, new Promise((_, reject) => setTimeout(() => reject(new Error(message)), limit))]);

/** Private text messages only: no groups, no status updates, nothing sent by this account, nothing long. */
async function onIncoming(message) {
  try {
    if (!message || message.fromMe || message.isStatus) return;
    const from = String(message.from ?? "");
    if (message.type && message.type !== "chat") return;
    const text = typeof message.body === "string" ? message.body.trim() : "";
    if (!text || text.length > INBOUND_MAX_CHARS) return;
    let phone = "";
    if (/^\d{6,20}@c\.us$/.test(from)) phone = from.split("@")[0];
    else if (/@lid$/.test(from) && typeof message.getContact === "function") {
      // Newer WhatsApp accounts hide the number behind an id; the contact still has it.
      const contact = await message.getContact().catch(() => null);
      phone = String(contact?.number ?? "").replace(/\D/g, "");
    }
    if (!/^\d{6,20}$/.test(phone)) return;
    const { data } = await api("inbound", { phone, text });
    if (data.outcome === "updated") log(`A guest answered by WhatsApp (${maskPhone(phone)}). The answer is recorded.`);
  } catch (err) {
    if (err instanceof KeyRejected) return keyRejected();
    // An answer that could not be passed on is not retried: the guest can still use the link.
  }
}

/* ------------------------------- sending ------------------------------- */

async function report(id, ok, extra = {}) {
  try {
    await api("report", { id, ok, ...extra }, 5);
  } catch (err) {
    if (err instanceof KeyRejected) throw err;
    log("The website could not be told about one message. It will show as not confirmed.");
  }
}

async function sendOne(message) {
  const id = typeof message.id === "string" ? message.id : "";
  const phone = String(message.phone ?? "").replace(/\D/g, "");
  const text = typeof message.text === "string" ? message.text : "";
  if (!id) return;
  const fail = async (error) => {
    state.failed++;
    log(`Not sent to ${maskPhone(phone)}: ${error}`);
    await report(id, false, { error });
  };
  if (!/^\d{6,20}$/.test(phone) || !text) return fail("The message has no valid phone number or no text");
  // Not connected right now (for example the page is reopening): leave the message alone,
  // the website gives it out again after two minutes.
  if (!wa || state.wa !== "ready") return;

  let sendStarted = false;
  try {
    const numberId = await withTimeout(wa.client.getNumberId(phone), SEND_TIMEOUT_MS, "WhatsApp did not answer in time");
    if (!numberId) return fail("This number is not on WhatsApp");
    const chatId = numberId._serialized;

    let media = null;
    if (message.cardUrl) {
      try {
        const card = await fetchCard(String(message.cardUrl));
        media = new wa.MessageMedia(card.mimeType, card.base64, card.mimeType === "image/png" ? "invitation.png" : "invitation.jpg");
      } catch (err) {
        return fail(`The invitation card could not be downloaded: ${safeError(err, "unknown error")}`);
      }
    }

    let result;
    sendStarted = true;
    if (media && text.length <= MAX_CAPTION) {
      result = await withTimeout(wa.client.sendMessage(chatId, media, { caption: text }), SEND_TIMEOUT_MS, "WhatsApp did not send in time");
    } else {
      // No card, or a text too long for a caption: the card first, then the full text.
      if (media) await withTimeout(wa.client.sendMessage(chatId, media), SEND_TIMEOUT_MS, "WhatsApp did not send in time");
      result = await withTimeout(wa.client.sendMessage(chatId, text), SEND_TIMEOUT_MS, "WhatsApp did not send in time");
    }
    state.sent++;
    log(`Sent to ${maskPhone(phone)}${media ? " with the card" : ""}.`);
    await report(id, true, { providerMessageId: String(result?.id?._serialized ?? "").slice(0, 200) });
  } catch (err) {
    if (err instanceof KeyRejected) throw err;
    if (pageBroken(err)) {
      // The hidden WhatsApp page reloaded or closed (this happens after the PC sits idle).
      // Open it again. If nothing was handed to WhatsApp yet, do not report a failure:
      // the website gives the message out again after two minutes.
      log("The WhatsApp page had gone to sleep. Opening it again...");
      state.wa = "starting";
      scheduleRestart(1_000);
      if (!sendStarted) return;
    }
    await fail(safeError(err, "WhatsApp could not send the message"));
  }
}

/** Errors that mean the hidden browser page is gone or was reloaded, not that the message is bad. */
function pageBroken(err) {
  const text = String(err?.message ?? err ?? "");
  return /detached Frame|Execution context was destroyed|Session closed|Target closed|Protocol error|Navigating frame was detached|Cannot find context/i.test(text);
}

/** Every minute while idle: make sure the hidden WhatsApp page still answers, reopen it if not. */
async function keepAwake() {
  while (!state.stopped) {
    await sleep(60_000);
    if (state.wa !== "ready" || !wa || FAKE) continue;
    try {
      await withTimeout(wa.client.getState(), 20_000, "Session closed");
    } catch (err) {
      if (state.wa === "ready" && pageBroken(err)) {
        log("The WhatsApp page had gone to sleep. Opening it again...");
        state.wa = "starting";
        scheduleRestart(1_000);
      }
    }
  }
}

let notActiveLogged = false;

async function pullOnce() {
  const { status, data } = await api("pull", { max: PULL_MAX }, 2);
  if (status === 409) {
    state.active = false;
    if (!notActiveLogged) log('The website is not set to "WhatsApp from this PC" yet. Waiting.');
    notActiveLogged = true;
    return;
  }
  state.active = true;
  notActiveLogged = false;
  const messages = Array.isArray(data.messages) ? data.messages.slice(0, PULL_MAX) : [];
  if (messages.length === 0) return;
  const pulledAt = Date.now();
  for (const message of messages) {
    if (state.stopped) return;
    if (Date.now() - pulledAt > LEASE_SAFE_MS) {
      log("One message was left for the next round (the previous ones took long).");
      continue;
    }
    await sendOne(message);
    await sleep(between(GAP_MIN_MS, GAP_MAX_MS)); // 3 to 5 seconds between messages
  }
}

async function pullLoop() {
  while (!state.stopped) {
    if (state.wa === "ready") {
      try {
        await pullOnce();
      } catch (err) {
        if (err instanceof KeyRejected) return keyRejected();
        if (state.siteOk === false && !state.siteDownLogged) log("The LORA website cannot be reached. Trying again...");
        state.siteDownLogged = state.siteOk === false;
      }
    }
    await sleep(PULL_MS);
  }
}

async function heartbeat() {
  if (state.stopped) return;
  try {
    const { data } = await api("heartbeat", { state: state.wa, phone: state.phone, name: state.name, version: VERSION }, 2);
    state.queued = Number.isFinite(data.queued) ? data.queued : 0;
    if (typeof data.active === "boolean") state.active = data.active;
    if (state.siteDownLogged) log("The LORA website is reachable again.");
    state.siteDownLogged = false;
  } catch (err) {
    if (err instanceof KeyRejected) return keyRejected();
  }
}

async function heartbeatLoop() {
  while (!state.stopped) {
    await heartbeat();
    await sleep(HEARTBEAT_MS);
  }
}

function keyRejected() {
  if (state.stopped) return;
  state.stopped = "The PC key is wrong or was replaced. Delete lora-key.txt and start again.";
  log(state.stopped);
  void shutdown(2, 1_500);
}

/* ------------------------------ status page ------------------------------ */

const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function headline() {
  if (state.stopped) return { text: state.stopped, tone: "bad" };
  if (state.wa === "ready") return { text: `Connected as +${state.phone}${state.name ? ` (${state.name})` : ""}`, tone: "good" };
  if (state.wa === "qr") return { text: "Scan this QR code with the phone", tone: "wait" };
  if (state.wa === "disconnected") return { text: "WhatsApp is disconnected. Starting again...", tone: "bad" };
  return { text: "Starting WhatsApp. This can take a minute...", tone: "wait" };
}

function page() {
  const h = headline();
  const colour = { good: "#01963c", wait: "#b45309", bad: "#b91c1c" }[h.tone];
  const siteLine =
    state.siteOk === false
      ? "The LORA website cannot be reached right now. Check the internet connection."
      : !state.active
        ? 'In the LORA admin choose "WhatsApp from this PC" (Invitations, Connect WhatsApp).'
        : state.wa === "ready"
          ? state.queued > 0
            ? `${state.queued} message(s) waiting in LORA. Sending one every few seconds.`
            : "Ready. Nothing is waiting. Open an event in the LORA admin and press Send."
          : "";
  const lines = state.log.slice(-10).map((l) => `<li>${esc(l)}</li>`).join("");
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta http-equiv="refresh" content="${state.wa === "qr" ? 4 : 5}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>LORA WhatsApp sender</title>
<style>
body{font-family:Segoe UI,Arial,sans-serif;background:#f3f4f6;color:#111827;margin:0;padding:24px}
main{max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:24px;box-shadow:0 1px 4px rgba(0,0,0,.12)}
h1{font-size:15px;color:#6b7280;margin:0 0 12px;font-weight:600;letter-spacing:.04em;text-transform:uppercase}
.state{font-size:26px;font-weight:700;color:${colour};margin:0 0 8px;line-height:1.25}
.qr{display:block;margin:16px auto;border:1px solid #e5e7eb;border-radius:8px}
.counts{display:flex;gap:12px;margin:16px 0}
.counts div{flex:1;background:#f9fafb;border-radius:8px;padding:12px;text-align:center}
.counts b{display:block;font-size:26px}
ul{list-style:none;padding:0;margin:8px 0 0;font-size:13px;color:#374151}
li{padding:3px 0;border-bottom:1px solid #f3f4f6}
button{background:#fff;border:1px solid #b91c1c;color:#b91c1c;border-radius:6px;padding:8px 14px;font-size:14px;cursor:pointer}
p{margin:6px 0;color:#374151}.small{font-size:12px;color:#6b7280}
</style></head><body><main>
<h1>LORA WhatsApp sender</h1>
<p class="state">${esc(h.text)}</p>
${state.wa === "qr" && state.qrDataUrl ? `<img class="qr" src="${state.qrDataUrl}" width="320" height="320" alt="QR code"><p>On the phone: WhatsApp, Linked devices, Link a device.</p>` : ""}
${siteLine ? `<p>${esc(siteLine)}</p>` : ""}
<div class="counts"><div><b>${state.sent}</b>sent</div><div><b>${state.failed}</b>failed</div></div>
<p class="small">Counted since this window was started. Keep the black window open while sending.</p>
<h1 style="margin-top:20px">Last steps</h1>
<ul>${lines || "<li>Nothing yet.</li>"}</ul>
${state.wa === "ready" ? `<form method="post" action="/logout" style="margin-top:20px" onsubmit="return confirm('Disconnect this WhatsApp from the PC? You will need to scan the QR code again.')"><input type="hidden" name="token" value="${PAGE_TOKEN}"><button>Disconnect this WhatsApp</button></form>` : ""}
<p class="small" style="margin-top:16px">This page works only on this PC. Version ${VERSION}.</p>
</main></body></html>`;
}

function startPage() {
  const app = express();
  app.disable("x-powered-by");
  // Only this PC, and only when the page was opened by its own address (stops other websites from reaching it).
  app.use((req, res, next) => {
    const host = String(req.headers.host ?? "");
    if (host !== `${HOST}:${PORT}` && host !== `localhost:${PORT}`) return res.status(403).type("text/plain").send("Forbidden");
    res.set({ "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Content-Security-Policy": "default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" });
    next();
  });
  app.get("/", (_req, res) => res.type("html").send(page()));
  app.post("/logout", express.urlencoded({ extended: false, limit: "2kb" }), async (req, res) => {
    if (req.body?.token !== PAGE_TOKEN) return res.status(403).type("text/plain").send("Forbidden");
    log("Disconnecting this WhatsApp from the PC...");
    try {
      await wa?.client.logout();
    } catch {
      // already disconnected
    }
    state.wa = "disconnected";
    state.phone = "";
    state.name = "";
    scheduleRestart(2_000);
    res.redirect(303, "/");
  });
  app.use((_req, res) => res.status(404).type("text/plain").send("Not found"));
  return new Promise((resolve, reject) => {
    const server = http.createServer(app);
    server.once("error", reject);
    server.listen(PORT, HOST, () => resolve(server));
  });
}

function openBrowser(url) {
  if (process.env.LORA_NO_OPEN === "1") return;
  try {
    const [cmd, args] = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] : process.platform === "darwin" ? ["open", [url]] : ["xdg-open", [url]];
    spawn(cmd, args, { detached: true, stdio: "ignore", windowsHide: true }).on("error", () => undefined).unref();
  } catch {
    // the page address is printed below anyway
  }
}

/* ------------------------------ start, stop ------------------------------ */

let server = null;
let closing = false;

async function shutdown(code, delay = 0) {
  if (closing) return;
  closing = true;
  if (!state.stopped) state.stopped = "The sender was stopped.";
  if (delay) await sleep(delay);
  try {
    await withTimeout(wa?.client.destroy() ?? Promise.resolve(), 8_000, "timeout");
  } catch {
    // closing anyway
  }
  server?.close();
  process.exit(code);
}

async function main() {
  if (!KEY) {
    console.log("The PC key is missing. Start with the file Start LORA WhatsApp.bat and paste the key from the LORA admin.");
    process.exit(3);
  }
  site = readSite();
  try {
    server = await startPage();
  } catch (err) {
    if (err && err.code === "EADDRINUSE") {
      console.log("The LORA WhatsApp sender is already running on this PC. Use the window that is already open.");
      process.exit(5);
    }
    throw err;
  }
  const url = `http://${HOST}:${PORT}`;
  log(`LORA WhatsApp sender ${VERSION}. Status page: ${url}`);
  openBrowser(url);
  process.on("SIGINT", () => void shutdown(0));
  process.on("SIGTERM", () => void shutdown(0));
  void startWhatsApp();
  void heartbeatLoop();
  void pullLoop();
  void keepAwake();
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.log(`The sender could not start: ${safeError(err, "unknown error")}`);
    process.exit(1);
  });
}
