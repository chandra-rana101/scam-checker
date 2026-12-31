// The scam rules. Each rule looks for one TRICK, not one exact message.
// The patterns are in ../../data/rules.toml.
import { RULES as SHARED } from "./data.js";

const SECRET =
  "(?:otp|pin(?!\\s?code\\b[^.!?\\n]*\\b(?:address|delivery|area|city)\\b)|cvv|password|passcode|(?:verification|security) code" +
  "|\\d+[- ]digit code|code you (?:just )?received)";
const GIVE = "(?:send|share|tell|give|provide|forward|submit|reply with)";
const ASK = "(?:ask(?:s|ed|ing)?(?: me| you)? for)";
const ASKS_FOR_SECRET = new RegExp(`\\b(${GIVE}|${ASK})\\b[^.!?\\n]{0,40}?\\b${SECRET}\\b`, "g");
// "never send", "do not share or give": a warning, so it is not a trick
const WARNING_BEFORE = /\b(?:never|not|don't|no one should)(?:\s+(?:ever|please|or|and|share|send|give|tell|forward))*\s+$/;
// "if you do not send ...": this is a threat, not a warning
const THREAT_BEFORE = /\b(?:if|unless)\b[^.!?\n]*$/;
// "we will send an OTP": they send it to you, which is normal
const THEY_SEND = /\b(?:we|i)(?:'ll| will| have| can)?\s+$/;
// You never need a PIN or OTP to receive money
const PIN_TO_RECEIVE = new RegExp(
  `\\b(?:enter|type|use|put)\\b[^.!?\\n]{0,30}\\b${SECRET}\\b[^.!?\\n]{0,20}\\bto (?:receive|get|claim|accept)\\b`,
);

function asksForSecret(text) {
  for (const match of text.matchAll(ASKS_FOR_SECRET)) {
    // 200 letters are enough, and keep long messages fast
    const before = text.slice(Math.max(0, match.index - 200), match.index);
    if (WARNING_BEFORE.test(before) && !THREAT_BEFORE.test(before)) continue;
    if (THEY_SEND.test(before) && !match[1].startsWith("ask")) continue;
    return true;
  }
  return PIN_TO_RECEIVE.test(text);
}

export const RULES = SHARED.map(({ name, points, patterns, ask = true }) => {
  const compiled = patterns.map((p) => new RegExp(p.normalize("NFKC"), "u"));
  return {
    name,
    points,
    ask,
    finds: (text) => (name === "asks_for_secret" && asksForSecret(text)) || compiled.some((p) => p.test(text)),
  };
});
export const POINTS = Object.fromEntries(RULES.map((r) => [r.name, r.points]));
export const QUESTIONS = RULES.filter((r) => r.ask).map((r) => r.name);
