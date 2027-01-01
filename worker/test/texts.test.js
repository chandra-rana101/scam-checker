import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { POINTS, QUESTIONS } from "../src/rules.js";

const { languages, countries, questions } = JSON.parse(readFileSync(new URL("../public/texts.json", import.meta.url), "utf8"));
const LINK_SIGNS = ["copied_brand", "broken_link", "hidden_address", "ip_address", "fake_letters", "short_link", "unknown_link", "reported_link", "known_trick", "ai_suspicious", "learned", "looks_like", "hidden_link", "new_website", "no_website"];

test("every language is complete", () => {
  const english = languages.en;
  for (const [code, texts] of Object.entries(languages)) {
    for (const part of ["ui", "risk", "advice", "reasons"])
      assert.deepEqual(Object.keys(texts[part]).sort(), Object.keys(english[part]).sort(), `${code} ${part}`);
    assert.deepEqual(Object.keys(texts.reasons).sort(), [...Object.keys(POINTS), ...LINK_SIGNS].sort());
    assert.equal(texts.help.length, 5);
    assert.ok(texts.reasons.copied_brand.includes("{brand}"));
  }
  assert.deepEqual(questions, QUESTIONS);
  assert.ok(countries.length);
});

test("the page only uses texts that exist", () => {
  const page = readFileSync(new URL("../public/index.html", import.meta.url), "utf8");
  for (const [, key] of page.matchAll(/data-text="(\w+)"/g)) assert.ok(languages.en.ui[key], key);
});

test("the AI is asked the same question in both apps", async () => {
  const { INSTRUCTIONS } = await import("../src/data.js");
  for (const name of Object.keys(POINTS)) assert.ok(INSTRUCTIONS.includes(`- ${name}:`), name);
});

test("the example on the page is caught in every language, without AI", async () => {
  const { check } = await import("../src/score.js");
  for (const [code, texts] of Object.entries(languages))
    assert.equal((await check(texts.ui.placeholder)).risk, "HIGH RISK", code);
});
