// Uses pretend news and a pretend AI.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { handle } from "../src/api.js";
import { readFeed } from "../src/feeds.js";
import { Notebook } from "../src/notebook.js";

const KEY = "a-long-review-key-for-tests";
const NOW = Date.parse("2026-12-31T00:00:00Z");
const item = (title, text, link = "https://news.test/" + title.length, date = "Wed, 30 Dec 2026 10:00:00 GMT") =>
  `<item><title><![CDATA[${title}]]></title><description>${text}</description><link>${link}</link><pubDate>${date}</pubDate></item>`;

function sqlite() {
  const db = new DatabaseSync(":memory:");
  return { exec(query, ...values) {
    const rows = db.prepare(query).all(...values);
    return { toArray: () => rows };
  } };
}
// Meaning: one direction for each topic
const vector = (text) => [/parcel/i.test(text) ? 1 : 0, /bonus|बोनस/i.test(text) ? 1 : 0, /lunch/i.test(text) ? 1 : 0, 0.01];

function setup(feed, notes) {
  const calls = [];
  const env = { AI_MODEL: "text", MEANING_MODEL: "meaning", REVIEW_KEY: KEY, AI_DAILY_LIMIT: 100, AI_VISITOR_LIMIT: 100, AI: { async run(model, input) {
    calls.push({ model, input });
    if (model === "meaning") return { data: input.text.map(vector) };
    if (env.broken) throw new Error("broken");
    const about = input.messages[0].content;
    const answer = about.startsWith("Compare") ? env.same ?? {} : about.includes("official_websites") ? { understood: true, language: "en", tricks: [] } : { notes };
    return { response: JSON.stringify(answer) };
  } } };
  const book = new Notebook(sqlite(), env, { sources: [{ name: "News", place: "Nepal", url: "https://news.test" }], now: () => NOW,
    get: async () => (feed === null ? new Response("", { status: 403 }) : new Response(feed)) });
  env.NOTEBOOK = { idFromName: (n) => n, get: () => book };
  const send = async (path, body) => {
    const reply = await handle(new Request("https://scam.test" + path, { method: "POST", body: JSON.stringify(body), headers: { Origin: "https://scam.test" } }), env, { take: async () => "ok" });
    return { status: reply.status, ...(await reply.json()) };
  };
  return { env, book, calls, send, owner: (action, more) => send("/api/review", { key: KEY, action, ...more }) };
}
const BONUS = { id: 1, note: "Callers pretend to be eSewa, promise a festival bonus and ask for the PIN." };

test("feeds give only recent items about scams, as plain text", () => {
  const found = readFeed("<rss>" + item("Fake &amp; false bonus", "&lt;b&gt;Scam&lt;/b&gt; call") + item("Football", "Nepal won") + item("Old scam", "x", "https://a.test", "Wed, 01 Jan 2025 10:00:00 GMT") +
    item("Scam link", "x", "javascript:alert(1)") + "</rss>", NOW);
  assert.deepEqual(found, [{ title: "Fake & false bonus", summary: "Scam call", link: "https://news.test/20".replace("20", String("Fake &amp; false bonus".length)) }]);
  assert.deepEqual(readFeed(`<entry><title>Phishing</title><link href="https://b.test/1"/></entry>`, NOW)[0].link, "https://b.test/1");
});

test("a note is only used after the owner approves it", async () => {
  const app = setup(item("New scam", "bonus"), [BONUS]);
  assert.equal((await app.book.readNews()).added, 1);
  app.env.same = { number: 1, same_sender: true, same_story: true, same_request: true };
  const signs = async (message = "Your festival bonus is ready dear friend") => (await app.send("/api/check", { message })).signs;
  assert.deepEqual(await signs(), []);
  const [note] = (await app.owner("list")).waiting;
  assert.equal(note.source, "News, Nepal");
  assert.equal((await app.owner("approve", { id: note.id, text: note.note })).approved.length, 1);
  assert.deepEqual(await signs(), ["known_trick"]);
  assert.deepEqual(await signs("Lunch at one tomorrow?"), []); // no note fits
  assert.ok(!app.calls.some((c) => c.input.messages?.[0].content.includes("official_websites") && c.input.messages[1].content.includes("known_tricks")));
  for (const wrong of [{ same_story: false }, { same_request: "true" }, { number: 2 }, { number: "x" }]) {
    app.env.same = { number: 1, same_sender: true, same_story: true, same_request: true, ...wrong };
    assert.deepEqual(await signs(), [], JSON.stringify(wrong));
  }
  assert.equal((await app.owner("remove", { id: note.id })).approved.length, 0);
});

test("the same news and the same trick are not added twice", async () => {
  const app = setup(item("New scam", "bonus"), [BONUS]);
  await app.book.readNews();
  assert.deepEqual([(await app.book.readNews()).looked, (await app.owner("add", { text: "bonus trick" })).error], [0, "nothing_new"]);
});

test("news is tried again if the AI fails", async () => {
  const app = setup(item("New scam", "bonus"), [BONUS]);
  app.env.broken = true;
  await assert.rejects(app.book.readNews());
  app.env.broken = false;
  assert.equal((await app.book.readNews()).added, 1);
});

test("a feed that fails does not stop the reading, and links are never kept in notes", async () => {
  assert.deepEqual((await setup(null, []).book.readNews()).failed, ["News"]);
  assert.equal((await setup(item("New scam", "x"), [{ id: 1, note: "Go to safe-bank.com now" }, { id: 9, note: "Wrong item" }]).book.readNews()).added, 0);
});

test("only the owner can open the notebook", async () => {
  const app = setup("", []);
  for (const key of ["", "wrong", undefined, 5, KEY + "x"]) assert.equal((await app.send("/api/review", { key, action: "list" })).status, 401);
  app.env.REVIEW_KEY = undefined;
  assert.equal((await app.send("/api/review", { key: undefined, action: "list" })).status, 401);
  app.env.REVIEW_KEY = "short";
  assert.equal((await app.send("/api/review", { key: "short", action: "list" })).status, 401);
});

test("a broken notebook never stops a check", async () => {
  const app = setup("", []);
  app.env.NOTEBOOK.get = () => { throw new Error("down"); };
  assert.equal((await app.send("/api/check", { message: "Lunch at one tomorrow?" })).ai, "used");
});
