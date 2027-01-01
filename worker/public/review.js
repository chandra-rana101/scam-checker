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

/** Says what happened, because the card that was tapped moves or disappears. */
function done(action, more, { approved }) {
  if (action === "remove") return "Deleted.";
  if (action === "teach") return "Learned.";
  if (action !== "approve") return "";
  return approved.find((n) => n.id === more.id)?.learned ? "Approved, and the app has learned it." : "Approved. The AI is not available now, so the app will learn it later by itself.";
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
    else if (body.error === "bad_company") tell("Write a name, and website names such as example.com.np, with commas between them.");
    else if (body.error === "too_many_alarms") tell("Not used: learning this would make ordinary messages look like scams.");
    else if (!reply.ok) tell("That did not work. Please try again in a minute.");
    else {
      sessionStorage.setItem("review-key", key);
      draw(body);
      tell(done(action, more, body));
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
  if (note.approved) from.append(note.learned ? " Learned." : " Waiting for the AI, then the app learns it by itself.");
  const buttons = make("div", { className: "row" });
  if (!note.approved) buttons.append(make("button", { type: "button", textContent: "Yes, use it", onclick: () => ask("approve", { id: note.id, text: text.value }) }));
  buttons.append(make("button", { type: "button", className: "soft", textContent: note.approved ? "Stop using it" : "No, delete it", onclick: () => ask("remove", { id: note.id }) }));
  return make("div", { className: "card" }, text, from, buttons);
}

function companyCard(company) {
  const name = make("input", { value: company.name, maxLength: 60 }), sites = make("input", { value: company.sites });
  name.setAttribute("aria-label", "Name");
  sites.setAttribute("aria-label", "Official websites");
  const from = make("p", { className: "hint" }, company.source + " ", make("a", { href: "https://" + company.sites.split(",")[0], target: "_blank", rel: "noreferrer", textContent: "Open the website" }));
  const save = make("button", { type: "button", textContent: company.state ? "Save" : "Yes, it is theirs", onclick: () => ask("company", { id: company.id, name: name.value, sites: sites.value }) });
  const no = make("button", { type: "button", className: "soft", textContent: company.state ? "Stop using it" : "No", onclick: () => ask("refuse_company", { id: company.id }) });
  return make("div", { className: "card" }, name, sites, from, make("div", { className: "row" }, save, no));
}

function draw({ waiting, approved, news, companies, lessons }) {
  $("lessons").textContent = `Learned so far: ${lessons.lessons}.` + (lessons.refused ? ` Left out because of false alarms: ${lessons.refused}.` : "");
  $("companies-title").textContent = `Companies: ${companies.filter((c) => !c.state).length} waiting, ${companies.filter((c) => c.state).length} in use`;
  $("companies").replaceChildren(...companies.map(companyCard));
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
$("teach").onsubmit = async (event) => {
  event.preventDefault();
  if (await ask("teach", { text: $("example").value, scam: event.submitter?.value !== "normal" })) $("example").value = "";
};
$("add-company").onsubmit = async (event) => {
  event.preventDefault();
  if (await ask("company", { name: $("company-name").value, sites: $("company-sites").value })) event.target.reset();
};
$("find").onclick = () => ask("find_companies");
$("read").onclick = () => ask("read");
if (key) ask("list");
