import {
  assertKey,
  makeDecision,
  normalizeCost,
  normalizeOptions,
  sampleTime,
} from "./contract.js";

export class FixedWindow {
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
    const bucket = Number(BigInt(t) / BigInt(windowMs));

    let state = this.store.get(key);
    if (state === undefined || state.bucket !== bucket) {
      state = { bucket, spent: 0 };
      this.store.set(key, state);
    }

    const available = limit - state.spent;
    const allowed = amount <= available;
    if (allowed) {
      state.spent += amount;
    }

    const remaining = limit - state.spent;
    const resetAt =
      state.spent === 0
        ? t
        : Number((BigInt(bucket) + 1n) * BigInt(windowMs));
    return makeDecision(allowed, remaining, resetAt);
  }

  async reset(key) {
    assertKey(key);
    this.store.delete(key);
  }
}
