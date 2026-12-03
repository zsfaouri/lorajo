"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";

import { ProviderPill, WhatsAppPill } from "../_components/provider-pill";
import { Toast, api, inputClass, pcAgentText, primaryBtn, secondaryBtn, smallBtn, type PcAgent, type Provider, type ProviderStatusRow } from "../_components/shared";

type SecretInfo = { set: boolean; hint: string | null; fromEnv: boolean; unreadable: boolean };
type SecretName = "accessToken" | "bridgeToken" | "openwaApiKey" | "verifyToken" | "appSecret" | "inboundSecret";
type Settings = {
  provider: Provider;
  graphVersion: string;
  phoneNumberId: string;
  senderPhone: string;
  bridgeUrl: string;
  openwaApiUrl: string;
  includeCardLinkInText: boolean;
  pcKeySet: boolean;
  agent: PcAgent;
  secrets: Record<SecretName, SecretInfo>;
  encryptionReady: boolean;
};
type Health = {
  tablesOk: boolean;
  tables: Record<string, boolean>;
  encryptionReady: boolean;
  provider: string | null;
  providerConfigured: boolean;
  secretsUnreadable: string[];
  driveConfigured: boolean;
  sheetsCredentials: boolean;
  siteUrl: string;
  webhook: { verifyTokenSet: boolean; appSecretSet: boolean; inboundSecretSet: boolean; lastInboundAt: string | null };
  messages: { ready: number; sent: number; failed: number; queued?: number; sending?: number };
  pcKeySet?: boolean;
};

const PC_DOWNLOAD = "/downloads/lora-whatsapp-sender.zip";

const PROVIDER_INFO: { id: Provider; title: string; text: string; badge?: string; warn?: string; steps?: string[] }[] = [
  {
    id: "pc",
    title: "WhatsApp from this PC (QR code)",
    badge: "Recommended for now",
    text: "A small app on your own PC sends the invitations from your normal WhatsApp, like WhatsApp Web. You scan a QR code once. No server and no address to set up, and it works on any PC.",
    warn: "The PC must stay on while sending. Bulk sending from a personal number can get it banned by WhatsApp, so keep batches small.",
  },
  {
    id: "meta",
    title: "Official Meta WhatsApp Business API",
    badge: "Official",
    text: "The official channel. Sends the card and the text automatically to every selected guest; replies come back by webhook.",
    warn: "Meta delivers free-form messages only to people who wrote to this number in the last 24 hours. For a first contact Meta requires an approved message template, which this version does not send yet: those messages show as FAILED with Meta's error 131047. Test with your own number first.",
    steps: [
      "Create a Meta Business account and a WhatsApp Business app at developers.facebook.com (free).",
      "In the app, WhatsApp, API Setup: add and verify the association's phone number. Copy the Phone number ID into the field below.",
      "Create a System User (Business settings, Users) with the whatsapp_business_messaging permission and generate a permanent access token. Paste it below; it is encrypted and never shown again.",
      "Save, then press Test connection. The status card at the top turns green with the connected number.",
      "Optional, for replies: in the app, WhatsApp, Configuration, set the callback URL shown in the Replies box below and the same Verify token, and paste the App secret here.",
      "Send yourself a test message with the button at the bottom of this page.",
    ],
  },
  {
    id: "personal",
    title: "Personal WhatsApp by QR code",
    text: "Links a normal WhatsApp account, like WhatsApp Web. You scan a QR code once with the sender phone and the invitations go out from that number.",
    warn: "For people who run servers: it needs the bridge service running on an always-on server of your own with an https address. If you do not have one, use WhatsApp from this PC above. Bulk sending from a personal number can get the number banned by WhatsApp, so keep lists small or use the official API.",
    steps: [
      "Run the bridge (the bridge folder of the website code, see its README) on your server.",
      "Enter its https address in Bridge URL below, and the same Bridge token and Inbound secret as on the server. Save.",
      "Press Start QR session. On the sender phone open WhatsApp, Linked devices, Link a device, and scan the code shown in the status card.",
      "Press Test connection: the status card turns green with the linked number.",
    ],
  },
  {
    id: "openwa",
    title: "OpenWA",
    text: "An OpenWA server you run yourself (unofficial WhatsApp automation).",
    warn: "Unofficial automation carries the same ban risk as a personal number.",
    steps: ["Run an OpenWA server with an API key.", "Enter its URL and the API key below, save, then Test connection."],
  },
  {
    id: "manual",
    title: "Manual (no connection)",
    text: "Nothing is sent automatically. The send bar walks you through the guests one by one: download the card, open WhatsApp with the text, mark as sent.",
  },
];

