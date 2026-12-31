// Checks links by reading them. It never opens a link.
import { BRANDS } from "./data.js";
import { plain, removeInvisible } from "./text.js";

export const SHORTENERS = new Set(["bit.ly", "tinyurl.com", "t.co", "goo.gl", "is.gd", "cutt.ly", "rb.gy", "ow.ly", "shorturl.at"]);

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

const SECOND_LEVEL = new Set("com co org net gov edu ac mil go or ne gob nic".split(" "));
/** The part someone registered: login.example.com.np becomes example.com.np. */
export function registered(host) {
  const parts = host.split(".");
  const size = parts.length > 2 && parts.at(-1).length === 2 && SECOND_LEVEL.has(parts.at(-2)) ? 3 : 2;
  return parts.slice(-size).join(".");
}

const isKnown = (host, brands = BRANDS) => brands.some((b) => b.domains.some((d) => host === d || host.endsWith("." + d)));

/** The ways a name could be read. Scammers write 0 for o, 3 for e, 1 for l or i, rn for m and vv for w. */
function readings(label) {
  const swap = { 0: "o", 3: "e", 5: "s" };
  const numbers = ["l", "i"].map((one) => label.replace(/[0135]/g, (d) => swap[d] ?? one));
  return [...new Set([label, ...numbers].flatMap((l) => [l, l.replaceAll("rn", "m").replaceAll("vv", "w")]))];
}

export function copiedBrand(host, brands = BRANDS) {
  if (isKnown(host, brands)) return null;
  const labels = plainLetters(host).split(".").slice(0, -1);
  const versions = labels.flatMap(readings);
  for (const brand of brands)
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

/** Compares with the official website names themselves. Returns { name, same } or null. */
function likeOfficial(host, brands) {
  if (isKnown(host, brands)) return null;
  const mine = registered(plainLetters(host)).split(".")[0];
  let near = null;
  for (const brand of brands)
    for (const domain of brand.domains) {
      const official = registered(domain).split(".")[0];
      if (official.length < 5) continue; // short names are too often like another word
      if (readings(mine).includes(official)) return { name: brand.name, same: true };
      if (oneLetterDifferent(mine, official)) near ??= { name: brand.name, same: false };
    }
  return near;
}

const FREE_MAIL = /^(gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|aol|proton|protonmail|gmx|yandex|mail|zoho)\.[a-z.]+$/;
const EMAILS = /(?<![\p{L}\p{N}_.+-])([\p{L}\p{N}_.+-]*)@((?:[\p{L}\p{M}\p{N}_-]+\.)+\p{L}{2,})(?![\p{L}\p{N}_-])/gu;
/** Email senders in a message. A link such as https://bank.com@bad.com is not one. */
const senders = (message) => [...message.replace(/https?:\/\/\S+/gi, " ").matchAll(EMAILS)].map(([, name, host]) => ({ name: name.toLowerCase(), host: host.toLowerCase() }));

/** Websites in links and email addresses that are worth looking up: not official, free mail or short links. */
export function hostsIn(message, companies = []) {
  const brands = [...BRANDS, ...companies];
  message = removeInvisible(message);
  const links = [...message.matchAll(URLS)].map(([link]) => splitUrl(link).host);
  return [...links, ...senders(message).map((s) => s.host)]
    .filter((host) => host && host.includes(".") && !isIp(host) && !isKnown(host, brands) && !FREE_MAIL.test(host) && !SHORTENERS.has(host.replace(/^www\./, "")));
}

/** The links in a message that are real websites of brands we know. */
export function officialHosts(message, companies = []) {
  const brands = [...BRANDS, ...companies];
  const links = [...removeInvisible(message).matchAll(URLS)].map(([link]) => splitUrl(link));
  return [...new Set(links.filter(({ host, hasAt }) => host && !hasAt && isKnown(host, brands)).map(({ host }) => host))].sort();
}

/** True if letters of different alphabets are mixed, or imitate English ones. Real Nepali or Arabic names are fine. */
const imitates = (host) => host.split(".").some((label) => {
  const read = plainLetters(label);
  if (read === label) return /[a-z]/.test(label) && /[^\p{Script=Latin}\p{Script=Common}\p{M}]/u.test(label);
  return /^[a-z0-9-]+$/.test(read) || (/[a-z]/.test(read) && /[^\x00-\x7f]/.test(read));
});

/** Writes links with a different text, such as <a href="B">A</a>, [A](B) or A \u2192 B, as plain text, and compares the two. */
function showHidden(message, brands) {
  let points = 0;
  const show = (text, link) => {
    const seen = text.match(URLS)?.[0], said = seen && splitUrl(seen).host, real = splitUrl(link).host;
    if (said && real && registered(said) !== registered(real)) points = Math.max(points, isKnown(said, brands) && !isKnown(real, brands) ? 60 : 40);
    return ` ${text} ${link} `;
  };
  const text = message
    .replace(/<a\b[^>]*?href=["']?(https?:[^"'\s>]+)[^>]*>([^<]*)<\/a>/gi, (_, link, words) => show(words, link))
    .replace(/\[([^\][]+)\]\((https?:[^)\s]+)\)/gi, (_, words, link) => show(words, link))
    .replace(/(\S+) \u2192 (https?:\S+)/gi, (_, words, link) => show(words, link));
  return { text, points };
}

const isIp = (host) =>
  host.includes(":") || (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) && host.split(".").every((n) => Number(n) < 256));

/** Returns { found: {name: points}, brand: copied brand or null }. `companies` are approved by the owner. */
export function checkLinks(message, companies = []) {
  const brands = [...BRANDS, ...companies];
  const found = {};
  let brand = null;
  const { text, points } = showHidden(removeInvisible(message), brands);
  if (points) found.hidden_link = points;
  const asks = ACTION.test(text.replace(URLS, " "));

  /** The checks for a website name, in a link or after the @ of an email address. */
  const checkName = (host) => {
    const like = likeOfficial(host, brands);
    const copied = copiedBrand(host, brands) ?? (like?.same ? like.name : null);
    if (copied) {
      brand = copied;
      found.copied_brand = 60;
    } else if (like) {
      brand ??= like.name;
      found.looks_like = 40;
    }
    if (imitates(host)) found.fake_letters = 40;
  };

  for (const [link] of text.matchAll(URLS)) {
    const { host, hasAt } = splitUrl(link);
    if (!host) {
      found.broken_link = 30;
      continue;
    }
    checkName(host);
    if (hasAt) found.hidden_address = 40;
    if (isIp(host)) found.ip_address = 40;
    if (SHORTENERS.has(host.replace(/^www\./, ""))) found.short_link = 30;
    if (asks && !isKnown(host, brands)) found.unknown_link = 30;
  }
  for (const { name, host } of senders(text)) {
    checkName(host);
    // A company does not write from a free address such as esewa.support@gmail.com
    const copied = FREE_MAIL.test(host) && brands.find((b) => [...b.words, ...b.domains.map((d) => registered(d).split(".")[0])].some((w) => w.length >= 5 && name.split(/[._+-]/).includes(w)));
    if (copied) {
      brand = copied.name;
      found.copied_brand = 60;
    }
  }
  return { found, brand };
}
