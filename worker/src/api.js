// What the pages can ask for. Messages and recordings are never saved or logged.
import { AIError, readWithAI, runModel } from "./ai.js";
import { followShortLinks, lookUpSites } from "./domains.js";
import { ANSWER_LANGUAGES, explain } from "./explain.js";
import { hasReportedLink } from "./reported.js";
import { companiesInUse, isKnownTrick, weightsInUse } from "./notebook.js";
import { review } from "./review.js";
import { QUESTIONS } from "./rules.js";
import { check } from "./score.js";
import { understand } from "./understand.js";

export const MAX_LETTERS = 5000;
const MAX_HEARD = 2500;
export const MAX_AUDIO = 1_500_000; // bytes: about a minute in any common phone format
const VOICE_GUESS = 60; // seconds, corrected when the length is known
const VOICE_LANGUAGES = new Set("en ne hi ar ur bn es fr pt id tr ru zh ja ko de it ta te ml mr pa si vi th fa sw tl".split(" "));

const reply = (body, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });

/** Only pass safe details here: never a message, an address or an error text. */
const writeLog = (event, details) => console.log(JSON.stringify({ event, ...details }));

/** One home usually gets a whole IPv6 /64 block, so we count the block. */
export function visitorAddress(request) {
  const ip = request.headers.get("CF-Connecting-IP") ?? "local";
  if (!ip.includes(":")) return ip;
  const [left, right = ""] = ip.split("::");
  const head = left ? left.split(":") : [], tail = right ? right.split(":") : [];
  const gap = ip.includes("::") ? Array(Math.max(0, 8 - head.length - tail.length)).fill("0") : [];
  return [...head, ...gap, ...tail].slice(0, 4).map((p) => p.replace(/^0+(?=.)/, "")).join(":");
}

/** Reads at most `max` bytes, so a huge upload is stopped early. Returns null if it is too big. */
async function readBody(request, max) {
  if (Number(request.headers.get("Content-Length")) > max) return null;
  const parts = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.length;
    if (size > max) return null;
    parts.push(part);
  }
  return Buffer.concat(parts);
}

/** Returns { body } or { refused }. */
async function readJSON(request) {
  const raw = await readBody(request, 64 * 1024);
  if (!raw) return { refused: reply({ error: "too_long" }, 413) };
  try {
    return { body: JSON.parse(raw.toString("utf8")) };
  } catch {
    return { refused: reply({ error: "bad_request" }, 400) };
  }
}

/** One use of the text AI, from the daily limit. Finding scams comes first: everything else stops at a `share` of the limit. */
const EXTRAS = 0.75;
const taker = (request, env, counter, share = 1) => () =>
  counter.take("text", visitorAddress(request), 1, Math.ceil(Number(env.AI_DAILY_LIMIT) * share), Number(env.AI_VISITOR_LIMIT));

/** Checks that what we heard makes sense, before the person uses it. */
async function understandVoice(request, env, counter) {
  const started = Date.now();
  const { body, refused } = await readJSON(request);
  if (refused) return refused;
  const heard = Array.isArray(body?.heard) ? body.heard : [];
  const guesses = [...new Set(heard.filter((g) => typeof g === "string" && g.trim()).map((g) => g.trim()))].slice(0, 3);
  if (!guesses.length) return reply({ error: "empty" }, 400);
  if (guesses.some((g) => g.length > MAX_HEARD)) return reply({ error: "too_long" }, 400);
  const language = VOICE_LANGUAGES.has(body.language) ? body.language : "en";
  if (!env.AI) return reply({ error: "off" }, 503);
  try {
    const result = await understand(guesses, language, env, taker(request, env, counter, EXTRAS));
    writeLog("understood", { clear: result.clear, ms: Date.now() - started });
    return reply({ ...result, otherLanguage: VOICE_LANGUAGES.has(result.otherLanguage) ? result.otherLanguage : null });
  } catch (error) {
    if (!(error instanceof AIError)) throw error;
    writeLog("understood", { ai: error.message });
    return reply({ error: error.message }, 503);
  }
}

/** Advice for this person's own situation, after they have seen the result. */
async function explainResult(request, env, counter) {
  const started = Date.now();
  const { body, refused } = await readJSON(request);
  if (refused) return refused;
  const { message, signs, risk, language } = body ?? {};
  const valid = typeof message === "string" && Array.isArray(signs) && typeof language === "string" &&
    ["HIGH RISK", "BE CAREFUL"].includes(risk) && Object.hasOwn(ANSWER_LANGUAGES, language);
  if (!valid) return reply({ error: "bad_request" }, 400);
  if (message.length > MAX_LETTERS) return reply({ error: "too_long" }, 400);
  if (!env.AI) return reply({ error: "off" }, 503);
  try {
    const result = await explain({ message, signs: signs.slice(0, 20), risk, language }, env, taker(request, env, counter, EXTRAS));
    writeLog("explained", { language, ms: Date.now() - started });
    return reply(result);
  } catch (error) {
    if (!(error instanceof AIError)) throw error;
    writeLog("explained", { language, ai: error.message });
    return reply({ error: error.message }, 503);
  }
}