function randomToken() {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function SecretField({ label, info, value, onChange, onClear, help, canGenerate }: { label: string; info: SecretInfo; value: string; onChange: (v: string) => void; onClear: () => void; help?: string; canGenerate?: boolean }) {
  return (
    <div>
      <label className="block text-sm text-gray-700 mb-1">
        {label}{" "}
        {info.set ? (
          <span className="ml-1 px-2 py-0.5 rounded-full text-xs bg-green-100 text-green-800">
            Configured{info.hint ? ` ${info.hint}` : ""}{info.fromEnv ? " (from environment)" : ""}
          </span>
        ) : (
          <span className="ml-1 px-2 py-0.5 rounded-full text-xs bg-gray-100 text-gray-600">Not set</span>
        )}
        {info.unreadable && <span className="ml-1 px-2 py-0.5 rounded-full text-xs bg-red-100 text-red-800">Cannot be decrypted, enter it again</span>}
      </label>
      <div className="flex gap-2">
        <input
          className={inputClass}
          type={canGenerate && value ? "text" : "password"}
          autoComplete="new-password"
          spellCheck={false}
          placeholder={info.set ? "Leave empty to keep the saved value" : "Enter value"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        {canGenerate && <button type="button" onClick={() => onChange(randomToken())} className={smallBtn}>Generate</button>}
        {info.set && !info.fromEnv && <button type="button" onClick={onClear} className={smallBtn}>Remove</button>}
      </div>
      {help && <p className="text-xs text-gray-500 mt-1">{help}</p>}
    </div>
  );
}

export default function WhatsAppSettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [form, setForm] = useState({ provider: "manual" as Provider, graphVersion: "v23.0", phoneNumberId: "", senderPhone: "", bridgeUrl: "", openwaApiUrl: "", includeCardLinkInText: false });
  const [secretInputs, setSecretInputs] = useState<Record<SecretName, string>>({ accessToken: "", bridgeToken: "", openwaApiKey: "", verifyToken: "", appSecret: "", inboundSecret: "" });
  const [clear, setClear] = useState<Set<SecretName>>(new Set());
  const [status, setStatus] = useState<ProviderStatusRow | null>(null);
  const [health, setHealth] = useState<Health | null>(null);
  const [busy, setBusy] = useState("");
  const [toast, setToast] = useState<string | null>(null);
  const [lastCheck, setLastCheck] = useState<Date | null>(null);
  const [testPhone, setTestPhone] = useState("");
  const [testLang, setTestLang] = useState<"EN" | "AR">("EN");
  const [testResult, setTestResult] = useState<string | null>(null);
  // PC sender: live state (refreshed every 5 s) and the key, held only until the page is left.
  const [pc, setPc] = useState<{ keySet: boolean; agent: PcAgent | null }>({ keySet: false, agent: null });
  const [pcKey, setPcKey] = useState("");
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const applySettings = useCallback((s: Settings) => {
    setSettings(s);
    setPc({ keySet: s.pcKeySet === true, agent: s.agent ?? null });
    setForm({ provider: s.provider, graphVersion: s.graphVersion, phoneNumberId: s.phoneNumberId, senderPhone: s.senderPhone, bridgeUrl: s.bridgeUrl, openwaApiUrl: s.openwaApiUrl, includeCardLinkInText: s.includeCardLinkInText === true });
    setSecretInputs({ accessToken: "", bridgeToken: "", openwaApiKey: "", verifyToken: "", appSecret: "", inboundSecret: "" });
    setClear(new Set());
  }, []);

  const loadHealth = useCallback(async () => {
    try {
      setHealth(await api<Health>("/api/admin/invitations/health"));
    } catch {
      setHealth(null);
    }
  }, []);

  useEffect(() => {
    api<Settings>("/api/admin/invitations/settings").then(applySettings).catch(() => setToast("Failed to load settings"));
    loadHealth();
    // First status check on arrival, so the status card says at once whether WhatsApp is connected.
    api<ProviderStatusRow>("/api/admin/invitations/status")
      .then((st) => {
        setStatus(st);
        setLastCheck(new Date());
      })
      .catch(() => undefined);
  }, [applySettings, loadHealth]);

  // The PC sender reports to the site by itself; this only reads its last heartbeat.
  const watchPc = settings?.provider === "pc" || form.provider === "pc";
  useEffect(() => {
    if (!watchPc) return;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      api<Settings>("/api/admin/invitations/settings")
        .then((s) => setPc({ keySet: s.pcKeySet === true, agent: s.agent ?? null }))
        .catch(() => undefined);
    }, 5_000);
    return () => clearInterval(timer);
  }, [watchPc]);

  async function createPcKey() {
    if (pc.keySet && !confirm("Create a new PC key? PCs using the old key are disconnected until you give them the new one.")) return;
    setBusy("pckey");
    try {
      const r = await api<{ key: string }>("/api/admin/invitations/pc-key", { method: "POST", body: JSON.stringify({ activate: true }) });
      applySettings(await api<Settings>("/api/admin/invitations/settings"));
      setPcKey(r.key);
      setStatus(null);
      setToast("PC key created. Copy it now.");
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Could not create the PC key");
    } finally {
      setBusy("");
    }
  }

  async function testSend() {
    setBusy("test");
    setTestResult(null);
    try {
      const r = await api<{ provider: string; sent: boolean; waUrl?: string | null; withCard?: boolean }>("/api/admin/invitations/test-send", {
        method: "POST",
        body: JSON.stringify({ phone: testPhone, language: testLang }),
      });
      if (r.provider === "manual") {
        if (r.waUrl) {
          const win = window.open(r.waUrl, "_blank");
          if (win) win.opener = null;
        }
        setTestResult("The provider is manual, so nothing was sent automatically: WhatsApp was opened with the test text. Connect a provider above to send automatically.");
      } else {
        setTestResult(`Sent through ${r.provider}${r.withCard ? " with the sample card attached" : " (text only, the card could not be rendered)"}. Check the phone.`);
      }
    } catch (err) {
      setTestResult(`Not sent: ${err instanceof Error ? err.message : "unknown error"}`);
    } finally {
      setBusy("");
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy("save");
    try {
      const secrets = Object.fromEntries(Object.entries(secretInputs).filter(([, v]) => v.trim() !== ""));
      const body = { ...form, ...secrets, ...(clear.size ? { clearSecrets: Array.from(clear) } : {}) };
      applySettings(await api<Settings>("/api/admin/invitations/settings", { method: "PUT", body: JSON.stringify(body) }));
      setToast("Settings saved");
      setStatus(null);
      loadHealth();
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Failed to save settings");
    } finally {
      setBusy("");
    }
  }

  async function check(start = false) {
    setBusy(start ? "start" : "check");
    try {
      setStatus(
        start
          ? await api<ProviderStatusRow>("/api/admin/invitations/status", { method: "POST", body: JSON.stringify({ action: "start" }) })
          : await api<ProviderStatusRow>("/api/admin/invitations/status"),
      );
      setLastCheck(new Date());
    } catch (err) {
      setToast(err instanceof Error ? err.message : "Check failed");
    } finally {
      setBusy("");
    }
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setToast("Copied");
    } catch {
      setToast("Could not copy");
    }
  }

  if (!settings) return <div className="text-center py-12 text-gray-500">Loading...</div>;
  const secret = (n: SecretName) => ({
    info: settings.secrets[n],
    value: secretInputs[n],
    onChange: (v: string) => setSecretInputs({ ...secretInputs, [n]: v }),
    onClear: () => {
      setClear(new Set(clear).add(n));
      setSecretInputs({ ...secretInputs, [n]: "" });
      setToast(`${n} will be removed when you save`);
    },
  });
  const base = health?.siteUrl ?? "";
  const pcSaved = settings.provider === "pc";
  const pcReady = pcSaved && pc.agent?.online === true && pc.agent.state === "ready";
  const advanced = PROVIDER_INFO.filter((p) => p.id === "personal");
  const main = PROVIDER_INFO.filter((p) => p.id !== "personal");

  const providerCard = (p: (typeof PROVIDER_INFO)[number]) => (
    <div key={p.id} className={`border-2 rounded-lg p-3 ${form.provider === p.id ? "border-blue-500 bg-blue-50/60" : "border-gray-200"}`}>
      <label className="flex gap-3 items-start cursor-pointer">
        <input type="radio" name="provider" className="mt-1" checked={form.provider === p.id} onChange={() => setForm({ ...form, provider: p.id })} />
        <span className="text-sm">
          <span className="font-medium text-gray-900 text-base">{p.title}</span>
          {p.badge && <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-green-100 text-green-800">{p.badge}</span>}
          <span className="block text-gray-600 mt-0.5">{p.text}</span>
          {p.warn && <span className="block text-amber-800 text-xs mt-1">{p.warn}</span>}
        </span>
      </label>
      {form.provider === p.id && p.steps && (
        <ol className="mt-3 ml-7 list-decimal text-sm text-gray-800 grid gap-1">
          {p.steps.map((step) => <li key={step}>{step}</li>)}
        </ol>
      )}
      {form.provider === p.id && p.id === "pc" && (
        <div className="mt-3 ml-7 text-sm text-gray-800">
          <ol className="list-decimal grid gap-3">
            <li>
              Press <a href={PC_DOWNLOAD} download className={`${primaryBtn} inline-block mx-1`}>Download the PC sender</a> Unzip it anywhere on the PC.
            </li>
            <li>
              Press <button type="button" className={`${primaryBtn} mx-1`} disabled={busy !== ""} onClick={createPcKey}>{busy === "pckey" ? "Creating..." : pc.keySet ? "Create a new PC key" : "Create PC key"}</button> then press Copy.
              {pc.keySet && !pcKey && <span className="ml-1 px-2 py-0.5 rounded-full text-xs bg-green-100 text-green-800">A key exists</span>}
              {pcKey && (
                <div className="mt-2 border border-amber-300 bg-amber-50 rounded p-2">
                  <div className="flex gap-2">
                    <input className={`${inputClass} font-mono`} readOnly value={pcKey} aria-label="PC key" onFocus={(e) => e.currentTarget.select()} />
                    <button type="button" className={primaryBtn} onClick={() => copy(pcKey)}>Copy</button>
                  </div>
                  <p className="text-xs text-amber-900 mt-1">This key is shown only once. Creating a new one disconnects PCs using the old key.</p>
                </div>
              )}
            </li>
            <li>On the PC, double-click <strong>Start LORA WhatsApp.bat</strong> and paste the key when it asks (first time only).</li>
            <li>A page opens on the PC with a QR code. On the phone open WhatsApp, Linked devices, Link a device, and scan it.</li>
            <li>This page then shows <strong>PC sender online, connected as +962...</strong> in the status card at the top. Then go to an event and press Send.</li>
          </ol>
          <p className="text-xs text-gray-600 mt-3">Creating the key also selects this way of sending. The PC needs Node.js (free, from nodejs.org) and Google Chrome or Microsoft Edge: the start file tells you if one is missing. To use another PC, unzip the same download there and paste the same key.</p>
        </div>
      )}
    </div>
  );

  return (
    <div className="space-y-6 max-w-3xl">
      <Link href="/admin/invitations" className="text-sm text-blue-600 hover:underline">Back to invitations</Link>
      <h1 className="text-2xl font-bold text-gray-900">Connect WhatsApp</h1>
      <p className="text-sm text-gray-600 -mt-4">This is where the invitations are connected to WhatsApp. Pick one way below and follow its steps.</p>

      {pcSaved ? (
        <section className={`rounded-lg shadow p-4 border-2 ${pcReady ? "bg-green-50 border-green-300" : "bg-white border-gray-200"}`} aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-wide text-gray-500">Status</p>
              <p className={`mt-1 inline-block px-3 py-1.5 rounded-full text-sm font-medium ${pcReady ? "bg-green-100 text-green-800" : pc.agent?.online ? "bg-amber-100 text-amber-800" : "bg-red-100 text-red-800"}`}>
                <span className={`inline-block w-2 h-2 rounded-full mr-2 align-middle ${pcReady ? "bg-green-600" : "bg-gray-400"}`} />
                {pcAgentText(pc.agent, pc.keySet)}
              </p>
            </div>
            <dl className="grid grid-cols-3 gap-4 text-sm">
              <div><dt className="text-xs text-gray-500">Way of sending</dt><dd className="text-gray-900 font-medium">WhatsApp from this PC</dd></div>
              <div><dt className="text-xs text-gray-500">Connected number</dt><dd className="text-gray-900 font-medium">{pcReady && pc.agent?.phone ? `+${pc.agent.phone}${pc.agent.name ? ` (${pc.agent.name})` : ""}` : "none"}</dd></div>
              <div><dt className="text-xs text-gray-500">Last seen</dt><dd className="text-gray-900 font-medium">{pc.agent?.seenAt ? new Date(pc.agent.seenAt).toLocaleTimeString() : "never"}</dd></div>
            </dl>
          </div>
          <p className="text-xs text-gray-500 mt-2">Refreshes by itself every 5 seconds. The PC sender is the window that opens when you double-click Start LORA WhatsApp.bat on the PC.</p>
        </section>
      ) : (
      <section className={`rounded-lg shadow p-4 border-2 ${status?.state === "ready" ? "bg-green-50 border-green-300" : "bg-white border-gray-200"}`} aria-live="polite">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs uppercase tracking-wide text-gray-500">Status</p>
              <div className="mt-1"><WhatsAppPill status={status} /></div>
            </div>
            <dl className="grid grid-cols-3 gap-4 text-sm">
              <div><dt className="text-xs text-gray-500">Provider</dt><dd className="text-gray-900 font-medium">{PROVIDER_INFO.find((p) => p.id === (status?.provider ?? settings.provider))?.title ?? settings.provider}</dd></div>
              <div><dt className="text-xs text-gray-500">Connected number</dt><dd className="text-gray-900 font-medium">{status?.accountPhone ? `+${status.accountPhone}` : settings.senderPhone ? `${settings.senderPhone} (not verified)` : "none"}</dd></div>
              <div><dt className="text-xs text-gray-500">Last check</dt><dd className="text-gray-900 font-medium">{lastCheck ? lastCheck.toLocaleTimeString() : "not yet"}</dd></div>
            </dl>
            <button type="button" className={secondaryBtn} disabled={busy !== ""} onClick={() => check(false)}>{busy === "check" ? "Checking..." : "Check now"}</button>
          </div>
          {status?.error && <p className="text-sm text-red-700 mt-2">{status.error}</p>}
          {status?.qrDataUrl && (
            <div className="mt-3 flex flex-wrap items-center gap-4">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={status.qrDataUrl} alt="WhatsApp QR code" width={220} height={220} className="border border-gray-200 bg-white" />
              <div className="text-sm text-gray-700">
                <p className="font-medium">Scan with the sender phone</p>
                <p>WhatsApp, Linked devices, Link a device.</p>
                <button type="button" className={`${smallBtn} mt-2`} onClick={() => check(false)}>Refresh QR</button>
              </div>
            </div>
          )}
        </section>
      )}

      {!settings.encryptionReady && (
        <p className="bg-red-50 border border-red-200 text-red-800 text-sm rounded p-3">
          No encryption key is configured on the server. Set INVITE_ENC_KEY (at least 16 random characters), ADMIN_SECRET or AUTH_SECRET in the environment before saving any token or secret. Secrets cannot be saved until then.
        </p>
      )}

      <form onSubmit={save} className="bg-white rounded-lg shadow p-4 grid gap-4">
        <fieldset className="grid gap-3">
          <legend className="text-sm font-semibold text-gray-900 mb-1">How do you want to send?</legend>
          {main.map(providerCard)}
          <details className="border border-gray-200 rounded-lg" open={advancedOpen || form.provider === "personal"} onToggle={(e) => setAdvancedOpen(e.currentTarget.open)}>
            <summary className="cursor-pointer px-3 py-2 text-sm font-medium text-gray-700">Advanced: your own bridge server</summary>
            <div className="p-3 pt-0 grid gap-3">
              {advanced.map(providerCard)}
              {form.provider === "personal" && (
                <div className="grid gap-3 border-t border-gray-100 pt-3">
                  <div>
                    <label className="block text-sm text-gray-700 mb-1">Bridge URL</label>
                    <input className={inputClass} placeholder="https://your-bridge.example.com" value={form.bridgeUrl} onChange={(e) => setForm({ ...form, bridgeUrl: e.target.value })} />
                  </div>
                  <SecretField label="Bridge token" {...secret("bridgeToken")} canGenerate help="Must match BRIDGE_TOKEN on the bridge server." />
                  <SecretField label="Inbound secret" {...secret("inboundSecret")} canGenerate help="Must match INBOUND_SECRET on the bridge so replies can update RSVPs." />
                </div>
              )}
              {form.provider === "personal" && <div><button type="button" className={secondaryBtn} disabled={busy !== ""} onClick={() => check(true)}>{busy === "start" ? "Starting..." : "Start QR session"}</button></div>}
            </div>
          </details>
        </fieldset>

        {form.provider !== "pc" && (
          <div>
            <label className="block text-sm text-gray-700 mb-1">Sender phone (shown to you, with country code)</label>
            <input className={inputClass} inputMode="tel" placeholder="962791234567" value={form.senderPhone} onChange={(e) => setForm({ ...form, senderPhone: e.target.value })} />
          </div>
        )}

        {form.provider === "meta" && (
          <div className="grid gap-3 border-t border-gray-100 pt-3">
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <label className="block text-sm text-gray-700 mb-1">Phone number ID</label>
                <input className={inputClass} inputMode="numeric" value={form.phoneNumberId} onChange={(e) => setForm({ ...form, phoneNumberId: e.target.value })} />
              </div>
              <div>
                <label className="block text-sm text-gray-700 mb-1">Graph API version</label>
                <input className={inputClass} placeholder="v23.0" value={form.graphVersion} onChange={(e) => setForm({ ...form, graphVersion: e.target.value })} />
              </div>
            </div>
            <SecretField label="Access token" {...secret("accessToken")} help="A permanent system user token with whatsapp_business_messaging. Write-only: it is never shown again." />
            <SecretField label="Webhook verify token" {...secret("verifyToken")} canGenerate help="Any random text. Enter the same value in Meta when you configure the webhook." />
            <SecretField label="App secret" {...secret("appSecret")} help="Meta app, Settings, Basic. Used to check the signature of every incoming webhook call. Strongly recommended." />
          </div>
        )}

        {form.provider === "openwa" && (
          <div className="grid gap-3 border-t border-gray-100 pt-3">
            <div>
              <label className="block text-sm text-gray-700 mb-1">OpenWA API URL</label>
              <input className={inputClass} placeholder="https://openwa.example.com" value={form.openwaApiUrl} onChange={(e) => setForm({ ...form, openwaApiUrl: e.target.value })} />
            </div>
            <SecretField label="OpenWA API key" {...secret("openwaApiKey")} />
            <SecretField label="Inbound secret" {...secret("inboundSecret")} canGenerate help="Send it as the X-Webhook-Secret header from the OpenWA webhook." />
          </div>
        )}

        <div className="border border-gray-200 rounded p-3">
          <p className="text-sm font-medium text-gray-800 mb-1">Personalised cards</p>
          <label className="flex items-start gap-2 text-sm text-gray-700">
            <input type="checkbox" className="mt-1" checked={form.includeCardLinkInText} onChange={(e) => setForm({ ...form, includeCardLinkInText: e.target.checked })} />
            <span>
              Add the guest&apos;s card link as a line in the manual click-to-chat message (Open WhatsApp and Copy message).
              <span className="block text-xs text-gray-500">Off by default: the RSVP page already shows the card. Automated providers send the card as the image, so they never need the link.</span>
            </span>
          </label>
        </div>

        <div className="flex flex-wrap gap-2">
          <button className={primaryBtn} disabled={busy === "save"}>{busy === "save" ? "Saving..." : "Save settings"}</button>
          {form.provider !== "pc" && <button type="button" className={secondaryBtn} disabled={busy !== ""} onClick={() => check(false)}>{busy === "check" ? "Testing..." : "Test connection"}</button>}
        </div>
        <p className="text-xs text-gray-500">Save first, then test. Tokens and secrets are encrypted before they are stored and are never sent back to this page.</p>
      </form>

      {status && !pcSaved && (
        <div className="bg-white rounded-lg shadow p-4 text-sm" aria-live="polite">
          <div className="flex flex-wrap items-center gap-2 mb-1">
            <strong className="text-gray-900">Connection details</strong>
            <ProviderPill status={status} />
            {status.displayName && <span className="text-gray-600">{status.displayName}</span>}
          </div>
          <p className="text-xs text-gray-500">Throttle: one message every {status.throttleMs} ms. Largest batch per request: {status.maxBatch}.</p>
        </div>
      )}

      {pcSaved ? (
        <div className="bg-white rounded-lg shadow p-4 text-sm">
          <h2 className="text-base font-semibold text-gray-900 mb-1">Test it</h2>
          <p className="text-gray-600">Open an event, add yourself as a guest with your own number, tick your name and press Queue 1 selected for the PC sender. The message arrives from the WhatsApp on the PC within a few seconds.</p>
        </div>
      ) : (
      <div className="bg-white rounded-lg shadow p-4 text-sm">
        <h2 className="text-base font-semibold text-gray-900 mb-1">Test: send me a message</h2>
        <p className="text-gray-600 mb-2">Sends the active message template (with a sample name and a sample card) to the number you type, through the provider saved above. It counts as a test, not as a guest: nothing is stored.</p>
        <div className="flex flex-wrap gap-2 items-center">
          <input className={`${inputClass} w-56`} inputMode="tel" placeholder="962791234567" value={testPhone} onChange={(e) => setTestPhone(e.target.value)} aria-label="Test phone number" />
          <select className={`${inputClass} w-auto`} value={testLang} onChange={(e) => setTestLang(e.target.value as "EN" | "AR")} aria-label="Test language">
            <option value="EN">English message</option>
            <option value="AR">Arabic message</option>
          </select>
          <button type="button" className={primaryBtn} disabled={busy !== "" || !testPhone.trim()} onClick={testSend}>{busy === "test" ? "Sending..." : "Send test message"}</button>
        </div>
        {testResult && <p className="mt-2 text-gray-800">{testResult}</p>}
      </div>
      )}

      <div className="bg-white rounded-lg shadow p-4 text-sm">
        <h2 className="text-base font-semibold text-gray-900 mb-2">Replies by WhatsApp (webhook)</h2>
        <p className="text-gray-600 mb-2">Guests can answer by replying YES or NO (also نعم / لا and the reply buttons). Only exact phone matches of Open events are updated and nothing is sent back. With WhatsApp from this PC the replies come in through the PC sender while it is running: nothing to set up here.</p>
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-gray-700 w-28">Meta callback</span>
            <code className="bg-gray-50 px-2 py-1 rounded text-xs break-all">{base}/api/whatsapp/webhook</code>
            <button type="button" className={smallBtn} onClick={() => copy(`${base}/api/whatsapp/webhook`)}>Copy</button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-gray-700 w-28">Bridge / OpenWA</span>
            <code className="bg-gray-50 px-2 py-1 rounded text-xs break-all">{base}/api/whatsapp/inbound</code>
            <button type="button" className={smallBtn} onClick={() => copy(`${base}/api/whatsapp/inbound`)}>Copy</button>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-4 text-sm">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-base font-semibold text-gray-900">Health</h2>
          <button type="button" className={smallBtn} onClick={loadHealth}>Refresh</button>
        </div>
        {!health ? (
          <p className="text-gray-500">Could not load the health check.</p>
        ) : (
          <ul className="grid gap-1">
            <HealthRow ok={health.tablesOk} label="Database tables" detail={health.tablesOk ? "all present" : `missing: ${Object.entries(health.tables).filter(([, v]) => !v).map(([k]) => k).join(", ")}. Run invitations.sql.`} />
            <HealthRow ok={health.encryptionReady} label="Encryption key for secrets" detail={health.encryptionReady ? "available" : "set INVITE_ENC_KEY, ADMIN_SECRET or AUTH_SECRET"} />
            <HealthRow ok={health.secretsUnreadable.length === 0} label="Stored secrets readable" detail={health.secretsUnreadable.length ? `re-enter: ${health.secretsUnreadable.join(", ")}` : "yes"} />
            <HealthRow ok={health.providerConfigured} label={`Provider ${health.provider ?? ""}`} detail={health.providerConfigured ? "configured" : "not configured"} />
            <HealthRow ok={health.driveConfigured} label="Google Drive (template images)" detail={health.driveConfigured ? "configured" : "not configured, paste an image link instead"} />
            <HealthRow ok={health.sheetsCredentials} label="Google credentials for sheet tabs" detail={health.sheetsCredentials ? "configured" : "not configured, only the tab in the link can be read"} />
            <HealthRow ok={health.webhook.verifyTokenSet} label="Webhook verify token" detail={health.webhook.verifyTokenSet ? "set" : "not set (needed for Meta)"} />
            <HealthRow ok={health.webhook.appSecretSet} label="Webhook signature check (app secret)" detail={health.webhook.appSecretSet ? "on" : "off: set the app secret"} />
            <HealthRow ok={health.webhook.inboundSecretSet} label="Bridge / OpenWA inbound secret" detail={health.webhook.inboundSecretSet ? "set" : "not set (only needed for those providers)"} />
            <HealthRow ok={health.pcKeySet === true} label="PC sender key" detail={health.pcKeySet ? "created" : "not created (only needed for WhatsApp from this PC)"} />
            <li className="text-gray-600 pt-1">Messages: {health.messages.ready} ready, {(health.messages.queued ?? 0) + (health.messages.sending ?? 0)} in the queue, {health.messages.sent} sent, {health.messages.failed} failed. Last WhatsApp reply: {health.webhook.lastInboundAt ? new Date(health.webhook.lastInboundAt).toLocaleString() : "none yet"}.</li>
          </ul>
        )}
      </div>

      {toast && <Toast message={toast} onClose={() => setToast(null)} />}
    </div>
  );
}

function HealthRow({ ok, label, detail }: { ok: boolean; label: string; detail: string }) {
  return (
    <li className="flex gap-2 items-baseline">
      <span className={`inline-block w-2 h-2 rounded-full ${ok ? "bg-green-500" : "bg-amber-500"}`} aria-hidden />
      <span className="text-gray-800">{label}:</span>
      <span className="text-gray-600">{detail}</span>
    </li>
  );
}
