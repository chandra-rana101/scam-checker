import { DurableObject } from "cloudflare:workers";
import { handle } from "./api.js";
import { Counter } from "./counter.js";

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

export default {
  fetch(request, env) {
    return handle(request, env, env.LIMITS.get(env.LIMITS.idFromName("all")));
  },
};
