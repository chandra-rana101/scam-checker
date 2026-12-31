// Reads public news feeds and keeps only items about scams.
const ABOUT_SCAMS = /scam|fraud|phish|smish|imperson|swindl|\bfake\b|cyber ?crime|ठगी|साइबर|फिसिङ|احتيال|estafa/i;
const MAX_BYTES = 700_000;
const MAX_AGE = 21 * 86_400_000;

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
const decode = (text) =>
  text.replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (all, dec, hex, name) => {
    const point = dec ? Number(dec) : hex ? parseInt(hex, 16) : 0;
    return point > 0 && point < 0x110000 ? String.fromCodePoint(point) : (ENTITIES[name] ?? all);
  });

/** Turns the inside of a feed tag into plain text. */
function words(inside, max) {
  const html = decode(inside.replace(/<!\[CDATA\[|\]\]>/g, ""));
  return decode(html.slice(0, max * 8).replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim().slice(0, max);
}

/** Returns [{ title, summary, link }] for recent items about scams. */
export function readFeed(xml, now = Date.now()) {
  const items = [];
  for (const [item] of xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/g)) {
    const inside = (tag) => item.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`))?.[1] ?? "";
    const title = words(inside("title"), 200);
    const summary = words(inside("description") || inside("summary") || inside("content:encoded"), 500);
    const link = words(inside("link"), 500) || item.match(/<link\b[^>]*href="([^"]+)"/)?.[1] || "";
    const date = Date.parse(words(inside("pubDate") || inside("updated") || inside("published"), 60));
    if (now - date > MAX_AGE) continue; // an unknown date is kept
    if (title && /^https:\/\//.test(link) && ABOUT_SCAMS.test(title + " " + summary)) items.push({ title, summary, link });
  }
  return items;
}

export async function fetchFeed(url, get = fetch) {
  const reply = await get(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; ScamCheckerBot/1.0)" }, signal: AbortSignal.timeout(12_000) });
  if (!reply.ok) throw new Error("status " + reply.status);
  const decoder = new TextDecoder();
  let xml = "", size = 0;
  for await (const part of reply.body) {
    size += part.length;
    xml += decoder.decode(part, { stream: true });
    if (size > MAX_BYTES) break; // the newest items come first
  }
  return readFeed(xml);
}
