import assert from "node:assert/strict";
import { MAX, makeClock } from "./fixtures.js";

const T = (remaining, resetAt) => ({ allowed: true, remaining, resetAt });
const F = (remaining, resetAt) => ({ allowed: false, remaining, resetAt });

function makeLimiter(descriptor, limit, windowMs) {
  const clock = makeClock(0);
  const limiter = descriptor.create({ limit, windowMs, now: clock.now });
  return { limiter, clock };
}

async function offerAll(limiter, clock, offers) {
  const decisions = [];
  for (const [time, cost] of offers) {
    clock.set(time);
    decisions.push(await limiter.acquire("k", cost));
  }
  return decisions;
}

export const cases = [
  {
    name: "enforces its capacity envelope",
    async run(descriptor) {
      const limit = 4;
      const windowMs = 8;
      const { limiter, clock } = makeLimiter(descriptor, limit, windowMs);
      const offers = [
        [0, 1],
        [0, 1],
        [0, 1],
        [0, 1],
        [0, 1],
        [1, 2],
        [6, 1],
        [7, 2],
        [8, 4],
        [8, 1],
        [9, 2],
        [15, 3],
        [16, 4],
        [16, 1],
      ];
      const log = [];
      for (const [time, cost] of offers) {
        clock.set(time);
        const decision = await limiter.acquire("k", cost);
        log.push({ time, cost, allowed: decision.allowed });
      }

      const times = [...new Set(log.map((entry) => entry.time))].sort(
        (a, b) => a - b,
      );
      for (const t of times) {
        const inWindow = log.filter(
          (entry) =>
            entry.allowed && entry.time > t - windowMs && entry.time <= t,
        );
        const weight = inWindow.reduce(
          (sum, entry) => sum + BigInt(entry.cost),
          0n,
        );
        let bound;
        if (descriptor.profile === "sliding") {
          bound = BigInt(limit);
        } else if (descriptor.profile === "fixed") {
          bound = BigInt(2 * limit);
        } else if (inWindow.length === 0) {
          bound = 0n;
        } else {
          const first = inWindow[0].time;
          const last = inWindow[inWindow.length - 1].time;
          bound =
            BigInt(limit) +
            (BigInt(limit) * BigInt(last - first)) / BigInt(windowMs);
        }
        assert.ok(weight <= bound, "rolling envelope at " + t);
      }

      if (descriptor.profile === "fixed") {
        const buckets = new Map();
        for (const entry of log) {
          if (!entry.allowed) {
            continue;
          }
          const bucket = Number(BigInt(entry.time) / BigInt(windowMs));
          buckets.set(
            bucket,
            (buckets.get(bucket) ?? 0n) + BigInt(entry.cost),
          );
        }
        for (const [bucket, weight] of buckets) {
          assert.ok(weight <= BigInt(limit), "aligned bucket at " + bucket);
        }
      }
    },
  },
  {
    name: "settles parallel calls in invocation order",
    async run(descriptor) {
      const limit = 25;
      const windowMs = 8;
      const { limiter } = makeLimiter(descriptor, limit, windowMs);
      const promises = [];
      for (let i = 0; i < 200; i += 1) {
        promises.push(limiter.acquire("k"));
      }
      const decisions = await Promise.all(promises);
      const allowedCount = decisions.filter((entry) => entry.allowed).length;
      if (allowedCount !== 25) {
        throw new assert.AssertionError({
          message: "parallel allowed count",
          actual: allowedCount,
          expected: 25,
          operator: "===",
        });
      }

      const expected = [];
      for (let i = 0; i < 200; i += 1) {
        const allowed = i < limit;
        const remaining = Math.max(limit - 1 - i, 0);
        let resetAt;
        if (descriptor.profile === "token") {
          resetAt = Math.ceil((Math.min(i + 1, limit) * windowMs) / limit);
        } else {
          resetAt = windowMs;
        }
        expected.push({ allowed, remaining, resetAt });
      }
      assert.deepStrictEqual(decisions, expected);
    },
  },
  {
    name: "reports remaining after weighted decisions",
    async run(descriptor) {
      const { limiter } = makeLimiter(descriptor, 4, 8);
      const decisions = [];
      for (const cost of [2, 3, 1, 1, 1]) {
        decisions.push(await limiter.acquire("k", cost));
      }
      const expected =
        descriptor.profile === "token"
          ? [T(2, 4), F(2, 4), T(1, 6), T(0, 8), F(0, 8)]
          : [T(2, 8), F(2, 8), T(1, 8), T(0, 8), F(0, 8)];
      assert.deepStrictEqual(decisions, expected);
    },
  },
  {
    name: "rejects oversized costs without consumption",
    async run(descriptor) {
      const { limiter } = makeLimiter(descriptor, 4, 8);
      const decisions = [];
      for (const cost of [5, 4]) {
        decisions.push(await limiter.acquire("k", cost));
      }
      assert.deepStrictEqual(decisions, [F(4, 0), T(0, 8)]);
    },
  },
  {
    name: "demonstrates the documented boundary",
    async run(descriptor) {
      const { limiter, clock } = makeLimiter(descriptor, 4, 8);
      const log = [];

      clock.set(6);
      const atSix = await limiter.acquire("k", 4);
      log.push({ time: 6, cost: 4, allowed: atSix.allowed });
      assert.deepStrictEqual(
        atSix,
        descriptor.profile === "fixed" ? T(0, 8) : T(0, 14),
      );

      const atEight = [];
      for (let i = 0; i < 4; i += 1) {
        clock.set(8);
        const decision = await limiter.acquire("k", 1);
        atEight.push(decision);
        log.push({ time: 8, cost: 1, allowed: decision.allowed });
      }

      let expectedAtEight;
      if (descriptor.profile === "sliding") {
        expectedAtEight = [F(0, 14), F(0, 14), F(0, 14), F(0, 14)];
      } else if (descriptor.profile === "fixed") {
        expectedAtEight = [T(3, 16), T(2, 16), T(1, 16), T(0, 16)];
      } else {
        expectedAtEight = [T(0, 16), F(0, 16), F(0, 16), F(0, 16)];
      }
      assert.deepStrictEqual(atEight, expectedAtEight);

      const admitted = log
        .filter((entry) => entry.allowed && entry.time > 0 && entry.time <= 8)
        .reduce((sum, entry) => sum + BigInt(entry.cost), 0n);
      const expectedAdmitted =
        descriptor.profile === "sliding"
          ? 4n
          : descriptor.profile === "fixed"
            ? 8n
            : 5n;
      assert.equal(admitted, expectedAdmitted, "admitted weight in (0,8]");
    },
  },
  {
    name: "restores capacity across exact time boundaries",
    async run(descriptor) {
      const { limiter, clock } = makeLimiter(descriptor, 4, 8);
      const decisions = await offerAll(limiter, clock, [
        [0, 4],
        [1, 1],
        [2, 1],
        [7, 4],
        [8, 4],
        [10, 4],
      ]);
      const expected =
        descriptor.profile === "token"
          ? [T(0, 8), F(0, 8), T(0, 10), F(2, 10), F(3, 10), T(0, 18)]
          : [T(0, 8), F(0, 8), F(0, 8), F(0, 8), T(0, 16), F(0, 16)];
      assert.deepStrictEqual(decisions, expected);
    },
  },
  {
    name: "expires old sliding entries without expiring younger ones",
    async run(descriptor) {
      const { limiter, clock } = makeLimiter(descriptor, 4, 8);
      const decisions = await offerAll(limiter, clock, [
        [0, 2],
        [1, 2],
        [8, 3],
        [9, 2],
      ]);
      let expected;
      if (descriptor.profile === "sliding") {
        expected = [T(2, 8), T(0, 9), F(2, 9), T(2, 17)];
      } else if (descriptor.profile === "fixed") {
        expected = [T(2, 8), T(0, 8), T(1, 16), F(1, 16)];
      } else {
        expected = [T(2, 4), T(0, 8), T(1, 14), F(1, 14)];
      }
      assert.deepStrictEqual(decisions, expected);
    },
  },
  {
    name: "resets only the named key",
    async run(descriptor) {
      const { limiter, clock } = makeLimiter(descriptor, 4, 8);
      assert.deepStrictEqual(await limiter.acquire("k", 4), T(0, 8));
      assert.deepStrictEqual(await limiter.acquire("other", 4), T(0, 8));
      assert.equal(await limiter.reset("k"), undefined);
      assert.equal(await limiter.reset("k"), undefined);
      assert.equal(await limiter.reset("missing"), undefined);
      assert.equal(clock.reads(), 2);
      assert.deepStrictEqual(await limiter.acquire("other"), F(0, 8));
      assert.deepStrictEqual(await limiter.acquire("k", 4), T(0, 8));
    },
  },
  {
    name: "orders reset among unawaited calls",
    async run(descriptor) {
      const { limiter } = makeLimiter(descriptor, 1, 8);
      const first = limiter.acquire("k");
      const second = limiter.reset("k");
      const third = limiter.acquire("k");
      const fourth = limiter.acquire("k");
      const results = await Promise.all([first, second, third, fourth]);
      assert.deepStrictEqual(results, [T(0, 8), undefined, T(0, 8), F(0, 8)]);
    },
  },
  {
    name: "keeps exact arithmetic near the safe-time limit",
    async run(descriptor) {
      const limit = 4;
      const windowMs = 8;
      const t = MAX - windowMs;
      const { limiter, clock } = makeLimiter(descriptor, limit, windowMs);
      clock.set(t);
      const decision = await limiter.acquire("k");
      let resetAt;
      if (descriptor.profile === "sliding") {
        resetAt = t + windowMs;
      } else if (descriptor.profile === "fixed") {
        resetAt = t + 1;
      } else {
        resetAt = t + 2;
      }
      assert.deepStrictEqual(decision, T(3, resetAt));
    },
  },
  {
    name: "keeps large weighted arithmetic exact",
    async run(descriptor) {
      const limit = MAX - 1;
      const windowMs = 8;
      const { limiter, clock } = makeLimiter(descriptor, limit, windowMs);
      clock.set(0);
      assert.deepStrictEqual(await limiter.acquire("k", MAX - 2), T(1, 8));
      clock.set(7);
      const second = await limiter.acquire("k", 7881299347898368);
      assert.deepStrictEqual(
        second,
        descriptor.profile === "token"
          ? F(7881299347898367, 8)
          : F(1, 8),
      );
    },
  },
];
