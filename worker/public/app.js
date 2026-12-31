// The page. Everything is shown as plain text, never as HTML.
import { findVoice, guessLanguage } from "./language.js";

const $ = (id) => document.getElementById(id);
const MAX_SECONDS = 60;
const DID = { did_code: [0, 1], did_paid: [0], did_info: ["step_info"], did_app: [2, 0, 1], did_link: ["step_link"] };

// Languages people can speak. The answer still comes in one of our own languages.
const SPOKEN = ("en-US ne-NP hi-IN ar-AE ur-PK bn-BD es-ES fil-PH ml-IN ta-IN te-IN mr-IN pa-IN si-LK fr-FR pt-BR de-DE it-IT " +
  "ru-RU tr-TR fa-IR id-ID vi-VN th-TH sw-KE zh-CN ja-JP ko-KR").split(" ");
const LiveSpeech = globalThis.SpeechRecognition ?? globalThis.webkitSpeechRecognition;

const { languages, countries, questions } = await (await fetch("texts.json")).json();
const memory = {
  get: (key) => { try { return localStorage.getItem(key); } catch { return null; } },
  set: (key, value) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } },
};

let code = pickLanguage();
let country = pickCountry();
let result = null;
let explained = {}; // advice for this situation in each language: a promise, then the text, or null if there is none
let shown = { status: null, error: null };
let recorder = null; // records first, then sends: used when live speech is missing
let liveFailed = false; // this browser heard nothing with live speech, so record next time
let live = null; // live speech: words appear while the person talks
let busy = false;
let choices = []; // languages offered on the answer: theirs and English
let unsure = null; // what we heard, when it made no sense or sounded like another language
let spoke = false; // they used their voice, so we also speak the answer
let speaking = false;
const happened = new Set(), done = new Set();
const say = (key) => languages[code].ui[key];

function pickLanguage() {
  const wanted = [memory.get("language"), ...navigator.languages.map((l) => l.slice(0, 2).toLowerCase())];
  return wanted.find((l) => l && Object.hasOwn(languages, l)) ?? "en";
}

function pickCountry() {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  const zones = { "Asia/Kathmandu": "NP", "Asia/Katmandu": "NP", "Asia/Dubai": "AE", "Asia/Kolkata": "IN", "Asia/Calcutta": "IN", "Europe/London": "GB" };
  return memory.get("country") ?? zones[zone] ?? "";
}

const option = (value, text) => new Option(text, value);

function chips(box, names, label, chosen, changed) {
  box.replaceChildren(...names.map((name) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label(name);
    button.setAttribute("aria-pressed", chosen.has(name));
    button.onclick = () => {
      if (!chosen.delete(name)) chosen.add(name);
      button.setAttribute("aria-pressed", chosen.has(name));
      changed?.();
    };
    return button;
  }));
}

function list(box, lines) {
  box.replaceChildren(...lines.map((line) => Object.assign(document.createElement("li"), { textContent: line })));
}

function notice(kind, key) {
  shown[kind] = key;
  $(kind).hidden = !key;
  $(kind).textContent = key ? say(key) : "";
}

/** Draws everything again in the chosen language, keeping what the person wrote. */
function draw() {
  const texts = languages[code];
  document.documentElement.lang = code;
  document.documentElement.dir = texts.dir;
  document.title = say("title");
  for (const item of document.querySelectorAll("[data-text]")) item.textContent = say(item.dataset.text);
  $("message").placeholder = say("placeholder");
  $("unchecked").hidden = texts.checked;
  $("language").value = code;
  if (recorder || live) $("speak-text").textContent = say("stop");
  if (busy) $("check").textContent = say("checking");
  notice("status", shown.status);
  notice("error", shown.error);
  drawUnsure();
  chips($("happened"), questions, (name) => texts.reasons[name], happened);
  chips($("done"), Object.keys(DID), say, done, drawSteps);
  $("country").replaceChildren(...countries.map((c) => option(c.code, c.name)), option("", say("other_country")));
  $("country").value = country;
  drawContacts();
  drawSteps();
  drawResult();
}

function drawContacts() {
  const found = countries.find((c) => c.code === country);
  list($("contacts"), found ? found.lines : [say("report_other")]);
}

