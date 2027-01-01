// Our own small model. It learned from example messages, runs inside the app and uses no AI allowance.
// It helps when the big AI does not answer. data/examples.json holds what it learned from.
import { normalize } from "./text.js";

const SIZE = 1 << 16;
export const SURE = 0.85; // chosen on practice messages: about 5 in 100 look-alike normal messages get a false alarm

/** The pieces of a message as numbers: words, pairs of words, and parts of words, so spelling mistakes matter less. */
export function pieces(message) {
  const found = new Set();
  const add = (piece) => {
    let hash = 2166136261;
    for (let i = 0; i < piece.length; i++) hash = Math.imul(hash ^ piece.charCodeAt(i), 16777619);
    found.add((hash ^ (hash >>> 16)) & (SIZE - 1));
  };
  const words = normalize(message).replace(/\p{Nd}+/gu, "0").match(/[\p{L}\p{M}\p{N}%]+/gu) ?? [];
  words.slice(0, 400).forEach((word, i, all) => {
    add("w" + word);
    if (all[i + 1]) add("b" + word + " " + all[i + 1]);
    const whole = `_${word.slice(0, 40)}_`;
    for (let n = 3; n <= 5; n++) for (let j = 0; j + n <= whole.length; j++) add(whole.slice(j, j + n));
  });
  return [...found];
}

const chance = (weights, list) => {
  const sum = list.reduce((total, piece) => total + weights.w[piece], 0);
  return 1 / (1 + Math.exp(-(weights.b + sum / Math.sqrt(list.length || 1))));
};

/** Learns from [message, is it a scam] rows. Starts from `start` if given. The same rows always give the same result. */
export function learn(rows, { start, rounds = 40, speed = 0.5 } = {}) {
  const weights = { w: start ? Float32Array.from(start.w) : new Float32Array(SIZE), b: start?.b ?? 0 };
  const ready = rows.map(([message, scam]) => [pieces(message), scam ? 1 : 0]);
  const part = Math.min(0.9, Math.max(0.1, ready.filter((r) => r[1]).length / ready.length));
  for (let round = 0; round < rounds; round++) {
    const step = speed / (1 + round * 0.1);
    for (let k = 0; k < ready.length; k++) {
      const [list, scam] = ready[(k * 7919 + round * 31) % ready.length];
      const wrong = (chance(weights, list) - scam) * (scam ? 0.5 / part : 0.5 / (1 - part));
      weights.b -= step * wrong * 0.1;
      const size = Math.sqrt(list.length || 1);
      for (const piece of list) weights.w[piece] -= step * (wrong / size + 1e-4 * weights.w[piece]);
    }
  }
  return weights;
}

/** Small enough to send: one signed byte for each number. */
export function pack({ w, b }) {
  const scale = w.reduce((most, x) => Math.max(most, Math.abs(x)), 1e-9) / 127;
  return { scale, b, w: Buffer.from(Int8Array.from(w, (x) => Math.round(x / scale)).buffer).toString("base64") };
}
export function unpack({ scale, b, w }) {
  const raw = Buffer.from(w, "base64");
  return { b, w: Float32Array.from(new Int8Array(raw.buffer, raw.byteOffset, raw.length), (x) => x * scale) };
}

const FEW_WORDS = 9; // shorter messages say too little to judge
export const looksLikeScam = (message, weights) =>
  (message.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).length >= FEW_WORDS && chance(weights, pieces(message)) >= SURE;

/**
 * Adds what the owner approved. Each lesson is a list of rows. A lesson that makes more of the ordinary `normal`
 * messages look like scams is left out. Returns { weights, refused: [lesson number] }.
 */
export function addLessons(start, lessons, normal) {
  const alarms = (weights) => normal.filter((message) => looksLikeScam(message, weights)).length;
  let weights = start;
  const refused = [], allowed = alarms(start) + 1;
  lessons.forEach((rows, i) => {
    // Repeat until it knows the lesson, but not longer: too much would push out what it knew before
    const known = (w) => rows.every(([message, scam]) => (scam ? chance(w, pieces(message)) > 0.95 : chance(w, pieces(message)) < 0.5));
    let next = weights;
    for (let i = 0; i < 20 && !known(next); i++) next = learn(rows, { start: next, rounds: 2, speed: 1 });
    if (alarms(next) > allowed) refused.push(i);
    else weights = next;
  });
  return { weights, refused };
}
