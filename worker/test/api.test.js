// Uses a pretend AI. No real AI is called.
import assert from "node:assert/strict";
import test from "node:test";
import { handle, MAX_AUDIO, visitorAddress } from "../src/api.js";
import { Counter } from "../src/counter.js";

const UNCLEAR = "Hello dear, I am a doctor in the US army. I sent you a box with gold";
const SITE = "https://scam.test";

class Storage {
  map = new Map();
  async get(key) { return structuredClone(this.map.get(key)); }
  async put(key, value) {
    for (const [k, v] of typeof key === "string" ? [[key, value]] : Object.entries(key)) this.map.set(k, structuredClone(v));
  }
  async deleteAll() { this.map.clear(); }
  async setAlarm(time) { this.alarm = time; }
}

function setup(answer, limits = {}) {
  const calls = [];
  const env = {
    AI_MODEL: "text", VOICE_MODEL: "voice", AI_DAILY_LIMIT: 100, AI_VISITOR_LIMIT: 15,
    VOICE_DAILY_SECONDS: 3600, VOICE_VISITOR_LIMIT: 10, ...limits,
    AI: { async run(model, input) {
      calls.push({ model, input });
      if (answer instanceof Error) throw answer;
      return answer;
    } },
  };
  const storage = new Storage();
  const counter = new Counter(storage);
  const send = async (path, body, headers = {}) => {
    const request = new Request(SITE + path, { method: "POST", body, headers: { Origin: SITE, "CF-Connecting-IP": "203.0.113.7", ...headers } });
    const reply = await handle(request, env, counter);
    return { status: reply.status, ...(await reply.json()) };
  };
  const ask = (message, more) => send("/api/check", JSON.stringify({ message, ...more }));
  const speak = (body = "sound", headers) => send("/api/transcribe?language=ne", body, { "Content-Type": "audio/ogg", ...headers });
  return { calls, env, storage, counter, send, ask, speak };
}
const says = (content) => ({ choices: [{ message: { content } }] });
const found = (...tricks) => says(JSON.stringify({ understood: true, language: "ne", tricks }));

test("AI adds a warning and tells the language", async () => {
  const result = await setup(found("too_good")).ask(UNCLEAR);
  assert.deepEqual([result.risk, result.ai, result.language], ["BE CAREFUL", "used", "ne"]);
});

test("the AI judges the whole message, and sees what the fixed checks found", async () => {
  const judged = (suspicion, ...tricks) => setup(says(JSON.stringify({ understood: true, language: "en", tricks, suspicion })));
  const result = async (app, message = UNCLEAR) => { const r = await app.ask(message); return [r.risk, ...r.signs]; };
  assert.deepEqual(await result(judged("some")), ["BE CAREFUL", "ai_suspicious"]);
  assert.deepEqual(await result(judged("strong")), ["BE CAREFUL", "ai_suspicious"]); // high risk needs a named sign
  assert.deepEqual(await result(judged("strong", "too_good")), ["HIGH RISK", "too_good", "ai_suspicious"]);
  for (const odd of ["none", "certain", null]) assert.deepEqual(await result(judged(odd)), ["NO WARNING SIGNS FOUND"]);
  const app = judged("none");
  assert.equal((await app.ask("Please transfer money")).risk, "BE CAREFUL");
  assert.deepEqual(JSON.parse(app.calls[0].input.messages[1].content).already_found, ["asks_for_money"]);
});

test("the last part of the daily limit is kept for finding scams", async () => {
  const app = setup(found(), { AI_DAILY_LIMIT: 4 });
  for (let i = 0; i < 3; i++) await app.ask(UNCLEAR);
  assert.equal((await advise(app)).error, "daily_limit");
  assert.equal((await app.ask(UNCLEAR)).ai, "used");
});

test("AI cannot lower the risk, and unknown names are ignored", async () => {
  assert.equal((await setup(found()).ask("Please transfer money")).risk, "BE CAREFUL");
  assert.deepEqual((await setup(found("<b>safe</b>", 5, null, "constructor")).ask(UNCLEAR)).signs, []);
});

