# LORA WhatsApp bridge (OPTIONAL)

This folder is **not part of the website**. It is excluded from the Next.js build, TypeScript project and ESLint of the site, and nothing in the site needs it unless you choose the "Personal number (bridge)" provider in Admin, Invitations, WhatsApp settings.

> **Warning.** Sending invitations in bulk from a personal WhatsApp number can get that number banned. WhatsApp does not allow this kind of automation. The **official Meta WhatsApp Cloud API is the recommended provider**. Use the bridge only if you accept the risk, keep batches small, and use a number you can afford to lose.

## What it does

A small server that keeps one WhatsApp Web session (QR login, using `whatsapp-web.js` and Chromium) and exposes:

| Method | Path | Purpose |
|---|---|---|
| GET | `/healthz` | liveness, no data |
| GET | `/api/whatsapp/status` | session state and QR code (PNG data URL) |
| POST | `/api/whatsapp/start` | start the session, QR appears in the status |
| POST | `/api/whatsapp/send` | `{ phone, message, mediaData?, mediaMimeType?, mediaName? }` |

Incoming replies are forwarded to `APP_BASE_URL/api/whatsapp/inbound` so YES / NO answers update the RSVP list.

## Hardening compared with the original bridge

- `BRIDGE_TOKEN` is required (at least 24 characters). The server refuses to start without it. There is no default token and no unauthenticated mode.
- All endpoints except `/healthz` require `Authorization: Bearer <BRIDGE_TOKEN>`, compared in constant time.
- No CORS, no browser access. The LORA server calls it.
- Tokens, phone numbers and message text are never logged.
- It never fetches a URL for a caller: images are accepted only as base64 (JPEG or PNG).
- Group chats are ignored. The container runs as an unprivileged user.
- No third-party WhatsApp Web version cache is downloaded.

## Run it

You need a host that stays on (a small VPS, Render, Railway, Fly.io). Serverless platforms such as Vercel cannot keep a WhatsApp session alive.

```bash
cd bridge
cp .env.example .env        # fill in BRIDGE_TOKEN (and APP_BASE_URL, INBOUND_SECRET for replies)
npm install
npm run dev                 # or: npm run build && npm start
```

Docker:

```bash
docker build -t lora-bridge .
docker run -d --name lora-bridge -p 4200:4200 -v lora-bridge-data:/data \
  -e BRIDGE_TOKEN=... -e APP_BASE_URL=https://lorajo.org -e INBOUND_SECRET=... lora-bridge
```

Put it behind HTTPS (a reverse proxy or the host's TLS). The LORA settings only accept `https://` bridge URLs (plain `http://localhost` is allowed for tests on one machine).

## Connect it to LORA

1. Admin, Invitations, WhatsApp settings. Provider: Personal number (bridge).
2. Bridge URL: the public HTTPS address of this server. Bridge token: the same value as `BRIDGE_TOKEN`. Inbound secret: the same value as `INBOUND_SECRET`. Save.
3. Click **Start QR session**, scan the QR code with WhatsApp on the sender phone (Linked devices), wait for the state to become `ready`.
4. Send a test to yourself first (an event with only your own number).

Sending is throttled to one message every 3 seconds by LORA.