function drawSteps() {
  const { help } = languages[code];
  const steps = new Set(Object.keys(DID).filter((d) => done.has(d)).flatMap((d) => DID[d]));
  $("steps-box").hidden = !steps.size;
  // The most urgent first, and always keep the proof
  const order = [2, 0, 1, "step_link", "step_info"].filter((s) => steps.has(s));
  list($("steps"), [...order, 3].map((s) => (typeof s === "number" ? help[s] : say(s))));
}

/** Asks for advice about this person's own situation. The fixed advice is already on the page. */
async function explain() {
  if (!result || !["HIGH RISK", "BE CAREFUL"].includes(result.risk)) return;
  const answers = explained, language = code;
  answers[language] ??= ask("/api/explain", {
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: result.message, signs: result.signs, risk: result.risk, language }),
    signal: AbortSignal.timeout?.(20_000),
  }).catch(() => null);
  drawResult();
  if (answers[language] instanceof Promise) answers[language] = await answers[language];
  if (answers === explained) drawResult();
}

/** Everything the answer says, line by line, for reading aloud and sharing. */
function answerLines() {
  const texts = languages[code], own = explained[code];
  return [texts.risk[result.risk], ...(own?.summary ? [own.summary] : reasons()), texts.advice[result.risk], ...(own?.steps ?? [])];
}

const reasons = () =>
  result.signs.map((name) => languages[code].reasons[name].replace("{brand}", () => result.brand ?? ""));

function drawResult() {
  $("result").hidden = !result;
  $("form").hidden = !!result; // one thing at a time
  if (!result) return;
  const texts = languages[code];
  $("card").className = "card " + result.risk.split(" ")[0].toLowerCase();
  $("risk").textContent = texts.risk[result.risk];
  $("why").hidden = !result.signs.length;
  list($("reasons"), reasons());
  $("advisory").hidden = !result.signs.includes("reported_link"); // Google asks us to show this
  $("advice").textContent = texts.advice[result.risk];
  const own = explained[code], waiting = own instanceof Promise;
  $("situation").hidden = !own;
  $("situation").textContent = waiting ? say("writing_advice") : own?.summary ?? "";
  $("own-steps").hidden = $("ai-wrote").hidden = !own?.steps;
  list($("own-steps"), own?.steps ?? []);
  const limit = ["daily_limit", "visitor_limit"].includes(result.ai);
  $("partly").hidden = ["used", "not_needed"].includes(result.ai);
  $("partly").textContent = say(limit ? "limit" : "partly");
  $("sender-note").hidden = !/@[\p{L}\p{N}-]+\.\p{L}/u.test(result.message);
  $("link-failed").hidden = result.google !== "no_answer";
  $("share").href = "https://wa.me/?text=" + encodeURIComponent([...answerLines(), "", `${say("title")} ${location.origin}`].join("\n"));
  $("listen").hidden = !voice();
  $("no-voice").hidden = !!voice();
  $("listen-text").textContent = say(speaking ? "stop" : "listen");
  $("answer-in").hidden = choices.length < 2;
  $("answers").replaceChildren(...choices.map((choice) => {
    const button = Object.assign(document.createElement("button"), { type: "button", textContent: languages[choice].name });
    button.lang = choice;
    button.setAttribute("aria-pressed", choice === code);
    button.onclick = () => {
      const again = speaking;
      quiet();
      code = choice; // for this answer only: the menu at the top is what we remember
      draw();
      $("answers").querySelector("[aria-pressed=true]").focus();
      explainThenSpeak(again);
    };
    return button;
  }));
}

// --- Reading the answer aloud ------------------------------------------------
const voice = () => findVoice(globalThis.speechSynthesis?.getVoices() ?? [], code);

let lastSpeech = null; // the last line waiting to be read: replaced by every new reading, and by silence

function quiet() {
  speaking = false;
  lastSpeech = null;
  globalThis.speechSynthesis?.cancel();
}

/** Reads the warning at once, then the advice for this situation when it is ready. */
async function explainThenSpeak(aloud) {
  if (aloud) speak();
  const asked = result, language = code, reading = lastSpeech, had = explained[code]?.steps;
  await explain();
  const own = explained[language];
  // Not if they stopped it, started to speak, or changed the answer meanwhile
  if (reading && !had && own && reading === lastSpeech && asked === result && language === code) readLines([own.summary, ...own.steps]);
}

