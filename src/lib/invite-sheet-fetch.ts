import { sheetCsvUrl } from "@/lib/invite-csv";

const MAX_BYTES = 1_000_000;
const MAX_REDIRECTS = 3;

/** Hosts a Google Sheets CSV export may redirect through. */
function allowedHost(host: string) {
  return host === "docs.google.com" || host.endsWith(".googleusercontent.com");
}

/**
 * Fetches a PUBLIC ("anyone with the link") Google Sheet as CSV on the server.
 * Only https docs.google.com URLs are accepted, redirects are followed
 * manually and only to Google hosts, with a size cap and a timeout.
 * Returns null on any failure (private sheet, bad URL, too large, timeout).
 */
export async function fetchPublicSheetCsv(sheetUrl: string): Promise<string | null> {
  const first = sheetCsvUrl(sheetUrl);
  if (!first) return null;
  let url: string = first;
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res: Response = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
        headers: { Accept: "text/csv" },
        cache: "no-store",
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) return null;
        const next = new URL(loc, url);
        if (next.protocol !== "https:" || !allowedHost(next.hostname)) return null;
        url = next.toString();
        continue;
      }
      if (!res.ok) return null;
      const type = res.headers.get("content-type") ?? "";
      if (!/text\/csv|text\/plain|application\/csv/i.test(type)) return null; // private sheets return an HTML sign-in page
      const reader = res.body?.getReader();
      if (!reader) return null;
      const chunks: Uint8Array[] = [];
      let total = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > MAX_BYTES) {
          await reader.cancel();
          return null;
        }
        chunks.push(value);
      }
      return new TextDecoder("utf-8").decode(Buffer.concat(chunks));
    }
  } catch {
    return null;
  }
  return null;
}
