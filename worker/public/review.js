// The owner's page. Everything is shown as plain text, never as HTML.
const $ = (id) => document.getElementById(id);
let key = sessionStorage.getItem("review-key") ?? ""; // forgotten when the tab is closed
let busy = false;

const make = (tag, details, ...inside) => {
  const item = Object.assign(document.createElement(tag), details);
  item.append(...inside);
  return item;
};
function tell(text) {
  $("message").hidden = !text;
  $("message").textContent = text;
}

async function ask(action, more) {
  if (busy) return false;
  busy = true;
  tell(action === "list" ? "Opening…" : "Working…");
  try {
    const reply = await fetch("/api/review", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key, action, ...more }) });
    const body = await reply.json();
    if (reply.status === 401) {
      sessionStorage.removeItem("review-key");
      $("login").hidden = false;
      $("book").hidden = true;
      tell("That key is not right.");
      return false;
    }
    if (body.error === "nothing_new") tell("No note was written. The text does not tell how a scam works, or the notebook already has it.");
    else if (!reply.ok) tell("That did not work. Please try again in a minute.");
    else {
      sessionStorage.setItem("review-key", key);
      tell("");
      draw(body);
      return true;
    }
  } catch {
    tell("No connection. Please try again.");
  } finally {
    busy = false;
  }
  return false;
}

function card(note) {
  const text = make("textarea", { rows: 4, maxLength: 300, value: note.note, readOnly: !!note.approved });
  text.setAttribute("aria-label", "Note");
  const from = make("p", { className: "hint" }, `${note.source}, ${new Date(note.added).toLocaleDateString()} `);
  if (note.link.startsWith("https://")) from.append(make("a", { href: note.link, target: "_blank", rel: "noreferrer", textContent: "Read the source" }));
  const buttons = make("div", { className: "row" });
  if (!note.approved) buttons.append(make("button", { type: "button", textContent: "Yes, use it", onclick: () => ask("approve", { id: note.id, text: text.value }) }));
  buttons.append(make("button", { type: "button", className: "soft", textContent: note.approved ? "Stop using it" : "No, delete it", onclick: () => ask("remove", { id: note.id }) }));
  return make("div", { className: "card" }, text, from, buttons);
}

function draw({ waiting, approved, news }) {
  $("login").hidden = true;
  $("book").hidden = false;
  $("waiting-title").textContent = `Waiting for you: ${waiting.length}`;
  $("approved-title").textContent = `In use: ${approved.length}`;
  $("waiting").replaceChildren(...waiting.map(card));
  $("approved").replaceChildren(...approved.map(card));
  $("news").textContent = news
    ? `Last read ${new Date(news.at).toLocaleString()}: ${news.looked} new items, ${news.added} notes.` + (news.failed.length ? ` Could not read: ${news.failed.join(", ")}.` : "")
    : "The news has not been read yet.";
}

$("login").onsubmit = (event) => {
  event.preventDefault();
  key = $("key").value.trim();
  $("key").value = "";
  ask("list");
};
$("add").onsubmit = async (event) => {
  event.preventDefault();
  if (await ask("add", { text: $("text").value })) $("text").value = "";
};
$("read").onclick = () => ask("read");
if (key) ask("list");
