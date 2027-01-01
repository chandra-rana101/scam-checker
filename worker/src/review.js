// The owner's page for approving notes. Every request needs the secret REVIEW_KEY.
import { readSites } from "./companies.js";
import { forgetCompanies, forgetWeights, notebook } from "./notebook.js";

const bytes = async (text) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));

export async function isOwner(key, env) {
  if (typeof key !== "string" || typeof env.REVIEW_KEY !== "string" || env.REVIEW_KEY.length < 20) return false;
  const [a, b] = await Promise.all([bytes(key), bytes(env.REVIEW_KEY)]);
  return a.reduce((different, byte, i) => different | (byte ^ b[i]), 0) === 0; // the same time for every wrong key
}

/** Returns [status, body]. */
export async function review(body, env) {
  if (!env.NOTEBOOK || !(await isOwner(body?.key, env))) return [401, { error: "wrong_key" }];
  const book = notebook(env), { action, id } = body;
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (action === "approve") {
    if (!Number.isInteger(id) || !text || text.length > 300) return [400, { error: "bad_request" }];
    await book.approve(id, text);
  } else if (action === "remove") {
    if (!Number.isInteger(id)) return [400, { error: "bad_request" }];
    await book.remove(id);
  } else if (action === "add") {
    if (!text || text.length > 3000) return [400, { error: "bad_request" }];
    if (!(await book.draft([{ title: "", summary: text, source: "Added by you", link: "" }]))) return [422, { error: "nothing_new" }];
  } else if (action === "teach") {
    if (!text || text.length > 2000 || typeof body.scam !== "boolean") return [400, { error: "bad_request" }];
    if (!(await book.teachOne(text, body.scam))) return [422, { error: "too_many_alarms" }];
  } else if (action === "company") {
    const name = typeof body.name === "string" ? body.name.trim() : "", sites = readSites(body.sites);
    if (!name || name.length > 60 || !sites || (id !== undefined && !Number.isInteger(id))) return [400, { error: "bad_company" }];
    await book.setCompany(id, name, sites);
    forgetCompanies();
  } else if (action === "refuse_company") {
    if (!Number.isInteger(id)) return [400, { error: "bad_request" }];
    await book.refuseCompany(id);
    forgetCompanies();
  } else if (action === "find_companies") await book.readCompanies(true);
  else if (action === "read") await book.readNews();
  else if (action !== "list") return [400, { error: "bad_request" }];
  forgetWeights();
  return [200, await book.list()];
}
