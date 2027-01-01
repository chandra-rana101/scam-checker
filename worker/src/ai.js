// The AI understands messages the fixed rules miss.
// It can only ADD warning signs. It never lowers the risk.
import { INSTRUCTIONS } from "./data.js";
import { officialHosts } from "./links.js";
import { clean } from "./privacy.js";
import { POINTS } from "./rules.js";

/** The text is always one fixed word, so it is safe to log and show. */
export class AIError extends Error {}

/** Runs a model. If it fails or takes longer than `ms`, tries once more. */
export async function runModel(env, model, input, ms) {
  const attempt = async () => {
    let timer;
    const late = new Promise((_, reject) => (timer = setTimeout(() => reject(new Error("timeout")), ms)));
    try {
      return await Promise.race([env.AI.run(model, input), late]);
    } finally {
      clearTimeout(timer);
    }
  };
  return attempt().catch((error) => {
    // Cloudflare's own daily limit. Trying again cannot help
    if (/\b4006\b|daily free allocation/.test(error?.message)) throw new AIError("daily_limit");
    return attempt();
  });
}

/** Models answer in slightly different shapes. */
function replyText(reply) {
  const text = reply?.choices?.[0]?.message?.content ?? reply?.response;
  if (typeof text === "string") return text;
  if (text && typeof text === "object") return JSON.stringify(text);
  throw new Error("empty");
}

/** Asks the AI for a JSON object. `take` uses one check from the daily limit and returns "ok" or the name of the limit. */
export async function askJSON(env, instructions, content, take, size = 1000, ms = 10_000) {
  const allowed = await take();
  if (allowed !== "ok") throw new AIError(allowed);
  try {
    const reply = await runModel(env, env.AI_MODEL, {
      messages: [
        { role: "system", content: instructions },
        { role: "user", content },
      ],
      reasoning_effort: "low", // faster, and uses less of the free allowance
      temperature: 0,
      max_tokens: size,
    }, ms);
    const text = replyText(reply);
    return JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch (error) {
    if (error instanceof AIError) throw error;
    throw new AIError("no_answer"); // the original error could contain private text
  }
}

export async function readWithAI(message, env, take, companies = [], alreadyFound = []) {
  let content;
  try {
    content = JSON.stringify({ message: clean(message), official_websites: officialHosts(message, companies), already_found: alreadyFound });
  } catch {
    throw new AIError("not_sent"); // cleaning failed: send nothing
  }
  const answer = await askJSON(env, INSTRUCTIONS, content, take);
  if (answer.understood === false) throw new AIError("not_understood");
  if (answer.understood !== true || !Array.isArray(answer.tricks)) throw new AIError("no_answer");
  return {
    tricks: [...new Set(answer.tricks.filter((name) => typeof name === "string" && Object.hasOwn(POINTS, name)))],
    suspicion: ["some", "strong"].includes(answer.suspicion) ? answer.suspicion : "none",
    language: typeof answer.language === "string" ? answer.language.slice(0, 2).toLowerCase() : null,
  };
}
