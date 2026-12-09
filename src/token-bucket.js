import {
  assertKey,
  makeDecision,
  normalizeCost,
  normalizeOptions,
  sampleTime,
} from "./contract.js";

export class TokenBucket {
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
    const limit = BigInt(this.limit);
    const windowMs = BigInt(this.windowMs);
    const capacity = limit * windowMs;

    let state = this.store.get(key);
    let balance;
    if (state === undefined) {
      balance = capacity;
    } else {
      balance = state.balance + BigInt(t - state.sampledAt) * limit;
      if (balance > capacity) {
        balance = capacity;
      }
    }

    const quanta = BigInt(amount) * windowMs;
    const allowed = quanta <= balance;
    if (allowed) {
      balance -= quanta;
    }
    this.store.set(key, { balance, sampledAt: t });

    const remaining = Number(balance / windowMs);
    const deficit = capacity - balance;
    const ticks = (deficit + limit - 1n) / limit;
    const resetAt = Number(BigInt(t) + ticks);
    return makeDecision(allowed, remaining, resetAt);
  }

  async reset(key) {
    assertKey(key);
    this.store.delete(key);
  }
}
