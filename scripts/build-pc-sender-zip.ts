/**
 * Builds public/downloads/lora-whatsapp-sender.zip from the pc-sender folder:
 * the download behind "Download the PC sender" on the Connect WhatsApp page.
 *
 *   pnpm pc-sender:zip
 *
 * Only the five files the owner needs go in (no node_modules, no tests, no
 * key, no session), inside one folder "lora-whatsapp-sender". The Windows
 * files get CRLF line endings. The output is deterministic (fixed dates, fixed
 * order), so rebuilding without a change gives the same bytes, and a test
 * fails when the zip in the repository is older than the sources.
 * No dependency: a plain ZIP (deflate) is written with node:zlib.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync, inflateRawSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PC_SENDER_DIR = path.join(ROOT, "pc-sender");
export const PC_SENDER_ZIP = path.join(ROOT, "public", "downloads", "lora-whatsapp-sender.zip");
export const PC_SENDER_FOLDER = "lora-whatsapp-sender";
/** Everything the download contains, in this order. */
export const PC_SENDER_FILES = ["READ-ME-FIRST.txt", "Start LORA WhatsApp.bat", "start.ps1", "sender.mjs", "package.json"] as const;
const CRLF_FILES = /\.(bat|ps1|txt)$/i;

/** The bytes of one source file as they go in the zip (Windows line endings for the Windows files). */
export function packedBytes(name: string, dir = PC_SENDER_DIR): Buffer {
  // Normalised first, so a Windows checkout with converted line endings packs the same bytes.
  const text = readFileSync(path.join(dir, name), "utf8").replace(/\r\n/g, "\n");
  return Buffer.from(CRLF_FILES.test(name) ? text.replace(/\n/g, "\r\n") : text, "utf8");
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// 2026-01-01 00:00:00 in DOS format: fixed so the zip does not change between builds.
const DOS_TIME = 0;
const DOS_DATE = ((2026 - 1980) << 9) | (1 << 5) | 1;

export function buildZip(entries: { name: string; data: Buffer }[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, "utf8");
    const packed = deflateRawSync(entry.data, { level: 9 });
    const crc = crc32(entry.data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // names are UTF-8
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(packed.length, 18);
    local.writeUInt32LE(entry.data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, packed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4); // made by
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(packed.length, 20);
    central.writeUInt32LE(entry.data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + packed.length;
  }
  const directory = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, directory, end]);
}

/** Reads a zip written by buildZip (or any plain deflate / stored zip) back into name -> bytes. */
export function readZip(zip: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0) throw new Error("Not a zip file");
  const count = zip.readUInt16LE(end + 10);
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (zip.readUInt32LE(at) !== 0x02014b50) throw new Error("Broken zip directory");
    const method = zip.readUInt16LE(at + 10);
    const crc = zip.readUInt32LE(at + 16);
    const packedSize = zip.readUInt32LE(at + 20);
    const nameLength = zip.readUInt16LE(at + 28);
    const extraLength = zip.readUInt16LE(at + 30);
    const commentLength = zip.readUInt16LE(at + 32);
    const localAt = zip.readUInt32LE(at + 42);
    const name = zip.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    const dataAt = localAt + 30 + zip.readUInt16LE(localAt + 26) + zip.readUInt16LE(localAt + 28);
    const packed = zip.subarray(dataAt, dataAt + packedSize);
    const data = method === 8 ? inflateRawSync(packed) : Buffer.from(packed);
    if (crc32(data) !== crc) throw new Error(`Checksum mismatch in ${name}`);
    out.set(name, data);
    at += 46 + nameLength + extraLength + commentLength;
  }
  return out;
}

export function buildPcSenderZip(dir = PC_SENDER_DIR): Buffer {
  return buildZip(PC_SENDER_FILES.map((name) => ({ name: `${PC_SENDER_FOLDER}/${name}`, data: packedBytes(name, dir) })));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const zip = buildPcSenderZip();
  mkdirSync(path.dirname(PC_SENDER_ZIP), { recursive: true });
  writeFileSync(PC_SENDER_ZIP, zip);
  console.log(`Wrote ${path.relative(ROOT, PC_SENDER_ZIP)} (${zip.length} bytes, ${PC_SENDER_FILES.length} files)`);
}
