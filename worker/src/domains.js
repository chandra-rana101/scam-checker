// Looks up websites in the internet's own public records, live: does it exist, and how new is it?
// Only the website name (such as example.com) is sent, never the message, the full link or an email address.
import { hostsIn, registered, SHORTENERS, splitUrl, URLS } from "./links.js";

const DAY = 86_400_000;
const NEW_DAYS = 60;
const MAX_SITES = 3;
const WAIT = 3_000;
const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; ScamCheckerBot/1.0)" };

/** The form used in lookups: नेपाल.com becomes xn--... */
function ascii(host) {
  try {
    const name = new URL("http://" + host).hostname;
    return /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name) ? name : null;
  } catch {
    return null;
  }
}

let services = null; // which office keeps the records of each ending. The list itself is read live, once a day
async function recordsFor(ending, get, now) {
  if (!services || now - services.at > DAY) {
    const list = await (await get("https://data.iana.org/rdap/dns.json", { headers: HEADERS, signal: AbortSignal.timeout(WAIT) })).json();
    services = { at: now, map: new Map(list.services.flatMap(([endings, urls]) => endings.map((e) => [e, urls.find((u) => u.startsWith("https:"))]))) };
  }
  return services.map.get(ending);
}

export async function exists(site, get = fetch) {
  const url = `https://cloudflare-dns.com/dns-query?type=NS&name=${encodeURIComponent(site)}`;
  const { Status } = await (await get(url, { headers: { Accept: "application/dns-json" }, signal: AbortSignal.timeout(WAIT) })).json();
  return Status !== 3; // 3 means that nobody has registered it
}

/** Age in days, or null if there is no public record. Nepal and the UAE have none for .np and .ae. */
async function age(site, get, now) {
  const records = await recordsFor(site.split(".").at(-1), get, now);
  if (!records) return null;
  const reply = await get(`${records.replace(/\/?$/, "/")}domain/${site}`, { headers: HEADERS, signal: AbortSignal.timeout(WAIT) });
  if (!reply.ok) return null;
  const made = Date.parse((await reply.json()).events?.find((e) => e.eventAction === "registration")?.eventDate);
  return Number.isNaN(made) ? null : (now - made) / DAY;
}

/** Returns warning signs. A lookup that fails says nothing. */
export async function lookUpSites(message, companies = [], get = fetch, now = Date.now()) {
  const sites = [...new Set(hostsIn(message, companies).map((host) => ascii(registered(host))).filter(Boolean))].slice(0, MAX_SITES);
  const found = {};
  await Promise.all(sites.map(async (site) => {
    const [there, days] = await Promise.all([exists(site, get).catch(() => true), age(site, get, now).catch(() => null)]);
    if (!there) found.no_website = 30;
    else if (days !== null && days < NEW_DAYS) found.new_website = 40;
  }));
  return found;
}

/** Where short links lead. We ask only the shortening service, and never open the final page. */
export async function followShortLinks(message, get = fetch) {
  const short = (link) => SHORTENERS.has((splitUrl(link).host ?? "").replace(/^www\./, ""));
  const links = [...new Set([...message.matchAll(URLS)].map(([link]) => link.replace(/[.,;:!?)\]}]+$/, "")).filter(short))].slice(0, MAX_SITES);
  const ends = await Promise.all(links.map(async (link) => {
    let at = /^https?:/i.test(link) ? link : "https://" + link;
    try {
      for (let i = 0; i < 3 && short(at); i++) {
        const next = (await get(at, { method: "HEAD", redirect: "manual", headers: HEADERS, signal: AbortSignal.timeout(WAIT) })).headers.get("Location");
        if (!next) return null;
        at = new URL(next, at).href;
      }
      return short(at) || !/^https?:/.test(at) ? null : at.slice(0, 1000);
    } catch {
      return null;
    }
  }));
  return ends.filter(Boolean);
}
