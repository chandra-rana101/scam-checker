// Checks links by reading them. It never opens a link.
import { BRANDS } from "./data.js";
import { plain, removeInvisible } from "./text.js";

const SHORTENERS = new Set(["bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "cutt.ly", "rb.gy", "ow.ly", "shorturl.at"]);

// Links without http:// are only accepted with a known ending. Otherwise a
// missing space, as in "eSewa.Please call", would look like a website.
const ENDINGS = (
  "com net org info biz xyz top shop online site club live app dev io co me cc link click vip icu " +
  "store tech support help win np ae in uk us pk bd lk ru cn tk ml ga cf gq ly gl gle to"
).split(" ");
const ENDING = [...ENDINGS, ...ENDINGS.map((e) => e.toUpperCase())].join("|");
const W = "\\p{L}\\p{M}\\p{N}_";
const URL_SOURCE =
  `(?:[hH][tT][tT][pP][sS]?://|[wW][wW][wW]\\.)[^\\s<>"']+` +
  `|(?<![${W}@.\\-])(?:[${W}\\-]+\\.)+(?:${ENDING})(?![${W}@\\-])(?:[/?:][^\\s<>"']*)?`;
export const URLS = new RegExp(URL_SOURCE, "gu");
const ACTION = /\b(?:verify|log ?in|sign in|update|confirm|claim|pay|unlock|activate|refund)\b/i;

/** Decodes the xn-- form of a website name (RFC 3492). */
function punycode(input) {
  const out = [];
  const dash = input.lastIndexOf("-");
  if (dash > 0) out.push(...input.slice(0, dash));
  let n = 128, i = 0, bias = 72, at = dash > 0 ? dash + 1 : 0;
  while (at < input.length) {
    const start = i;
    for (let weight = 1, k = 36; ; k += 36) {
      const c = input.charCodeAt(at++);
      const digit = c >= 48 && c <= 57 ? c - 22 : c >= 97 && c <= 122 ? c - 97 : 99;
      if (digit === 99) throw new Error("broken");
      i += digit * weight;
      const t = Math.min(26, Math.max(1, k - bias));
      if (digit < t) break;
      weight *= 36 - t;
    }
    const size = out.length + 1;
    let delta = Math.floor((i - start) / (start === 0 ? 700 : 2));
    delta += Math.floor(delta / size);
    let k = 0;
    for (; delta > 455; k += 36) delta = Math.floor(delta / 35);
    bias = k + Math.floor((36 * delta) / (delta + 38));
    n += Math.floor(i / size);
    i %= size;
    out.splice(i++, 0, String.fromCodePoint(n));
  }
  return out.join("");
}

/** Returns { host, hasAt }. The host is null if the link is broken. */
export function splitUrl(url) {
  url = url.replace(/[.,;:!?)\]}]+$/, "").replaceAll("\\", "/").replace(/^https?:\/\//i, "");
  const area = url.split(/[/?#]/, 1)[0];
  const hasAt = area.includes("@");
  let host = area.slice(area.lastIndexOf("@") + 1).toLowerCase();
  if (host.startsWith("[")) {
    const ip6 = host.match(/^\[([0-9a-f:.]+)\](?::\d*)?$/);
    return { host: ip6 ? ip6[1] : null, hasAt };
  }
  host = host.replace(/:\d*$/, "").replace(/^\.+|\.+$/g, "");
  try {
    host = host.split(".").map((l) => (l.startsWith("xn--") ? punycode(l.slice(4)) : l)).join(".");
  } catch {
    return { host: null, hasAt };
  }
  return { host: host && !/[[\]]/.test(host) ? host : null, hasAt };
}

/** Turns look-alike letters into the English letters they imitate. */
const plainLetters = (host) => plain(host.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, ""));

function oneLetterDifferent(a, b) {
  if (a === b || Math.abs(a.length - b.length) > 1) return false;
  if (a.length === b.length) {
    const wrong = [...a].flatMap((c, i) => (c === b[i] ? [] : [i]));
    const [x, y] = wrong;
    return wrong.length === 1 || (wrong.length === 2 && y === x + 1 && a[x] === b[y] && a[y] === b[x]);
  }
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  return [...long].some((_, i) => long.slice(0, i) + long.slice(i + 1) === short);
}

const isKnown = (host) => BRANDS.some((b) => b.domains.some((d) => host === d || host.endsWith("." + d)));

export function copiedBrand(host) {
  if (isKnown(host)) return null;
  const labels = plainLetters(host).split(".").slice(0, -1);
  // Scammers also write 0 for o, 3 for e, and 1 for l or i
  const swap = { 0: "o", 3: "e", 5: "s" };
  const versions = [
    ...labels,
    ...labels.flatMap((l) => ["l", "i"].map((one) => l.replace(/[0135]/g, (d) => swap[d] ?? one))),
  ];
  for (const brand of BRANDS)
    for (const word of brand.words)
      for (const label of versions) {
        const parts = label.split("-");
        if (parts.includes(word)) return brand.name;
        if (!brand.inside) continue;
        if (label.replaceAll("-", "").includes(word)) return brand.name;
        if (word.length >= 5 && parts.some((part) => oneLetterDifferent(part, word))) return brand.name;
      }
  return null;
}

/** The links in a message that are real websites of brands we know. */
export function officialHosts(message) {
  const links = [...removeInvisible(message).matchAll(URLS)].map(([link]) => splitUrl(link));
  return [...new Set(links.filter(({ host, hasAt }) => host && !hasAt && isKnown(host)).map(({ host }) => host))].sort();
}

const isIp = (host) =>
  host.includes(":") || (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host.split(".").every((n) => Number(n) < 256));

/** Returns { found: {name: points}, brand: copied brand or null }. */
export function checkLinks(message) {
  message = removeInvisible(message);
  const found = {};
  let brand = null;
  const asks = ACTION.test(message.replace(URLS, " "));
  for (const [link] of message.matchAll(URLS)) {
    const { host, hasAt } = splitUrl(link);
    if (!host) {
      found.broken_link = 30;
      continue;
    }
    const copied = copiedBrand(host);
    if (copied) {
      brand = copied;
      found.copied_brand = 60;
    }
    if (hasAt) found.hidden_address = 40;
    if (isIp(host)) found.ip_address = 40;
    if (plainLetters(host) !== host && /[a-z]/.test(host)) found.fake_letters = 40;
    if (SHORTENERS.has(host.replace(/^www\./, ""))) found.short_link = 30;
    if (asks && !isKnown(host)) found.unknown_link = 30;
  }
  return { found, brand };
}
