// All messages and details below are made up.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { parse } from "smol-toml";
import { copiedBrand } from "../src/links.js";
import { clean } from "../src/privacy.js";
import { check } from "../src/score.js";

const messages = parse(readFileSync(new URL("../../data/try_messages.toml", import.meta.url), "utf8"));
const risk = async (message, options) => (await check(message, options)).risk;
const all = (name, items, run) => test(name, async (t) => {
  for (const item of items) await t.test(String(item).slice(0, 60), () => run(item));
});

test("sample messages: no false alarms, and few scams are missed", async () => {
  let missed = 0;
  for (const [group, items] of Object.entries(messages))
    for (const message of items) {
      const warned = ["HIGH RISK", "BE CAREFUL"].includes(await risk(message));
      if (group.startsWith("scam")) missed += !warned;
      else assert.ok(!warned, message);
    }
  assert.ok(missed <= 1, `${missed} missed`);
});

all("high risk", [
  "Your account closes today. Send OTP now",
  "Tell me the 6-digit code you just received",
  "If you do not send the OTP your account will close",
  "Never share your OTP with strangers. To verify, send the OTP to this number",
  "Enter your PIN to receive NPR 5000",
  "Can you share your screen and enter the code",
  "Claim your prize at esewa-gift.com/claim",
  "Go to https://es\u0435wa.com",
  "Go to https://xn--eswa-u4d.com",
  "Go to https://esewa.com.np.verify-login.com",
  "Go to https://esewa.com.np@bad-site.com and login to eSewa http://es3wa.com",
  "Visit WWW.KHALTl-OFFER.COM or khaltii.com",
], async (m) => assert.equal(await risk(m), "HIGH RISK"));

test("a described call gives the right reason", async () => {
  const result = await check("A man from the bank called me and asked for the code he sent to my phone.");
  assert.deepEqual(result.signs, ["asks_for_secret"]);
});

all("not flagged", [
  "My teacher asked me for the code review notes",
  "Your OTP is 4821. Do not share it with anyone",
  "Don\u2019t ever share or send your PIN",
  "We will send an OTP to your phone",
  "I will send you my pin code and address for delivery",
  "Please pay the school fee this week",
  "You can log in at https://esewa.com.np/#/home",
  "I paid with eSewa.Please check your account",
  "The meeting is at 5.30 and the file is report.pdf",
], async (m) => assert.equal(await risk(m), "NO WARNING SIGNS FOUND"));

all("unclear links need care", ["https://bit.ly/abc", "http://192.168.4.4/login", "http://[broken"],
  async (link) => assert.equal(await risk("Please see " + link), "BE CAREFUL"));

all("never called clear when we cannot read it", ["   ", "bholi bhetaula hai", "भोलि भेटौँला"],
  async (m) => assert.equal(await risk(m), "COULD NOT CHECK"));

test("official websites are not copies", () => {
  assert.equal(copiedBrand("login.esewa.com.np"), null);
  assert.equal(copiedBrand("notesewa.com.np"), "eSewa");
});

all("private details are removed", [
  ["Call +977 980-000-0000 now", "000-0000"], ["My card is 4111 1111 1111 1111", "1111"],
  ["OTP 4 8 2 9 1 3", "3"], ["482913 is your verification code", "482913"],
  ["My PIN is \u096a\u096e\u0968\u0967", "4821"], ["मेरो ओटीपी ४८२९१३ हो", "482913"],
  ["password: Hunter2!", "Hunter2"], ["Write to sita.test@example.com", "sita"],
  ["Hi, my name is Sita Example", "Sita"], ["See https://bad.com/login?email=sita@example.com", "sita"],
], ([message, secret]) => assert.ok(!clean(message).includes(secret), clean(message)));

test("useful details stay", () => {
  const text = clean("This is Nabil Bank. Pay NPR 15,000 today at https://esewa-gift.com/x");
  for (const part of ["Nabil Bank", "15,000", "esewa-gift.com"]) assert.ok(text.includes(part), text);
});

all("long messages are fast", ["send ", "a.", "1 ", "otp ", "never share ", "http://", "I am Aa ", "ओटीपी ", "pay ", "a-"], async (piece) => {
  const message = piece.repeat(5000).slice(0, 5000);
  const started = performance.now();
  await check(message);
  clean(message);
  assert.ok(performance.now() - started < 300, `${performance.now() - started} ms`);
});
