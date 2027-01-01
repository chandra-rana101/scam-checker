import { DurableObject } from "cloudflare:workers";
import { handle } from "./api.js";
import { Counter } from "./counter.js";
import { COMPANY_LISTS, SOURCES } from "./data.js";
import { Notebook, notebook } from "./notebook.js";

/** One small shared counter for the daily limits. */
export class Limits extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.counter = new Counter(ctx.storage);
  }
  take(...args) {
    return this.ctx.blockConcurrencyWhile(() => this.counter.take(...args));
  }
  adjust(...args) {
    return this.ctx.blockConcurrencyWhile(() => this.counter.adjust(...args));
  }
  alarm() {
    return this.ctx.storage.deleteAll();
  }
}

/** One shared notebook of new scams. */
export class Notes extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.book = new Notebook(ctx.storage.sql, env, { sources: SOURCES, lists: COMPANY_LISTS });
  }
  readNews() { return this.book.readNews(); }
  readCompanies(now) { return this.book.readCompanies(now); }
  setCompany(id, name, sites) { return this.book.setCompany(id, name, sites); }
  refuseCompany(id) { return this.book.refuseCompany(id); }
  companies() { return this.book.companies(); }
  draft(items) { return this.book.draft(items); }
  list() { return this.book.list(); }
  approve(id, note) { return this.book.approve(id, note); }
  remove(id) { return this.book.remove(id); }
  teachOne(message, scam) { return this.book.teachOne(message, scam); }
  teachMissing() { return this.book.teachMissing(); }
  model() { return this.book.model(); }
  match(vector) { return this.book.match(vector); }
}

export default {
  fetch(request, env) {
    return handle(request, env, env.LIMITS.get(env.LIMITS.idFromName("all")));
  },
  /** Once a day: reads the news, and once a week the lists of companies. */
  async scheduled(event, env) {
    await notebook(env).readCompanies(false);
    const { looked, added, failed } = await notebook(env).readNews();
    await notebook(env).teachMissing();
    console.log(JSON.stringify({ event: "news", looked, added, failed: failed.length }));
  },
};
