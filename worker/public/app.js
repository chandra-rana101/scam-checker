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
let shown = { status: null, error: null };
let recorder = null; // records first, then sends: used when live speech is missing
let live = null; // live speech: words appear while the person talks
let busy = false;
let choices = []; // languages offered on the answer: theirs and English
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

const reasons = () =>
  result.signs.map((name) => languages[code].reasons[name].replace("{brand}", () => result.brand ?? ""));

function drawResult() {
  $("result").hidden = !result;
  if (!result) return;
  const texts = languages[code];
  $("card").className = "card " + result.risk.split(" ")[0].toLowerCase();
  $("risk").textContent = texts.risk[result.risk];
  $("why").hidden = !result.signs.length;
  list($("reasons"), reasons());
  $("advisory").hidden = !result.signs.includes("reported_link"); // Google asks us to show this
  $("advice").textContent = texts.advice[result.risk];
  const limit = ["daily_limit", "visitor_limit"].includes(result.ai);
  $("partly").hidden = ["used", "not_needed"].includes(result.ai);
  $("partly").textContent = say(limit ? "limit" : "partly");
  $("link-failed").hidden = result.google !== "no_answer";
  const lines = [texts.risk[result.risk], ...reasons(), texts.advice[result.risk]];
  $("share").href = "https://wa.me/?text=" + encodeURIComponent(lines.join("\n"));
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
      if (again) speak();
    };
    return button;
  }));
}

// --- Reading the answer aloud ------------------------------------------------
const voice = () => findVoice(globalThis.speechSynthesis?.getVoices() ?? [], code);

function quiet() {
  speaking = false;
  globalThis.speechSynthesis?.cancel();
}

/** Reads the answer, and the next steps if they said what they already did. */
function speak() {
  const chosen = voice();
  if (!result || !chosen) return;
  quiet();
  const texts = languages[code];
  const lines = [texts.risk[result.risk], ...reasons(), texts.advice[result.risk]];
  if (done.size) lines.push(say("steps_title"), ...Array.from($("steps").children, (item) => item.textContent));
  speaking = true;
  // One line at a time, because some browsers stop in the middle of long speech
  lines.forEach((line, i) => {
    const speech = new SpeechSynthesisUtterance(line);
    speech.voice = chosen;
    speech.lang = chosen.lang;
    if (i === lines.length - 1) speech.onend = () => { speaking = false; drawResult(); };
    speechSynthesis.speak(speech);
  });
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
  if (!memory.get("spoken") && !live && !recorder) $("spoken").value = spokenDefault();
  draw();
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

$("form").onsubmit = async (event) => {
  event.preventDefault();
  if (busy || recorder || live) return;
  const message = $("message").value;
  quiet();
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
    done.clear();
    // Answer in the message's language, unless the person chose one. English is always offered.
    const theirs = [result.language, guessLanguage(message), spoke && $("spoken").value.split("-")[0], code]
      .find((l) => l && Object.hasOwn(languages, l));
    choices = [...new Set([theirs, code, "en"])];
    if (!memory.get("language")) code = theirs;
    draw();
    $("result").focus();
    $("result").scrollIntoView({ block: "start" });
    if (spoke) speak();
  } catch (error) {
    notice("error", error.reason === "too_long" ? "err_long" : "err_failed");
  } finally {
    setBusy(false);
  }
};

function setBusy(value) {
  busy = value;
  for (const id of ["check", "speak", "spoken"]) $(id).disabled = value;
  $("check").textContent = say(value ? "checking" : "check");
}

// --- Voice -----------------------------------------------------------------
let afterConsent = null;

function withConsent(action) {
  notice("error", null);
  if (memory.get("voice-consent-2") === "yes") return action();
  afterConsent = action;
  $("consent").hidden = false;
  $("agree").focus();
}
$("agree").onclick = () => {
  memory.set("voice-consent-2", "yes");
  $("consent").hidden = true;
  afterConsent?.();
};
$("cancel").onclick = () => { $("consent").hidden = true; };
$("speak").onclick = () => {
  if (live) live.finish();
  else if (recorder) recorder.stop();
  else withConsent(LiveSpeech ? listen : record);
};

const spokenDefault = () =>
  SPOKEN.find((l) => l === memory.get("spoken")) ?? SPOKEN.find((l) => l.startsWith(code + "-"));
$("spoken").replaceChildren(...SPOKEN.map((l) => {
  const short = l.split("-")[0];
  const name = languages[short]?.name ?? new Intl.DisplayNames([short, "en"], { type: "language" }).of(short);
  return option(l, name);
}));
$("spoken").value = spokenDefault();
$("spoken").onchange = (event) => memory.set("spoken", event.target.value);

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
  let kept = box.value.trim() ? box.value.trim() + "\n" : "";
  let wanted = true, pauses = 0, failed = null, timer;
  const speech = new LiveSpeech();
  speech.lang = $("spoken").value;
  speech.interimResults = true;
  // Android repeats words in continuous mode, so there we listen one sentence at a time
  speech.continuous = !/Android/i.test(navigator.userAgent);
  let words = "";

  speech.onresult = (event) => {
    pauses = 0;
    words = Array.from(event.results, (r) => r[0].transcript.trim()).join(" ");
    box.value = (kept + words).slice(0, 5000);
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
    if (words) kept = (kept + words + " ").slice(0, 5000);
    else pauses++;
    words = "";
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
    box.value = kept.trim();
    if (failed === "not-allowed" || failed === "audio-capture") return notice("error", "err_mic");
    // This browser cannot do live speech, or not in this language: record instead
    if (failed && !box.value) return record();
    if (!box.value) return notice("error", "err_no_speech");
    spoke = true;
    notice("status", "review");
    box.focus();
  };
  live = {
    finish() {
      wanted = false;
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
  setListening(true);
  tick();
}

async function sendVoice(audio, type) {
  notice("error", null);
  notice("status", "working_voice");
  setBusy(true);
  $("check").textContent = say("check");
  const language = $("spoken").value.split("-")[0].replace("fil", "tl"); // Whisper's name for Filipino
  try {
    const { text } = await ask("/api/transcribe?language=" + language, { headers: { "Content-Type": type }, body: audio });
    const box = $("message");
    box.value = [box.value.trim(), text].filter(Boolean).join("\n").slice(0, 5000);
    spoke = true;
    notice("status", "review");
    setBusy(false);
    box.focus();
  } catch (error) {
    notice("status", null);
    const known = { voice_limit: "err_voice_limit", voice_too_long: "err_voice_long", no_speech: "err_no_speech" };
    notice("error", known[error.reason] ?? "err_voice");
  } finally {
    setBusy(false);
  }
}

$("again").onclick = () => {
  quiet();
  spoke = false;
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
