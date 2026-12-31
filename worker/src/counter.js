// Counts free AI use for today. Visitor addresses are scrambled with a random
// key that is deleted, with all counts, at the end of the day (UTC).
const DAY = 86_400_000;

export class Counter {
  constructor(storage, now = Date.now) {
    this.storage = storage;
    this.now = now;
  }

  async today() {
    const day = Math.floor(this.now() / DAY);
    let state = await this.storage.get("state");
    if (state?.day !== day) {
      await this.storage.deleteAll();
      state = { day, key: crypto.randomUUID() + crypto.randomUUID(), text: 0, voice: 0 };
      await this.storage.put("state", state);
      await this.storage.setAlarm((day + 1) * DAY);
    }
    return state;
  }

  async visitorKey(kind, address, key) {
    const data = new TextEncoder().encode(`${key}|${address}`);
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
    return `${kind}:${Array.from(hash.slice(0, 16), (b) => b.toString(16).padStart(2, "0")).join("")}`;
  }

  /** `cost` is 1 for a text check, or seconds of voice. */
  async take(kind, address, cost, dailyLimit, visitorLimit) {
    const state = await this.today();
    if (state[kind] + cost > dailyLimit) return "daily_limit";
    const id = await this.visitorKey(kind, address, state.key);
    const used = (await this.storage.get(id)) ?? 0;
    if (used >= visitorLimit) return "visitor_limit";
    state[kind] += cost;
    await this.storage.put({ state, [id]: used + 1 });
    return "ok";
  }

  /** Corrects a voice cost once we know how long the recording really was. */
  async adjust(kind, difference) {
    const state = await this.today();
    state[kind] = Math.max(0, state[kind] + difference);
    await this.storage.put("state", state);
  }
}
