// The app's own small model, and learning from the owner. No AI is called.
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { AIError } from "../src/ai.js";
import { addLessons, learn, looksLikeScam, pack, unpack } from "../src/learned.js";
import { NORMAL } from "../src/model.js";
import { Notebook } from "../src/notebook.js";
import { BASE, check } from "../src/score.js";

const TRICK = "We are painting house numbers on every gate this week, the man at the door collects 900 for the paint";
const ALIKE = "A man at the door said he is painting house numbers on every gate and he collects 900 for paint";
const down = { askAI: async () => { throw new AIError("daily_limit"); } };

function open(answer) {
  const db = new DatabaseSync(":memory:");
  const env = { AI_MODEL: "text", MEANING_MODEL: "meaning", AI: { async run(model, input) {
    if (model === "meaning") return { data: input.text.map(() => [1, 0]) };
    if (!env.answer) throw new Error("4006");
    return { response: JSON.stringify(env.answer) };
  } }, answer };
  return { env, book: new Notebook({ exec: (q, ...v) => { const rows = db.prepare(q).all(...v); return { toArray: () => rows }; } }, env) };
}
const weights = (book) => (book.model() ? unpack(JSON.parse(book.model())) : BASE);

test("the model only speaks when the AI does not", async () => {
  const sure = learn([[TRICK, true], ["Lunch at one tomorrow?", false]]);
  const result = async (more) => { const r = await check(TRICK, { weights: sure, ...more }); return [r.risk, ...r.signs]; };
  assert.deepEqual(await result(down), ["BE CAREFUL", "learned"]);
  assert.deepEqual(await result({ askAI: async () => ({ tricks: [], suspicion: "none", language: "en" }) }), ["NO WARNING SIGNS FOUND"]);
});

test("packing keeps the answers, and ordinary messages are rarely flagged", () => {
  const small = unpack(JSON.parse(JSON.stringify(pack(BASE))));
  for (const m of NORMAL.slice(0, 50)) assert.equal(looksLikeScam(m, small), looksLikeScam(m, BASE));
  assert.ok(NORMAL.filter((m) => looksLikeScam(m, BASE)).length <= NORMAL.length / 50);
});

test("the owner teaches a scam, and similar words are then caught without AI", async () => {
  const { book } = open();
  assert.notEqual((await check(ALIKE, { weights: weights(book), ...down })).risk, "BE CAREFUL");
  assert.ok(book.teachOne(TRICK, true));
  assert.equal((await check(ALIKE, { weights: weights(book), ...down })).risk, "BE CAREFUL");
  assert.equal(book.list().lessons.lessons, 1);
});

test("a lesson that flags ordinary messages is refused", () => {
  const bad = NORMAL.slice(0, 60).map((m) => [m, true]);
  assert.deepEqual(addLessons(BASE, [bad], NORMAL).refused, [0]);
});

test("an approved note teaches the model, waits if the AI is off, and can be taken back", async () => {
  const { env, book } = open();
  env.answer = { notes: [{ id: 1, note: "Men at the door collect money for painting house numbers." }] };
  await book.draft([{ title: "paint", summary: "scam", source: "News", link: "" }]);
  const [{ id }] = book.list().waiting;
  env.answer = null;
  const run = env.AI.run;
  env.AI.run = async () => { throw new Error("4006: daily free allocation"); }; // no AI at all
  await book.approve(id, "Men at the door collect money for painting house numbers."); // works although no examples could be written
  assert.deepEqual([book.model(), book.list().approved.length, book.list().approved[0].learned], [null, 1, 0]);
  await book.teachMissing();
  env.AI.run = run;
  env.answer = { scam: [TRICK, TRICK + " today", "Every gate needs a painted house number, give the man 900 for paint at the door"], normal: ["We painted our gate green this weekend and it looks good", "The house number on our gate fell off, I will fix it on Saturday", "Please buy paint for the door on your way home"] };
  await book.teachMissing();
  assert.equal(book.list().approved[0].learned, 1);
  assert.deepEqual(book.match([1, 0]).length, 1); // and its meaning is known now
  const taught = weights(book);
  assert.ok(looksLikeScam(ALIKE, taught));
  assert.ok(!looksLikeScam("My brother painted the gate and the front door this morning", taught));
  book.remove(id);
  assert.equal(book.model(), null);
});

test("private details are removed before an example is kept", () => {
  const { book } = open();
  book.teachOne("He called from 9800000000 and wanted my card 4111 1111 1111 1111 for a lamp", true);
  assert.ok(!JSON.stringify(book.rows("SELECT * FROM examples")).match(/9800000000|4111/));
});
