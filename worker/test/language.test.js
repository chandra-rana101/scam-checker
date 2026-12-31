import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { findVoice, guessLanguage } from "../public/language.js";

const { languages } = JSON.parse(readFileSync(new URL("../public/texts.json", import.meta.url), "utf8"));

test("guesses the language from the letters", () => {
  for (const code of ["ne", "hi", "ar", "ur", "bn"])
    for (const key of ["placeholder", "err_no_speech", "err_long", "report_other"]) assert.equal(guessLanguage(languages[code].ui[key]), code, key);
  assert.equal(guessLanguage("छोटी सी बात है, गर्मी बहुत है"), "hi");
  assert.equal(guessLanguage("मलाई फोन आयो, पैसा माग्यो"), "ne");
  assert.equal(guessLanguage("Send me your OTP"), null);
  assert.equal(guessLanguage(""), null);
});

test("finds a voice, and reads Nepali with a Hindi voice if needed", () => {
  const voices = [{ lang: "en-US" }, { lang: "hi_IN" }, { lang: "fil-PH" }];
  assert.equal(findVoice(voices, "en").lang, "en-US");
  assert.equal(findVoice(voices, "ne").lang, "hi_IN");
  assert.equal(findVoice([...voices, { lang: "ne-NP" }], "ne").lang, "ne-NP");
  assert.equal(findVoice(voices, "ur"), undefined);
  assert.equal(findVoice(voices, "fi"), undefined);
});