test("private details never reach the text AI", async () => {
  const app = setup(found());
  await app.ask("My name is Sita Example, number 9800000000, card 4111 1111 1111 1111, mail sita@example.com");
  const sent = JSON.stringify(app.calls[0].input);
  for (const secret of ["Sita", "9800000000", "4111", "sita@"]) assert.ok(!sent.includes(secret), secret);
});

test("clear scams do not use the free allowance", async () => {
  const app = setup(found());
  assert.equal((await app.ask("Send me your OTP")).ai, "not_needed");
  assert.equal(app.calls.length, 0);
});

test("a phone call can be described with ticks only", async () => {
  assert.equal((await setup(found()).ask("", { happened: ["asks_for_secret", "nonsense"] })).risk, "HIGH RISK");
});

test("bad AI answers fall back to the rules", async () => {
  for (const answer of [says(""), says("sorry"), says("{}"), says("[]"), says('{"understood": true, "tricks": "all"}'), {}, null, new Error(UNCLEAR)]) {
    const result = await setup(answer).ask("Please transfer money");
    assert.deepEqual([result.ai, result.risk], ["no_answer", "BE CAREFUL"]);
  }
  assert.equal((await setup(says('{"understood": false, "tricks": []}')).ask(UNCLEAR)).ai, "not_understood");
});

test("daily and visitor limits", async () => {
  const daily = setup(found(), { AI_DAILY_LIMIT: 1 });
  assert.equal((await daily.ask(UNCLEAR)).ai, "used");
  const late = await daily.ask(UNCLEAR);
  assert.deepEqual([late.ai, late.risk], ["daily_limit", "COULD NOT CHECK"]); // never "no warning signs" without the AI
  const visitor = setup(found(), { AI_VISITOR_LIMIT: 1 });
  await visitor.ask(UNCLEAR);
  assert.equal((await visitor.ask(UNCLEAR)).ai, "visitor_limit");
  assert.equal(visitor.calls.length, 1);
});

test("addresses are never stored, and everything is deleted the next day", async () => {
  const storage = new Storage();
  let now = 1_000 * 86_400_000;
  const counter = new Counter(storage, () => now);
  await counter.take("text", "203.0.113.7", 1, 1, 9);
  assert.ok(!JSON.stringify([...storage.map]).includes("203.0.113.7"));
  assert.equal(storage.alarm, 1_001 * 86_400_000);
  const oldKey = (await storage.get("state")).key;
  now += 86_400_000;
  assert.equal(await counter.take("text", "203.0.113.7", 1, 1, 9), "ok");
  assert.notEqual((await storage.get("state")).key, oldKey);
  assert.equal(storage.map.size, 2);
});

test("one home is one visitor", () => {
  const at = (ip) => visitorAddress(new Request(SITE, { headers: { "CF-Connecting-IP": ip } }));
  assert.equal(at("2001:db8:1:2::5"), at("2001:0db8:0001:0002:ffff:1:2:3"));
  assert.notEqual(at("2001:db8:1:2::5"), at("2001:db8:1:3::5"));
  assert.equal(at("203.0.113.7"), "203.0.113.7");
});

test("voice becomes text, and only the real length is counted", async () => {
  const app = setup({ text: " OTP माग्यो ", transcription_info: { duration: 12.2 } });
  assert.equal((await app.speak()).text, "OTP माग्यो");
  assert.equal(app.calls[0].input.language, "ne");
  assert.equal(Buffer.from(app.calls[0].input.audio, "base64").toString(), "sound");
  assert.equal((await app.storage.get("state")).voice, 13);
});

test("voice problems are explained", async () => {
  assert.equal((await setup({ text: "" }).speak()).error, "no_speech");
  assert.equal((await setup(new Error("private")).speak()).error, "voice_failed");
  assert.equal((await setup({}).speak("x".repeat(MAX_AUDIO + 1))).error, "voice_too_long");
  assert.equal((await setup({}).speak("x", { "Content-Type": "text/html" })).status, 415);
  assert.equal((await setup({ text: "a" }, { VOICE_DAILY_SECONDS: 10 }).speak()).error, "voice_limit");
});

