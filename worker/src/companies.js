// Finds official websites of companies on the web, for the owner to approve. Public lists hold mistakes
// (old names, misspelled addresses, even copies), so nothing is used before that.
import { BRANDS } from "./data.js";
import { registered, splitUrl } from "./links.js";

const NOT_COMPANIES = /(^|\.)(facebook|twitter|x|youtube|instagram|linkedin|google|googleapis|gstatic|apple|whatsapp|tiktok|w3|gmpg|cloudflare|t|wa|bit|onelink)\.[a-z.]+$/;
const HEADERS = { "User-Agent": "Mozilla/5.0 (compatible; ScamCheckerBot/1.0)", Accept: "text/html, application/json" };

const site = (link) => {
  const { host } = splitUrl(link);
  return host && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(host) && !/^[\d.]+$/.test(host) ? registered(host) : null;
};

/** Returns [{ name, site }] from one list. */
export async function readList(list, get = fetch) {
  const query = `SELECT DISTINCT ?itemLabel ?site WHERE { ?item wdt:P31/wdt:P279* wd:${list.type}; wdt:P17 wd:${list.country}; wdt:P856 ?site. ` +
    `SERVICE wikibase:label { bd:serviceParam wikibase:language "en". } } LIMIT 200`;
  const url = list.kind === "wikidata" ? "https://query.wikidata.org/sparql?format=json&query=" + encodeURIComponent(query) : list.url;
  const reply = await get(url, { headers: HEADERS, signal: AbortSignal.timeout(20_000) });
  if (!reply.ok) throw new Error("status " + reply.status);
  const text = (await reply.text()).slice(0, 1_500_000);
  const own = list.url && registered(splitUrl(list.url).host);
  const rows = list.kind === "wikidata"
    ? JSON.parse(text).results.bindings.map((r) => ({ name: r.itemLabel.value, site: site(r.site.value) }))
    : [...text.matchAll(/<a\b[^>]*href="(https?:\/\/[^"]+)"/gi)].map(([, link]) => ({ name: "", site: site(link) }));
  const found = new Map();
  for (const row of rows) if (row.site && row.site !== own && !NOT_COMPANIES.test(row.site) && !found.has(row.site)) found.set(row.site, row);
  return [...found.values()].map((r) => ({ site: r.site, name: (r.name && !/^Q\d+$/.test(r.name) ? r.name : r.site.split(".")[0]).slice(0, 60) }));
}

export const isOurs = (address) => BRANDS.some((b) => b.domains.some((d) => registered(d) === address));

/** Reads "a.com, b.com.np" and returns the clean names, or null if one is not a website name. */
export function readSites(text) {
  const names = String(text ?? "").toLowerCase().split(/[\s,]+/).filter(Boolean).map((n) => n.replace(/^https?:\/\//, "").replace(/^www\./, "").replace(/\/.*$/, ""));
  return names.length && names.length <= 6 && names.every((n) => /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(n) && n.length < 100) ? names : null;
}

/** The same shape as data/brands.toml. Short names must match as a whole word. */
export function asBrand({ name, sites }) {
  const words = [...new Set(sites.map((s) => registered(s).split(".")[0].replaceAll("-", "")))].filter((w) => w.length >= 4);
  return { name, words, domains: sites, inside: words.length > 0 && words.every((w) => w.length >= 6) };
}