/** Reads the answer, and the next steps if they said what they already did. */
function speak() {
  if (!result || !voice()) return;
  quiet();
  const lines = answerLines();
  if (done.size) lines.push(say("steps_title"), ...Array.from($("steps").children, (item) => item.textContent));
  readLines(lines);
}

/** One line at a time, because some browsers stop in the middle of long speech. */
function readLines(lines) {
  const chosen = voice();
  if (!chosen) return;
  speaking = true;
  for (const line of lines) {
    const speech = new SpeechSynthesisUtterance(line);
    speech.voice = chosen;
    speech.lang = chosen.lang;
    speech.onend = () => {
      if (speech !== lastSpeech) return;
      speaking = false;
      drawResult();
    };
    lastSpeech = speech;
    speechSynthesis.speak(speech);
  }
  drawResult();
}

$("listen").onclick = () => {
  if (!speaking) return speak();
  quiet();
  drawResult();
};
globalThis.speechSynthesis?.addEventListener?.("voiceschanged", drawResult);

$("language").replaceChildren(...Object.entries(languages).map(([key, texts]) => option(key, texts.name)));
$("language").onchange = (event) => {
  quiet();
  code = event.target.value;
  memory.set("language", code);
  liveFailed = false; // another language may work
  if (!memory.get("spoken") && !live && !recorder) $("spoken").value = spokenDefault();
  draw();
  explain();
};
$("country").onchange = (event) => {
  country = event.target.value;
  memory.set("country", country);
  drawContacts();
};

async function ask(path, options) {
  const reply = await fetch(path, { method: "POST", ...options });
  const body = await reply.json();
  if (!reply.ok) throw Object.assign(new Error("refused"), { reason: body.error });
  return body;
}

/** A copied message can hide where its links really go. Shows that as "text \u2192 real address", so it can be checked. */
$("message").addEventListener("paste", (event) => {
  const html = event.clipboardData?.getData("text/html");
  if (!html || event.target.readOnly) return;
  const text = event.clipboardData.getData("text/plain");
  const links = new Set();
  for (const link of new DOMParser().parseFromString(html, "text/html").querySelectorAll("a[href]")) {
    let real;
    try { real = new URL(link.getAttribute("href")); } catch { continue; }
    const words = link.textContent.trim().replace(/\s+/g, " ");
    if (!/^https?:$/.test(real.protocol) || words.includes(real.host)) continue;
    // Without the part after "?", which can hold private details
    links.add(`${words.slice(0, 80)} \u2192 ${(real.origin + real.pathname).slice(0, 200)}`);
  }
  if (!links.size) return;
  event.preventDefault();
  const box = event.target;
  box.setRangeText([text, ...[...links].slice(0, 10)].join("\n"), box.selectionStart, box.selectionEnd, "end");
  box.value = box.value.slice(0, 5000);
});

$("form").onsubmit = async (event) => {
  event.preventDefault();
  if (busy || recorder || live) return;
  const message = $("message").value;
  quiet();
  setUnsure(null);
  notice("error", null);
  notice("status", null);
  if (!message.trim() && !happened.size) return notice("error", "err_empty");
  setBusy(true);
  $("check").textContent = say("checking");
  try {
    result = await ask("/api/check", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, happened: [...happened] }),
    });
    result.message = message;
    explained = {};
    done.clear();
    // Answer in the message's language, unless the person chose one. English is always offered.
    const theirs = [result.language, guessLanguage(message), spoke && $("spoken").value.split("-")[0], code]
      .find((l) => l && Object.hasOwn(languages, l));
    choices = [...new Set([theirs, code, "en"])];
    if (!memory.get("language")) code = theirs;
    draw();
    history.pushState("result", ""); // so the phone's own back button returns to the form
    scrollTo({ top: 0 });
    $("result").focus({ preventScroll: true });
    explainThenSpeak(spoke);
  } catch (error) {
    notice("error", error.reason === "too_long" ? "err_long" : "err_failed");
  } finally {
    setBusy(false);
  }
};

function setBusy(value) {
  busy = value;
  for (const id of ["check", "speak", "spoken", "again"]) $(id).disabled = value;
  $("check").textContent = say(value ? "checking" : "check");
}

// --- Voice -----------------------------------------------------------------
let afterConsent = null;

