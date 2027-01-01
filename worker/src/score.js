// Adds up the points and decides the risk.
import { AIError } from "./ai.js";
import { checkLinks } from "./links.js";
import { looksLikeScam, unpack } from "./learned.js";
import { MODEL } from "./model.js";
import { POINTS, RULES } from "./rules.js";
import { normalize, understands } from "./text.js";

export const BASE = unpack(MODEL);
export const HIGH = 60;
export const CAREFUL = 30; // being rushed (20) is not enough by itself

/** `happened` holds rule names the visitor ticked. Without `askAI` and `isReported`, only fixed rules are used. */
export async function check(message, { happened = [], askAI, isReported, follow, lookUp, companies = [], weights = BASE } = {}) {
  const text = normalize(message);
  // Short links are checked together with the address they lead to
  const ends = follow ? await follow(message) : [];
  const everything = [message, ...ends].join("\n");
  const links = checkLinks(everything, companies);
  const found = { ...links.found };
  for (const rule of RULES) if (happened.includes(rule.name) || rule.finds(text)) found[rule.name] = rule.points;
  let google = isReported ? "used" : "off";
  const [reported, sites] = await Promise.all([
    isReported?.(everything).catch(() => void (google = "no_answer")), // the other checks still count
    lookUp?.(everything),
  ]);
  if (reported) found.reported_link = 60;
  Object.assign(found, sites);
  const total = () => Object.values(found).reduce((a, b) => a + b, 0);

  let ai = "off", language = null;
  if (askAI) {
    if (total() >= HIGH || !text.trim()) ai = "not_needed"; // saves the free allowance
    else {
      try {
        const answer = await askAI(message, Object.keys(found));
        for (const name of answer.tricks) found[name] ??= POINTS[name]; // AI only adds, never removes
        if (answer.knownTrick) found.known_trick = 40; // enough to warn by itself, not enough for HIGH RISK
        // The AI's view of the whole message. HIGH RISK also needs a named sign
        const least = answer.suspicion === "strong" && Object.keys(found).length ? HIGH : ["some", "strong"].includes(answer.suspicion) ? CAREFUL : 0;
        if (total() < least) found.ai_suspicious = least - total();
        language = answer.language;
        ai = "used";
      } catch (error) {
        if (!(error instanceof AIError)) throw error;
        ai = error.message;
      }
    }
  }

  // Our own model speaks up when the AI did not read the message
  if (ai !== "used" && ai !== "not_understood" && total() < CAREFUL && looksLikeScam(message, weights)) found.learned = CAREFUL;

  const score = total();
  const risk =
    score >= HIGH ? "HIGH RISK"
    : score >= CAREFUL ? "BE CAREFUL"
    // The rules miss many scams, so if the AI should have read it but did not, finding nothing means little
    : !text.trim() || !["used", "off", "not_needed"].includes(ai) || (ai !== "used" && !understands(text)) ? "COULD NOT CHECK"
    : "NO WARNING SIGNS FOUND"; // never "SAFE": we can miss things
  const signs = Object.keys(found).sort((a, b) => found[b] - found[a]);
  return { risk, score, signs, brand: links.brand, language, ai, google };
}
