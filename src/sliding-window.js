import {
  assertKey,
  makeDecision,
  normalizeCost,
  normalizeOptions,
  sampleTime,
} from "./contract.js";

export class SlidingWindow {
  constructor(options) {
    const { limit, windowMs, now } = normalizeOptions(options);
    this.limit = limit;
    this.windowMs = windowMs;
    this.nowFn = now;
    this.lastSample = null;
    this.store = new Map();
  }

  async acquire(key, cost) {
    assertKey(key);
    const amount = normalizeCost(cost);
    const t = sampleTime(this);
    const limit = this.limit;
    const windowMs = this.windowMs;

    let state = this.store.get(key);
    if (state === undefined) {
      state = { entries: [], total: 0 };
      this.store.set(key, state);
    }

    const cutoff = t - windowMs;
    const entries = state.entries;
    while (entries.length > 0 && entries[0].time <= cutoff) {
      const expired = entries.shift();
      state.total -= expired.cost;
    }

    const available = limit - state.total;
    const allowed = amount <= available;
    if (allowed) {
      entries.push({ time: t, cost: amount });
      state.total += amount;
    }

    const remaining = limit - state.total;
    const resetAt =
      entries.length === 0 ? t : entries[entries.length - 1].time + windowMs;
    return makeDecision(allowed, remaining, resetAt);
  }

  async reset(key) {
    assertKey(key);
    this.store.delete(key);
  }
}