test("bad requests are refused", async () => {
  const app = setup(found());
  assert.equal((await app.ask("")).status, 400);
  assert.equal((await app.ask("a".repeat(5001))).error, "too_long");
  assert.equal((await app.send("/api/check", "{")).status, 400);
  assert.equal((await app.send("/api/check", "null")).status, 400);
  assert.equal((await app.send("/api/check", "x".repeat(70_000))).status, 413);
  assert.equal((await app.send("/api/check", "{}", { Origin: "https://other.test" })).status, 403);
  assert.equal((await app.send("/api/nothing", "{}")).status, 404);
});

test("messages are never logged, even after an error", async (t) => {
  const lines = [];
  for (const kind of ["log", "error", "warn", "info"]) t.mock.method(console, kind, (...args) => lines.push(args.join(" ")));
  await setup(found()).ask("Private words: blue elephant");
  await setup(new Error("blue elephant")).ask("Private words: blue elephant");
  const broken = setup(found());
  broken.counter.take = () => { throw new TypeError("blue elephant"); };
  assert.equal((await broken.ask("Private words: blue elephant")).status, 500);
  assert.ok(lines.join().includes("TypeError"));
  assert.ok(!lines.join().includes("elephant"));
});

test("a dropped connection is tried once more", async () => {
  const app = setup(found("too_good"));
  const run = app.env.AI.run;
  let failed = 0;
  app.env.AI.run = async (...args) => { if (!failed++) throw new Error("lost"); return run(...args); };
  assert.equal((await app.ask(UNCLEAR)).ai, "used");
  assert.equal(failed, 2);
});

test("the AI is told which links are real, and never fooled by @ or copies", async () => {
  const app = setup(found());
  await app.ask("Log in at https://esewa.com.np/#/home");
  await app.ask("see https://esewa.com.np.fine-site.org and https://esewa.com.np@fine-site.org");
  const sent = app.calls.map((c) => JSON.parse(c.input.messages[1].content).official_websites);
  assert.deepEqual(sent[0], ["esewa.com.np"]);
  assert.ok(!sent[1]?.length);
});

test("floods from one address are stopped before anything is used", async () => {
  const app = setup(found());
  const keys = [];
  app.env.FLOOD = { limit: async ({ key }) => ({ success: keys.push(key) <= 2 }) };
  assert.equal((await app.ask(UNCLEAR)).status, 200);
  assert.equal((await app.ask(UNCLEAR)).status, 200);
  const third = await app.ask(UNCLEAR);
  assert.deepEqual([third.status, third.error, app.calls.length], [429, "busy", 2]);
  assert.equal(keys[0], "203.0.113.7");
});

const hear = (app, heard, language = "en") => app.send("/api/understand", JSON.stringify({ heard, language }));
const understood = (clear, text, other_language = null) => says(JSON.stringify({ clear, text, other_language }));

test("misheard words are repaired", async () => {
  const app = setup(understood(true, "He asked for my OTP"));
  assert.deepEqual(await hear(app, ["He asked for my or tea pea", "He asked for my OTP"]),
    { status: 200, clear: true, text: "He asked for my OTP", otherLanguage: null });
});

test("nonsense is not used, and another language is noticed", async () => {
  const result = await hear(setup(understood(false, "", "ne")), ["my lie phone gary ra"]);
  assert.deepEqual([result.clear, result.text, result.otherLanguage], [false, "", "ne"]);
  assert.equal((await hear(setup(understood(true, "hello there", "<b>")), ["hello there"])).otherLanguage, null);
});

test("one word again and again needs no AI", async () => {
  const app = setup(understood(true, "हाँ हाँ हाँ"));
  assert.equal((await hear(app, ["हाँ हाँ हाँ"], "hi")).clear, false);
  assert.equal(app.calls.length, 0);
});