async function checkMessage(request, env, counter) {
  const started = Date.now();
  const { body, refused } = await readJSON(request);
  if (refused) return refused;
  const message = typeof body?.message === "string" ? body.message : "";
  const ticked = Array.isArray(body?.happened) ? body.happened : [];
  const happened = QUESTIONS.filter((name) => ticked.includes(name));
  if (message.length > MAX_LETTERS) return reply({ error: "too_long" }, 400);
  if (!message.trim() && !happened.length) return reply({ error: "empty" }, 400);

  const take = taker(request, env, counter);
  const [companies, weights] = await Promise.all([companiesInUse(env), weightsInUse(env)]);
  const result = await check(message, {
    happened,
    companies,
    weights,
    ...(env.LOOK_UP_SITES === "on" && { follow: followShortLinks, lookUp: (m) => lookUpSites(m, companies) }),
    askAI: env.AI && (async (m, alreadyFound) => {
      const answer = await readWithAI(m, env, take, companies, alreadyFound);
      const clear = answer.suspicion === "strong" && answer.tricks.length; // already high risk, so save the allowance
      return { ...answer, knownTrick: !clear && (await isKnownTrick(m, env, taker(request, env, counter, EXTRAS))) };
    }),
    isReported: env.SAFE_BROWSING_KEY && ((m) => hasReportedLink(m, env.SAFE_BROWSING_KEY)),
  });
  writeLog("checked", { risk: result.risk, ai: result.ai, google: result.google, ms: Date.now() - started });
  return reply(result);
}

async function transcribe(request, env, counter) {
  if (!env.AI) return reply({ error: "voice_failed" }, 503);
  if (!/^(audio|video)\//.test(request.headers.get("Content-Type") ?? "")) return reply({ error: "bad_request" }, 415);
  const audio = await readBody(request, MAX_AUDIO);
  if (!audio) return reply({ error: "voice_too_long" }, 413);
  if (!audio.length) return reply({ error: "empty" }, 400);

  const allowed = await counter.take(
    "voice", visitorAddress(request), VOICE_GUESS, Number(env.VOICE_DAILY_SECONDS), Number(env.VOICE_VISITOR_LIMIT),
  );
  if (allowed !== "ok") return reply({ error: "voice_limit" }, 429);

  const language = new URL(request.url).searchParams.get("language");
  const started = Date.now();
  let result;
  try {
    result = await runModel(env, env.VOICE_MODEL, {
      audio: audio.toString("base64"),
      task: "transcribe",
      vad_filter: true, // skips silence, where the model can invent words
      ...(VOICE_LANGUAGES.has(language) && { language }),
    }, 20_000);
  } catch (error) {
    const limit = error instanceof AIError;
    writeLog("voice", { ok: false, limit });
    if (limit) return reply({ error: "voice_limit" }, 429);
    return reply({ error: "voice_failed" }, 502);
  }
  const seconds = Number(result?.transcription_info?.duration);
  if (seconds > 0) await counter.adjust("voice", Math.ceil(seconds) - VOICE_GUESS);
  writeLog("voice", { ok: true, ms: Date.now() - started });
  const text = String(result?.text ?? "").trim().slice(0, MAX_LETTERS);
  return text ? reply({ text }) : reply({ error: "no_speech" }, 422);
}

/** Only for the owner. */
async function reviewNotes(request, env) {
  const { body, refused } = await readJSON(request);
  if (refused) return refused;
  const [status, answer] = await review(body, env);
  writeLog("review", { status });
  return reply(answer, status);
}

const ROUTES = {
  "/api/review": reviewNotes, "/api/check": checkMessage, "/api/transcribe": transcribe, "/api/understand": understandVoice, "/api/explain": explainResult };

export async function handle(request, env, counter) {
  const url = new URL(request.url);
  const route = ROUTES[url.pathname];
  if (!route) return reply({ error: "not_found" }, 404);
  if (request.method !== "POST") return reply({ error: "bad_request" }, 405);
  // Other websites may not use up our free allowance through a visitor's browser
  if (request.headers.get("Origin") !== url.origin) return reply({ error: "bad_request" }, 403);
  try {
    if (env.FLOOD && !(await env.FLOOD.limit({ key: visitorAddress(request) })).success) return reply({ error: "busy" }, 429);
    return await route(request, env, counter);
  } catch (error) {
    // The error text could contain the visitor's message, so log only its type
    writeLog("error", { type: error?.name ?? "unknown" });
    return reply({ error: "failed" }, 500);
  }
}
