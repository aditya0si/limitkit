import test from "node:test";
import assert from "node:assert/strict";
import { FixedWindow, createRateLimitMiddleware } from "limitkit";
import { makeClock, makeExchange } from "../test-support/fixtures.js";

const factoryError = (error) =>
  error instanceof TypeError &&
  error.message === "limiter must provide acquire and reset methods";

test("validates the middleware factory", () => {
  assert.throws(() => createRateLimitMiddleware(null), factoryError);
  assert.throws(() => createRateLimitMiddleware({}), factoryError);
  assert.throws(
    () => createRateLimitMiddleware({ acquire: async () => ({}) }),
    factoryError,
  );
});

test("calls next without writing a response on allow", async () => {
  const clock = makeClock(0);
  const limiter = new FixedWindow({
    limit: 1,
    windowMs: 8,
    now: clock.now,
  });
  const middleware = createRateLimitMiddleware(limiter);
  const exchange = makeExchange("client");

  const result = await middleware(exchange.req, exchange.res, exchange.next);
  assert.equal(result, undefined);
  assert.deepStrictEqual(exchange.events, [["next"]]);
});

test("sends one 429 and isolates IP keys", async () => {
  const clock = makeClock(0);
  const limiter = new FixedWindow({
    limit: 1,
    windowMs: 8,
    now: clock.now,
  });
  const middleware = createRateLimitMiddleware(limiter);

  const first = makeExchange("client");
  await middleware(first.req, first.res, first.next);

  const second = makeExchange("client");
  await middleware(second.req, second.res, second.next);

  const third = makeExchange("other");
  await middleware(third.req, third.res, third.next);

  assert.deepStrictEqual(first.events, [["next"]]);
  assert.deepStrictEqual(second.events, [
    ["status", 429],
    [
      "json",
      { error: "rate_limit_exceeded", remaining: 0, resetAt: 8 },
    ],
  ]);
  assert.deepStrictEqual(third.events, [["next"]]);
  assert.deepStrictEqual(Object.keys(second.events[1][1]), [
    "error",
    "remaining",
    "resetAt",
  ]);
});

test("forwards acquisition failures without writing a response", async () => {
  const sentinel = new Error("sentinel");
  const rejecting = createRateLimitMiddleware({
    async acquire() {
      throw sentinel;
    },
    async reset() {},
  });
  const rejectingExchange = makeExchange("client");
  await rejecting(
    rejectingExchange.req,
    rejectingExchange.res,
    rejectingExchange.next,
  );
  assert.equal(rejectingExchange.events.length, 1);
  assert.equal(rejectingExchange.events[0].length, 2);
  assert.equal(rejectingExchange.events[0][0], "next");
  assert.equal(rejectingExchange.events[0][1], sentinel);

  const throwing = createRateLimitMiddleware({
    acquire() {
      throw "failure";
    },
    async reset() {},
  });
  const throwingExchange = makeExchange("client");
  await throwing(
    throwingExchange.req,
    throwingExchange.res,
    throwingExchange.next,
  );
  assert.equal(throwingExchange.events.length, 1);
  assert.equal(throwingExchange.events[0].length, 2);
  assert.equal(throwingExchange.events[0][0], "next");
  const forwarded = throwingExchange.events[0][1];
  assert.ok(forwarded instanceof Error);
  assert.equal(forwarded.message, "rate limit middleware failed");
  assert.equal(forwarded.cause, "failure");
});
