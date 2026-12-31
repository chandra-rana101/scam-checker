import { DurableObject } from "cloudflare:workers";
import { handle } from "./api.js";
import { Counter } from "./counter.js";
import { SOURCES } from "./data.js";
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
    this.book = new Notebook(ctx.storage.sql, env, { sources: SOURCES });
  }
  readNews() { return this.book.readNews(); }
  draft(items) { return this.book.draft(items); }
  list() { return this.book.list(); }
  approve(id, note) { return this.book.approve(id, note); }
  remove(id) { return this.book.remove(id); }
  match(vector) { return this.book.match(vector); }
}

export default {
  fetch(request, env) {
    return handle(request, env, env.LIMITS.get(env.LIMITS.idFromName("all")));
  },
  /** Once a day: reads the news. */
  async scheduled(event, env) {
    const { looked, added, failed } = await notebook(env).readNews();
    console.log(JSON.stringify({ event: "news", looked, added, failed: failed.length }));
  },
};
