import test from "node:test";
import assert from "node:assert/strict";
import * as limitkit from "limitkit";
import { MAX, makeClock } from "../test-support/fixtures.js";

const classes = [
  ["FixedWindow", limitkit.FixedWindow],
  ["SlidingWindow", limitkit.SlidingWindow],
  ["TokenBucket", limitkit.TokenBucket],
];

test("exports only the documented runtime names", () => {
  assert.deepStrictEqual(Object.keys(limitkit).sort(), [
    "FixedWindow",
    "SlidingWindow",
    "TokenBucket",
    "createRateLimitMiddleware",
  ]);
  for (const value of Object.values(limitkit)) {
    assert.equal(typeof value, "function");
  }
});

test("validates constructor arguments", () => {
  for (const [, Ctor] of classes) {
    for (const bad of [undefined, null, []]) {
      assert.throws(
        () => new Ctor(bad),
        (error) =>
          error instanceof TypeError &&
          error.message === "options must be an object",
      );
    }

    const valid = { limit: 4, windowMs: 8, now: () => 0 };
    for (const bad of [
      undefined,
      0,
      -1,
      0.5,
      NaN,
      Infinity,
      MAX + 1,
      "1",
    ]) {
      assert.throws(
        () => new Ctor({ ...valid, limit: bad }),
        (error) =>
          error instanceof RangeError &&
          error.message === "limit must be a positive safe integer",
      );
      assert.throws(
        () => new Ctor({ ...valid, windowMs: bad }),
        (error) =>
          error instanceof RangeError &&
          error.message === "windowMs must be a positive safe integer",
      );
    }

    assert.throws(
      () => new Ctor({ ...valid, now: null }),
      (error) =>
        error instanceof TypeError && error.message === "now must be a function",
    );

    assert.doesNotThrow(() => new Ctor({ limit: 4, windowMs: 8 }));
  }
});

test("validates acquire and reset arguments before reading the clock", async () => {
  for (const [, Ctor] of classes) {
    const clock = makeClock(0);
    const limiter = new Ctor({ limit: 4, windowMs: 8, now: clock.now });

    const keyError = (error) =>
      error instanceof TypeError &&
      error.message === "key must be a non-empty string";
    for (const badKey of ["", 1, null, undefined]) {
      await assert.rejects(limiter.acquire(badKey), keyError);
      await assert.rejects(limiter.reset(badKey), keyError);
    }
    await assert.rejects(limiter.acquire("", 0), keyError);

    const costError = (error) =>
      error instanceof RangeError &&
      error.message === "cost must be a positive safe integer";
    for (const badCost of [0, -1, 0.5, NaN, Infinity, MAX + 1, "1", null]) {
      await assert.rejects(limiter.acquire("k", badCost), costError);
    }
    assert.equal(clock.reads(), 0);

    const decision = await limiter.acquire("k", undefined);
    const expectedResetAt = Ctor === limitkit.TokenBucket ? 2 : 8;
    assert.deepStrictEqual(decision, {
      allowed: true,
      remaining: 3,
      resetAt: expectedResetAt,
    });
    assert.deepStrictEqual(Object.keys(decision), [
      "allowed",
      "remaining",
      "resetAt",
    ]);
    assert.equal(clock.reads(), 1);
  }
});

test("rejects invalid or regressing clock readings without mutating state", async () => {
  const invalidClock = (error) =>
    error instanceof RangeError &&
    error.message ===
      "now() must return a safe integer from 0 through MAX_SAFE_INTEGER - windowMs";
  const regression = (error) =>
    error instanceof RangeError &&
    error.message === "now() must not move backwards";

  for (const [, Ctor] of classes) {
    const clock = makeClock(4);
    const limiter = new Ctor({ limit: 4, windowMs: 8, now: clock.now });

    const first = await limiter.acquire("k", 1);
    assert.equal(first.allowed, true);
    assert.equal(first.remaining, 3);
    assert.equal(clock.reads(), 1);

    assert.equal(await limiter.reset("missing"), undefined);
    assert.equal(clock.reads(), 1);

    clock.set(3);
    await assert.rejects(limiter.acquire("other", 1), regression);

    for (const bad of [-1, 0.5, NaN, Infinity, "4", MAX - 7]) {
      clock.set(bad);
      await assert.rejects(limiter.acquire("k", 1), invalidClock);
    }

    const sentinel = new Error("sentinel");
    clock.setThrow(sentinel);
    await assert.rejects(
      limiter.acquire("k", 1),
      (error) =>
        error instanceof Error &&
        error.constructor === Error &&
        error.message === "now() threw" &&
        error.cause === sentinel,
    );

    clock.set(4);
    const consumed = await limiter.acquire("k", 3);
    const rejected = await limiter.acquire("k", 1);
    assert.deepStrictEqual(
      [
        { allowed: consumed.allowed, remaining: consumed.remaining },
        { allowed: rejected.allowed, remaining: rejected.remaining },
      ],
      [
        { allowed: true, remaining: 0 },
        { allowed: false, remaining: 0 },
      ],
    );
    assert.equal(clock.reads(), 11);
  }
});
