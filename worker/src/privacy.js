// Removes private details. Nothing may be sent to the text AI without passing here.
// It is not perfect: many names and all addresses are missed.
import { splitUrl, URLS } from "./links.js";
import { removeInvisible } from "./text.js";

const SECRET_WORD = "(?:otp|pin|cvv|cvc|code|password|passcode|ओटीपी|ओटिपी|पिन|कोड|رمز|كود)";
const EDGE = "(?<![\\p{L}\\p{M}\\p{N}_])";
const END = "(?![\\p{L}\\p{M}\\p{N}_])";
const EMAIL = /[\p{L}\p{N}_.+-]+@[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)+/gu;
const PASSWORD = /\b(password|passcode)(\s*(?:is|:|=)\s*)\S+/gi;
const CODE_AFTER = new RegExp(`${EDGE}(${SECRET_WORD}${END}[^\\d\\n]{0,25})\\d(?:[ \\-]?\\d){2,7}(?!\\d)`, "giu");
const CODE_BEFORE = new RegExp(`(?<!\\d)\\d(?:[ \\-]?\\d){2,7}(?!\\d)(?=[^\\d\\n]{0,25}${EDGE}${SECRET_WORD}${END})`, "giu");
const LONG_NUMBER = /\+?\(?\d(?:[ .()/-]{0,2}\d){6,}/g;
const NAME =
  /\b((?:[Mm]y name is|[Tt]his is|I am|I'm|I\u2019m)\s+)(?!(?:[A-Z][a-z]+\s+){0,3}[Bb]ank\b)[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,2}/g;

/** Turns digits from any language, such as Nepali, into 0-9. */
export function englishDigits(text) {
  return text.replace(/\p{Nd}/gu, (c) => {
    // Digits 0-9 of a language always sit next to each other
    let code = c.codePointAt(0), value = 0;
    while (/^\p{Nd}$/u.test(String.fromCodePoint(--code))) value++;
    return String(value % 10);
  });
}

function isCard(digits) {
  if (digits.length < 13 || digits.length > 19) return false;
  const total = [...digits].reverse().reduce((sum, d, i) => {
    const n = Number(d) * (i % 2 ? 2 : 1);
    return sum + (n > 9 ? n - 9 : n);
  }, 0);
  return total % 10 === 0;
}

function labelNumber(match) {
  const digits = match.replace(/\D/g, "");
  if (isCard(digits)) return "[CARD]";
  return match.startsWith("+") || /^(?:9[78]\d{8}|05\d{8})$/.test(digits) ? "[PHONE]" : "[NUMBER]";
}

export function clean(message) {
  return englishDigits(removeInvisible(message))
    .replace(EMAIL, "[EMAIL]")
    // Keep only the website name: the rest of a link can hold private details
    .replace(URLS, (link) => splitUrl(link).host || "[LINK]")
    .replace(PASSWORD, "$1$2[SECRET]")
    .replace(LONG_NUMBER, labelNumber)
    .replace(CODE_AFTER, "$1[CODE]")
    .replace(CODE_BEFORE, "[CODE]")
    .replace(NAME, "$1[NAME]");
}
