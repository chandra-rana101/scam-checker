// Adds up the points and decides the risk.
import { AIError } from "./ai.js";
import { checkLinks } from "./links.js";
import { POINTS, RULES } from "./rules.js";
import { normalize, understands } from "./text.js";

export const HIGH = 60;
export const CAREFUL = 30; // being rushed (20) is not enough by itself

/** `happened` holds rule names the visitor ticked. Without `askAI` and `isReported`, only fixed rules are used. */
export async function check(message, { happened = [], askAI, isReported } = {}) {
  const text = normalize(message);
  const links = checkLinks(message);
  const found = { ...links.found };
  for (const rule of RULES) if (happened.includes(rule.name) || rule.finds(text)) found[rule.name] = rule.points;
  let google = "off";
  if (isReported) {
    try {
      if (await isReported(message)) found.reported_link = 60;
      google = "used";
    } catch {
      google = "no_answer"; // the other checks still count
    }
  }
  const total = () => Object.values(found).reduce((a, b) => a + b, 0);

  let ai = "off", language = null;
  if (askAI) {
    if (total() >= HIGH || !text.trim()) ai = "not_needed"; // saves the free allowance
    else {
      try {
        const answer = await askAI(message);
        for (const name of answer.tricks) found[name] ??= POINTS[name]; // AI only adds, never removes
        if (answer.knownTrick) found.known_trick = 40; // enough to warn by itself, not enough for HIGH RISK
        language = answer.language;
        ai = "used";
      } catch (error) {
        if (!(error instanceof AIError)) throw error;
        ai = error.message;
      }
    }
  }

  const score = total();
  const risk =
    score >= HIGH ? "HIGH RISK"
    : score >= CAREFUL ? "BE CAREFUL"
    : !text.trim() || ai === "not_understood" || (ai !== "used" && !understands(text)) ? "COULD NOT CHECK"
    : "NO WARNING SIGNS FOUND"; // never "SAFE": we can miss things
  const signs = Object.keys(found).sort((a, b) => found[b] - found[a]);
  return { risk, score, signs, brand: links.brand, language, ai, google };
}