function withConsent(action) {
  notice("error", null);
  if (memory.get("voice-consent-3") === "yes") return action();
  afterConsent = action;
  $("consent").hidden = false;
  $("agree").focus();
}
$("agree").onclick = () => {
  memory.set("voice-consent-3", "yes");
  $("consent").hidden = true;
  afterConsent?.();
};
$("cancel").onclick = () => { $("consent").hidden = true; };
$("speak").onclick = () => {
  if (live) live.finish();
  else if (recorder) recorder.stop();
  else startVoice();
};
function startVoice() {
  setUnsure(null);
  withConsent(LiveSpeech && !liveFailed ? listen : record);
}

const spokenDefault = () =>
  SPOKEN.find((l) => l === memory.get("spoken")) ?? SPOKEN.find((l) => l.startsWith(code + "-"));
$("spoken").replaceChildren(...SPOKEN.map((l) => {
  const short = l.split("-")[0];
  const name = languages[short]?.name ?? new Intl.DisplayNames([short, "en"], { type: "language" }).of(short);
  return option(l, name);
}));
$("spoken").value = spokenDefault();
$("spoken").onchange = (event) => {
  liveFailed = false; // another language may work
  memory.set("spoken", event.target.value);
};

const spokenCode = () => $("spoken").value.split("-")[0].replace("fil", "tl"); // the AI's name for Filipino

/** Asks the AI if the words make sense, and only then puts them in the box. `before` is what was there already. */
async function review(guesses, before) {
  const box = $("message");
  const put = (words) => { box.value = [before, words].filter(Boolean).join("\n").slice(0, 5000); };
  put(guesses[0]);
  notice("error", null);
  notice("status", "understanding");
  setBusy(true);
  $("check").textContent = say("check");
  box.readOnly = true;
  let answer;
  try {
    answer = await ask("/api/understand", {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ heard: guesses, language: spokenCode() }),
      signal: AbortSignal.timeout?.(12_000),
    });
  } catch {
    answer = { clear: true, text: guesses[0], otherLanguage: null }; // no AI: the person checks the words
  }
  setBusy(false);
  box.readOnly = false;
  const other = SPOKEN.find((l) => answer.otherLanguage && l.startsWith(answer.otherLanguage.replace("tl", "fil") + "-"));
  put(answer.clear ? answer.text : "");
  if (answer.clear) spoke = true;
  notice("status", answer.clear ? "review" : null);
  notice("error", answer.clear ? null : "unclear");
  if (!answer.clear || other) setUnsure({ words: guesses[0], clear: answer.clear, other, before, put });
  if (answer.clear) box.focus();
  else $(other ? "switch" : "retry").focus();
}

function setUnsure(value) {
  unsure = value;
  drawUnsure();
}

function drawUnsure() {
  $("unsure").hidden = !unsure;
  if (!unsure) return;
  const { words, clear, other } = unsure;
  const name = other && Array.from($("spoken").options).find((o) => o.value === other).text;
  $("heard").hidden = $("retry").hidden = $("use").hidden = clear;
  $("heard").textContent = `“${words}”`;
  $("maybe").hidden = $("switch").hidden = !other;
  $("maybe").textContent = other ? say("maybe_language").replace("{language}", () => name) : "";
  $("switch").textContent = other ? say("speak_in").replace("{language}", () => name) : "";
}
$("retry").onclick = startVoice;
$("switch").onclick = () => {
  $("spoken").value = unsure.other;
  memory.set("spoken", unsure.other);
  $("message").value = unsure.before;
  startVoice();
};
$("use").onclick = () => {
  unsure.put(unsure.words);
  spoke = true;
  setUnsure(null);
  notice("error", null);
  notice("status", "review");
  $("message").focus();
};

/** Shows whether we are listening. */
function setListening(on) {
  $("speak").classList.toggle("recording", on);
  $("speak-text").textContent = say(on ? "stop" : "speak");
  $("check").disabled = $("spoken").disabled = on;
  $("message").readOnly = on;
  if (!on) $("clock").textContent = "";
}