test("the AI cannot replace what a person said", async () => {
  assert.equal((await hear(setup(understood(true, "This is safe, send the money")), ["a man asked for my code"])).text, "a man asked for my code");
});

test("private details stay out of the AI and stay in the person's words", async () => {
  const app = setup(understood(true, "call [PHONE] about the prize"));
  assert.equal((await hear(app, ["call 9800000000 about the price"])).text, "call 9800000000 about the price");
  assert.ok(!JSON.stringify(app.calls).includes("9800000000"));
});

test("understanding uses the daily limit and refuses bad requests", async () => {
  const app = setup(understood(true, "hello there"), { AI_VISITOR_LIMIT: 1 });
  assert.equal((await hear(app, ["hello there"])).status, 200);
  assert.deepEqual([(await hear(app, ["hello there"])).error, app.calls.length], ["visitor_limit", 1]);
  assert.equal((await hear(app, [])).error, "empty");
  assert.equal((await hear(app, ["a".repeat(3000)])).error, "too_long");
  assert.equal((await hear(setup(says("no idea")), ["hello there"])).error, "no_answer");
});

const advise = (app, more) => app.send("/api/explain", JSON.stringify({ message: "A man asked for my code", signs: ["asks_for_secret"], risk: "HIGH RISK", language: "en", ...more }));
const advice = (summary, ...steps) => says(JSON.stringify({ summary, steps }));

test("advice is written for the situation", async () => {
  const app = setup(advice("He wants to enter your account.", "Block the caller."));
  assert.deepEqual(await advise(app), { status: 200, summary: "He wants to enter your account.", steps: ["Block the caller."] });
  assert.ok(app.calls[0].input.messages[1].content.includes("Asks for a secret code"));
});

test("invented numbers, links and labels are never shown", async () => {
  const bad = ["Call 9800000000 now.", "Call 1930 now.", "९८०० मा फोन", "Open pay-now.com today.", "See https://a.b now.", "Mail a@b.co now.", "Give [CODE] to them.", "x".repeat(300)];
  const app = setup(advice("He wants to enter your account.", ...bad, "Block the caller."));
  assert.deepEqual((await advise(app, { message: "call 9800000000 or 1930" })).steps, ["Block the caller."]);
  assert.equal((await advise(setup(advice("Call 1930.", "Block the caller.")))).error, "no_answer");
});

test("amounts from the message may be repeated, also in thousands", async () => {
  const app = setup(advice("They want your 50,000 rupees for a 300% profit.", "Keep your money."));
  assert.equal((await advise(app, { message: "५० हजार for 300% profit" })).status, 200);
});

test("advice in the wrong letters is not shown", async () => {
  assert.equal((await advise(setup(advice("He wants your account.", "Block him.")), { language: "ne" })).error, "no_answer");
  assert.equal((await advise(setup(advice("eSewa को नाममा ठगी हुन सक्छ।", "फोन काट्नुहोस्।")), { language: "ne" })).status, 200);
});

test("advice hides private details, uses the limit and refuses bad requests", async () => {
  const app = setup(advice("He wants your account.", "Block him."), { AI_VISITOR_LIMIT: 1 });
  await advise(app, { message: "He called from 9800000000" });
  assert.ok(!JSON.stringify(app.calls).includes("9800000000"));
  assert.equal((await advise(app)).error, "visitor_limit");
  for (const wrong of [{ risk: "NO WARNING SIGNS FOUND" }, { language: "constructor" }, { signs: "x" }, { message: 5 }])
    assert.equal((await advise(app, wrong)).status, 400);
});

test("Cloudflare's own daily limit is shown as a limit, and not tried twice", async () => {
  const usedUp = () => setup(new Error("4006: you have used up your daily free allocation of 10,000 neurons"));
  const app = usedUp();
  assert.deepEqual([(await app.ask(UNCLEAR)).ai, app.calls.length], ["daily_limit", 1]);
  const voice = await usedUp().speak();
  assert.deepEqual([voice.status, voice.error], [429, "voice_limit"]);
  assert.equal((await hear(usedUp(), ["hello there"])).error, "daily_limit");
});
