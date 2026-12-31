// Pretend lookups only. All addresses that copy a company are made up.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { readSites } from "../src/companies.js";
import { followShortLinks, lookUpSites } from "../src/domains.js";
import { checkLinks, hostsIn, registered } from "../src/links.js";
import { Notebook } from "../src/notebook.js";
import { check } from "../src/score.js";

const NOW = Date.parse("2026-12-31T00:00:00Z");
const signs = (message, companies) => Object.keys(checkLinks(message, companies).found).sort();

test("copied names are found in links and email addresses", () => {
  for (const bad of ["mail from help@esewa-support.com", "help@esevva.com.np wrote", "esewa.support@gmail.com", "go to rnicrosoft.com", "from info@еsewa.com.np"])
    assert.ok(signs(bad).includes("copied_brand"), bad);
  for (const near of ["support@pple.com", "email from @pple.com", "see pple.com"]) assert.deepEqual(signs(near), ["looks_like"], near);
  for (const fine of ["info@esewa.com.np", "no-reply@email.apple.com", "sita@gmail.com", "ram.apple@school.edu.np", "see wikipedia.org", "नेपाल.com", "مثال.com", "me@नेपाल.com"])
    assert.deepEqual(signs(fine), [], fine);
});

test("a link that hides another address is found", () => {
  assert.equal(checkLinks('<a href="https://bad.top/x">www.esewa.com.np</a>').found.hidden_link, 60);
  assert.equal(checkLinks("[www.shop.com](https://bad.top/x)").found.hidden_link, 40);
  assert.equal(checkLinks("esewa.com.np → https://bad.top/x").found.hidden_link, 60);
  for (const fine of ["Click here → https://esewa.com.np/a", "[esewa.com.np](https://www.esewa.com.np/login)", "A → B"]) assert.ok(!("hidden_link" in checkLinks(fine).found), fine);
});

test("only unknown websites are looked up", () => {
  assert.deepEqual(hostsIn("esewa.com.np sita@gmail.com bit.ly/x 1.2.3.4 a.new-shop.xyz me@old.org"), ["a.new-shop.xyz", "old.org"]);
  assert.deepEqual(["a.b.com.np", "x.gov.ae", "a.b.com", "b.top"].map(registered), ["b.com.np", "x.gov.ae", "b.com", "b.top"]);
});

const web = (made, asked = []) => async (url) => {
  asked.push(String(url));
  if (url.includes("iana")) return Response.json({ services: [[["com", "xyz"], ["https://records.test/"]]] });
  if (url.includes("dns-query")) return Response.json({ Status: url.includes("missing") ? 3 : 0 });
  if (url.includes("broken")) throw new Error("down");
  return Response.json({ events: [{ eventAction: "registration", eventDate: made }] });
};

test("new and missing websites are noticed, and only the name is sent", async () => {
  const asked = [], get = web("2026-12-26T00:00:00Z", asked);
  assert.deepEqual(await lookUpSites("https://login.fresh.xyz/me?name=sita", [], get, NOW), { new_website: 40 });
  assert.ok(asked.length === 3 && !asked.some((u) => /login|sita|me\?/.test(u)));
  assert.deepEqual(await lookUpSites("see missing.com", [], get, NOW), { no_website: 30 });
  assert.deepEqual(await lookUpSites("see old.com, shop.com.np, broken.com, mail a@old.com", [], web("1999-01-01"), NOW), {});
});

test("short links are followed without opening the final page", async () => {
  const asked = [];
  const get = async (url) => (asked.push(url), new Response(null, { status: 301, headers: { Location: url.includes("bit.ly") ? "https://tinyurl.com/b" : "https://esewa-gift.xyz/win" } }));
  assert.deepEqual(await followShortLinks("open bit.ly/a.", get), ["https://esewa-gift.xyz/win"]);
  assert.deepEqual(asked, ["https://bit.ly/a", "https://tinyurl.com/b"]);
  assert.equal((await check("open bit.ly/a", { follow: (m) => followShortLinks(m, get) })).risk, "HIGH RISK");
  assert.deepEqual(await followShortLinks("bit.ly/a", async () => { throw new Error("down"); }), []);
});

function sqlite() {
  const db = new DatabaseSync(":memory:");
  return { exec(query, ...values) {
    const rows = db.prepare(query).all(...values);
    return { toArray: () => rows };
  } };
}

test("companies from public lists are used only after approval, and refused ones stay away", async () => {
  const page = '<a href="http://www.sunbankone.ae/">x</a><a href="https://facebook.com/a">f</a><a href="https://www.typobank.ae">y</a><a href="https://adcb.com">known</a><a href="https://gonebank.ae">g</a>';
  const book = new Notebook(sqlite(), {}, { lists: [{ name: "List", kind: "links", url: "https://list.test/m" }], get: async (url) => (url.includes("dns-query") ? Response.json({ Status: url.includes("gonebank") ? 3 : 0 }) : new Response(page)), now: () => NOW });
  await book.readCompanies(false);
  const { companies } = book.list();
  assert.deepEqual(companies.map((c) => c.sites), ["sunbankone.ae", "typobank.ae"]);
  assert.deepEqual(book.companies(), []);
  book.setCompany(companies[0].id, "Sun Bank One", ["sunbankone.ae"]);
  book.refuseCompany(companies[1].id);
  await book.readCompanies(true);
  assert.equal(book.list().companies.length, 1);
  assert.deepEqual(signs("go to sunbankone-login.com", book.companies()), ["copied_brand"]);
  assert.deepEqual(signs("go to www.sunbankone.ae", book.companies()), []);
});

test("the owner can only save real website names", () => {
  assert.deepEqual(readSites("https://www.A.com/x, b.com.np"), ["a.com", "b.com.np"]);
  for (const bad of ["", "com", "a b", "javascript:alert(1)", "<b>.com"]) assert.equal(readSites(bad), null, bad);
});
