import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { PC_SENDER_DIR, PC_SENDER_FILES, PC_SENDER_FOLDER, PC_SENDER_ZIP, buildPcSenderZip, buildZip, crc32, packedBytes, readZip } from "../../../scripts/build-pc-sender-zip";

/**
 * The download behind "Download the PC sender". The zip is committed, so this
 * checks that it exists, holds exactly the five files the owner needs, and is
 * not older than the sources in pc-sender/ (rebuild with `pnpm pc-sender:zip`).
 */
const EM_DASH = String.fromCharCode(0x2014);

describe("public/downloads/lora-whatsapp-sender.zip", () => {
  it("the zip writer and reader agree (round trip, checksum)", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
    const zip = buildZip([
      { name: "a/one.txt", data: Buffer.from("hello\r\n".repeat(50)) },
      { name: "a/two with space.bin", data: Buffer.from([0, 1, 2, 255]) },
    ]);
    const back = readZip(zip);
    expect([...back.keys()]).toEqual(["a/one.txt", "a/two with space.bin"]);
    expect(back.get("a/one.txt")!.toString()).toBe("hello\r\n".repeat(50));
    expect([...back.get("a/two with space.bin")!]).toEqual([0, 1, 2, 255]);
  });

  it("exists, is small, and contains the bat, the ps1, sender.mjs, package.json and the read-me, and nothing else", () => {
    expect(existsSync(PC_SENDER_ZIP)).toBe(true);
    const zip = readFileSync(PC_SENDER_ZIP);
    expect(zip.length).toBeLessThan(100_000);
    const names = [...readZip(zip).keys()];
    expect(names.sort()).toEqual(
      ["READ-ME-FIRST.txt", "Start LORA WhatsApp.bat", "package.json", "sender.mjs", "start.ps1"].map((n) => `${PC_SENDER_FOLDER}/${n}`).sort(),
    );
    expect(new Set(PC_SENDER_FILES).size).toBe(5);
    for (const n of names) expect(n).not.toMatch(/node_modules|lora-key|session|\.env|test\//);
  });

  it("is up to date with pc-sender/ (run `pnpm pc-sender:zip` after changing the sender)", () => {
    const committed = readZip(readFileSync(PC_SENDER_ZIP));
    for (const name of PC_SENDER_FILES) {
      expect(committed.get(`${PC_SENDER_FOLDER}/${name}`)?.equals(packedBytes(name)), `${name} differs from pc-sender/${name}`).toBe(true);
    }
    expect(readFileSync(PC_SENDER_ZIP).equals(buildPcSenderZip())).toBe(true); // deterministic build
  });

  it("the Windows files have Windows line endings and plain ASCII; no secret is packed", () => {
    const files = readZip(readFileSync(PC_SENDER_ZIP));
    const get = (n: string) => files.get(`${PC_SENDER_FOLDER}/${n}`)!;
    for (const name of ["Start LORA WhatsApp.bat", "start.ps1", "READ-ME-FIRST.txt"]) {
      const text = get(name).toString("latin1");
      expect(text.replace(/\r\n/g, ""), name).not.toMatch(/[\r\n]/); // every line ends with CRLF
      expect([...get(name)].every((b) => b < 128), `${name} must be ASCII`).toBe(true);
    }
    expect(get("Start LORA WhatsApp.bat").toString()).toContain('-ExecutionPolicy Bypass -File "%~dp0start.ps1"');
    const all = [...files.values()].map((b) => b.toString("utf8")).join("\n");
    expect(all).not.toContain(EM_DASH);
    // No key, token or private address is shipped: the key is typed on the PC and stored in lora-key.txt there.
    expect(all).not.toMatch(/[A-Za-z0-9_-]{43}/);
    expect(all).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY|supabase\.co|postgres(ql)?:\/\//i);
    const pkg = JSON.parse(get("package.json").toString()) as { type: string; dependencies: Record<string, string>; devDependencies?: unknown };
    expect(pkg.type).toBe("module");
    expect(Object.keys(pkg.dependencies).sort()).toEqual(["express", "qrcode", "whatsapp-web.js"]);
    expect(pkg.devDependencies).toBeUndefined();
  });

  it("the sender binds to 127.0.0.1 only, talks to lorajo.org by default, and its start script covers the promised checks", () => {
    const sender = readFileSync(path.join(PC_SENDER_DIR, "sender.mjs"), "utf8");
    expect(sender).toContain('const HOST = "127.0.0.1"');
    expect(sender).toContain("const PORT = 4310");
    expect(sender).toContain('"https://www.lorajo.org"');
    expect(sender).toContain("The PC key is wrong or was replaced. Delete lora-key.txt and start again.");
    expect(sender).not.toMatch(/console\.(log|error|warn)\([^)]*\bKEY\b/);
    const ps1 = readFileSync(path.join(PC_SENDER_DIR, "start.ps1"), "utf8");
    for (const needle of ["nodejs.org", "PUPPETEER_SKIP_DOWNLOAD", "chrome.exe", "msedge.exe", "ProgramFiles(x86)", "LOCALAPPDATA", "lora-key.txt", "[Text.Encoding]::ASCII", "node sender.mjs"]) expect(ps1, needle).toContain(needle);
  });

  it("the repository keeps the sender out of the Next.js build, lint and tests, and never commits a key or a session", () => {
    const root = path.resolve(PC_SENDER_DIR, "..");
    expect(JSON.parse(readFileSync(path.join(root, "tsconfig.json"), "utf8")).exclude).toContain("pc-sender");
    expect(readFileSync(path.join(root, "eslint.config.mjs"), "utf8")).toContain('"pc-sender/**"');
    const ignore = readFileSync(path.join(PC_SENDER_DIR, ".gitignore"), "utf8");
    for (const entry of ["node_modules", "session", "lora-key.txt"]) expect(ignore).toContain(entry);
    expect(readFileSync(path.join(root, ".gitignore"), "utf8")).toContain("!/public/downloads/lora-whatsapp-sender.zip");
    expect(readdirSync(PC_SENDER_DIR)).not.toContain("lora-key.txt");
  });

  it("the Connect WhatsApp page links the download and no longer advertises Render", () => {
    const page = readFileSync(path.resolve(PC_SENDER_DIR, "..", "src/app/admin/invitations/settings/page.tsx"), "utf8");
    expect(page).toContain('"/downloads/lora-whatsapp-sender.zip"');
    expect(page).toContain("Download the PC sender");
    expect(page).toContain("Create PC key");
    expect(page).toContain("This key is shown only once. Creating a new one disconnects PCs using the old key.");
    expect(page).toContain("Advanced: your own bridge server");
    expect(page).not.toMatch(/render\.com|Deploy the bridge on Render/i);
    expect(page.indexOf('id: "pc"')).toBeLessThan(page.indexOf('id: "meta"')); // first card
    const ui = ["settings/page.tsx", "_components/send-panel.tsx", "_components/provider-pill.tsx", "_components/shared.tsx", "_components/invitee-table.tsx", "[id]/page.tsx"]
      .map((f) => readFileSync(path.resolve(PC_SENDER_DIR, "..", "src/app/admin/invitations", f), "utf8"))
      .join("\n");
    expect(ui).not.toContain(EM_DASH);
    expect(ui).toContain("for the PC sender");
  });
});