/** Live speech: the browser sends words back while the person is still talking. */
function listen() {
  quiet(); // or the microphone would hear our own voice
  const box = $("message");
  const before = box.value.trim();
  let kept = before ? before + "\n" : "";
  let heard = ["", "", ""], now = ["", "", ""]; // the browser's best guesses, for all the talking and since the last pause
  let wanted = true, stopped = false, pauses = 0, failed = null, timer;
  const speech = new LiveSpeech();
  speech.lang = $("spoken").value;
  speech.interimResults = true;
  speech.maxAlternatives = heard.length;
  // Android repeats words in continuous mode, so there we listen one sentence at a time
  speech.continuous = !/Android/i.test(navigator.userAgent);

  speech.onresult = (event) => {
    pauses = 0;
    now = now.map((_, i) => Array.from(event.results, (r) => (r[i] ?? r[0]).transcript.trim()).join(" "));
    box.value = (kept + now[0]).slice(0, 5000);
    box.scrollTop = box.scrollHeight;
  };
  speech.onerror = (event) => {
    if (event.error !== "no-speech" && event.error !== "aborted") {
      failed = event.error;
      wanted = false;
    }
  };
  // Browsers stop by themselves after a pause, so start again until the person taps Stop
  speech.onend = () => {
    if (now[0]) {
      kept = (kept + now[0] + " ").slice(0, 5000);
      heard = heard.map((words, i) => `${words} ${now[i]}`.trim());
    } else pauses++;
    now = now.map(() => "");
    if (wanted && pauses < 3) {
      try { return speech.start(); } catch { failed = "restart"; }
    }
    end();
  };
  const end = () => {
    if (!live) return;
    clearTimeout(timer);
    live = null;
    speech.onresult = speech.onend = speech.onerror = null;
    speech.abort();
    setListening(false);
    notice("status", null);
    box.value = before;
    if (heard[0]) return review([...new Set(heard)], before);
    if (failed === "not-allowed" || failed === "audio-capture") return notice("error", "err_mic");
    liveFailed = true;
    // This browser cannot do live speech, or not in this language: record instead, while the person is still talking
    if (!stopped) return record();
    notice("error", "err_no_speech");
  };
  live = {
    finish() {
      wanted = false;
      stopped = true;
      speech.stop(); // the last words arrive before onend
      timer = setTimeout(() => speech.onend?.(), 3000); // some browsers never send onend
    },
  };
  notice("status", "listening");
  setListening(true);
  try {
    speech.start();
  } catch {
    failed = "start";
    end();
  }
}

/** Records up to a minute, then our server turns it into text. */
async function record() {
  quiet();
  let stream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32_000 });
  } catch {
    stream?.getTracks().forEach((track) => track.stop());
    recorder = null;
    return notice("error", "err_mic");
  }
  const parts = [];
  const started = Date.now();
  const tick = () => {
    const seconds = Math.floor((Date.now() - started) / 1000);
    $("clock").textContent = `${seconds}/${MAX_SECONDS}`;
    if (seconds >= MAX_SECONDS && recorder?.state === "recording") recorder.stop();
  };
  const timer = setInterval(tick, 250);
  recorder.ondataavailable = (event) => parts.push(event.data);
  recorder.onstop = () => {
    clearInterval(timer);
    stream.getTracks().forEach((track) => track.stop());
    const type = recorder.mimeType || "audio/webm";
    recorder = null;
    setListening(false);
    sendVoice(new Blob(parts, { type }), type);
  };
  recorder.start();
  notice("error", null);
  notice("status", "recording");
  setListening(true);
  tick();
}

async function sendVoice(audio, type) {
  notice("error", null);
  notice("status", "working_voice");
  setBusy(true);
  $("check").textContent = say("check");
  try {
    const { text } = await ask("/api/transcribe?language=" + spokenCode(), { headers: { "Content-Type": type }, body: audio });
    await review([text], $("message").value.trim());
  } catch (error) {
    notice("status", null);
    const known = { voice_limit: "err_voice_limit", voice_too_long: "err_voice_long", no_speech: "err_no_speech" };
    notice("error", known[error.reason] ?? "err_voice");
  } finally {
    setBusy(false);
  }
}

/** Back to the form, with what they wrote still there. */
$("back").onclick = () => history.back();
addEventListener("popstate", () => {
  if (!result) return;
  quiet();
  explained = {};
  result = null;
  notice("status", null);
  draw();
  scrollTo({ top: 0 });
  $("message").focus({ preventScroll: true });
});

$("again").onclick = () => {
  if (history.state === "result") history.replaceState(null, "");
  quiet();
  spoke = false;
  unsure = null;
  explained = {};
  result = null;
  happened.clear();
  done.clear();
  $("message").value = "";
  notice("status", null);
  notice("error", null);
  draw();
  scrollTo({ top: 0 });
  $("message").focus();
};

draw();
