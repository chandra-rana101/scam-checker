// Asks Google Safe Browsing if a link is already reported as dangerous.
// Google never gets the link: we send only the first 4 bytes of its SHA-256 hashes.
// https://developers.google.com/safe-browsing/reference
import { URLS } from "./links.js";
import { removeInvisible } from "./text.js";

const API = "https://safebrowsing.googleapis.com/v5/hashes:search";
const THREATS = new Set(["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"]);
const MAX_LINKS = 10;

/** Writes every address the same way, as Google asks. */
function tidy(text) {
  for (let i = 0; i < 20; i++) {
    const next = text.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
    if (next === text) break;
    text = next;
  }
  return text.replace(/[^\x21-\x7e]|[#%]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"));
}

/** The link and its parent addresses: a whole website can be reported, not only one page. */
export function expressions(link) {
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(link) ? link : "http://" + link);
  } catch {
    return [];
  }
  const host = url.hostname.replace(/^\.+|\.+$/g, "").replace(/\.{2,}/g, ".");
  const path = tidy(url.pathname).replace(/\/{2,}/g, "/");
  const hosts = [host];
  if (!host.startsWith("[") && !/^[\d.]+$/.test(host)) {
    const parts = host.split(".");
    for (let n = Math.min(5, parts.length - 1); n >= 2; n--) hosts.push(parts.slice(-n).join("."));
  }
  const folders = path.split("/").slice(1, -1);
  const paths = [path + tidy(url.search), path, "/"];
  for (let n = 1; n <= Math.min(3, folders.length); n++) paths.push("/" + folders.slice(0, n).join("/") + "/");
  return [...new Set(hosts.flatMap((h) => paths.map((p) => h + p)))];
}

/** Returns true if any link in the message is reported. Throws if Google cannot be asked. */
export async function hasReportedLink(message, key) {
  const links = [...removeInvisible(message).matchAll(URLS)].map(([link]) => link.replace(/[.,;:!?)\]}]+$/, ""));
  const all = [...new Set(links)].slice(0, MAX_LINKS).flatMap(expressions);
  if (!all.length) return false;

  const hashes = await Promise.all(
    all.map(async (text) => Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))),
  );
  const ours = new Set(hashes.map((hash) => hash.toString("base64")));
  const prefixes = new Set(hashes.map((hash) => hash.subarray(0, 4).toString("base64")));
  const query = [...prefixes].map((p) => "hashPrefixes=" + encodeURIComponent(p)).join("&");
  const reply = await fetch(`${API}?alt=json&${query}`, {
    headers: { "X-Goog-Api-Key": key },
    signal: AbortSignal.timeout(4000),
  });
  if (!reply.ok) throw new Error("refused");
  const { fullHashes = [] } = await reply.json();
  return fullHashes.some(
    ({ fullHash, fullHashDetails = [] }) =>
      ours.has(fullHash) &&
      // Details with attributes are tests, or only count inside frames
      fullHashDetails.some((d) => THREATS.has(d.threatType) && !d.attributes?.length),
  );
}
