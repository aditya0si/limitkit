# limitkit

`limitkit` is a zero-dependency, in-memory rate limiter for Node.js. It ships
three algorithms behind one asynchronous contract, an Express-compatible
middleware adapter, and a shared conformance battery that proves the guarantees
and documents the intentional differences between the algorithms.

## Requirements

- Node.js `>=22.0.0`
- ESM (the package is `"type": "module"` and has no CommonJS entry point)
- No runtime dependencies, no build step, no generated lockfile, no CLI

There is no installation step beyond making the package importable. From a
checkout, tests run with Node's bundled test runner:

```sh
node --test
```

## API

```js
import {
  TokenBucket,
  SlidingWindow,
  FixedWindow,
  createRateLimitMiddleware,
} from "limitkit";

const limiter = new SlidingWindow({ limit: 4, windowMs: 8000 });
const decision = await limiter.acquire("client-key", 1);
// { allowed: true, remaining: 3, resetAt: 8000 }

await limiter.reset("client-key");
```

### `new Limiter({ limit, windowMs, now? })`

- `limit` — positive safe integer, the maximum weight admitted per window.
- `windowMs` — positive safe integer, the window length in milliseconds.
- `now` — optional clock callback. Omitted or `undefined` uses
  `() => Date.now()`. Every test in this package injects a clock, so no test
  reads wall time or sleeps.

### `await limiter.acquire(key, cost = 1)`

`key` is a non-empty string matched exactly and case-sensitively. `cost` is a
positive safe integer defaulting to `1`. The returned object is a new plain
object with exactly `allowed`, `remaining`, `resetAt`, in that insertion order:

- `allowed` — whether this acquisition consumed capacity.
- `remaining` — the whole immediately spendable capacity **after** the decision.
- `resetAt` — the earliest clock time at which capacity would be full if there
  were no further calls or resets. It equals the sampled time when capacity is
  already full.

A denial still applies time-based replenishment or expiry, but it consumes no
capacity. A cost above `limit` or above the current capacity is rejected with no
partial consumption.

### `await limiter.reset(key)`

Deletes only the named key's state and resolves to `undefined`, including for a
key that does not exist. It does not read the clock or reset the instance clock
high-water mark.

## Middleware

`createRateLimitMiddleware(limiter)` adapts any `Limiter` to the Express
`(req, res, next)` convention. It awaits `limiter.acquire(req.ip, 1)` with the
limiter as receiver.

- Allow: calls `next()` once and does not touch the response.
- Deny: calls `res.status(429).json({ error: "rate_limit_exceeded", remaining,
  resetAt })` once, in that field order, and does not call `next()`.
- Failure: forwards an `Error` unchanged, wraps a non-`Error` as an `Error`
  with message `rate limit middleware failed` and the caught value as `cause`,
  then calls `next(error)` once without writing a response.

```js
import express from "express"; // supplied by your application
import { FixedWindow, createRateLimitMiddleware } from "limitkit";

const app = express();
app.set("trust proxy", 1); // the application owns req.ip semantics
app.use(createRateLimitMiddleware(new FixedWindow({ limit: 100, windowMs: 60000 })));
```

The adapter has no second store. It uses the supplied limiter's in-memory map.
Your application owns the Express `trust proxy` setting that determines
`req.ip`.

## Algorithm selection

| Algorithm | Intended use | Boundary and burst trade-off |
|---|---|---|
| `SlidingWindow` | Strictest rolling cap; per-request budgets where a request must never see more than `limit` units in any trailing `windowMs`. | No burst beyond `limit`. A weighted event log is kept per key; weight in `(t - windowMs, t]` never exceeds `limit`. |
| `FixedWindow` | Cheap, predictable reset cadence (for example per-minute quotas). | Intentionally bursts: adjacent epoch buckets can admit up to `2 * limit` units in a rolling interval of length `windowMs` when `windowMs >= 2`. Demonstrated in the conformance battery. |
| `TokenBucket` | Smooth sustained throughput with a bounded initial burst allowance. | Intentionally bursts: a fresh bucket starts full at `limit * windowMs` quanta, and refills at `limit` quanta per millisecond. Demonstrated in the conformance battery. |

The same weighted rolling scan runs against all three profiles with different
bounds. Only `SlidingWindow` guarantees the brief's universal rolling cap of
`limit`; `FixedWindow` and `TokenBucket` are burst-capable by design, and their
bursts are documented and demonstrated rather than suppressed.

## Worked example

```js
import { SlidingWindow } from "limitkit";

let time = 0;
const limiter = new SlidingWindow({ limit: 2, windowMs: 10, now: () => time });

console.log(await limiter.acquire("a")); // { allowed: true, remaining: 1, resetAt: 10 }
console.log(await limiter.acquire("a")); // { allowed: true, remaining: 0, resetAt: 10 }
console.log(await limiter.acquire("a")); // { allowed: false, remaining: 0, resetAt: 10 }

time = 10; // entries with timestamp <= t - windowMs expire
console.log(await limiter.acquire("a")); // { allowed: true, remaining: 1, resetAt: 20 }
console.log(await limiter.acquire("b")); // { allowed: true, remaining: 1, resetAt: 20 }
```

## Limitations

- The store is **single-process only**. Maps live in one limiter instance in one
  Node.js process.
- There is no cross-worker or cross-process coordination, so separate workers,
  clusters, or hosts do not share counters.
- There is no persistence; restarting the process loses all state.
- There is no background sweeping or timer. Expiry is computed lazily when a key
  is next used, and `reset` explicitly removes a key.
- There is no cap on the number of distinct keys; unbounded key cardinality grows
  memory until keys are reset or the process exits.
- Clock injection is required for determinism. A clock callback must not call
  back into the same limiter; configuration proxies and throwing accessors are
  not supported.
- `limitkit` provides no CLI, executable, flags, process exits, or command
  output. Verification is `node --test` from the repository root.

## License

MIT.

## Provenance

Built by an AI delivery pipeline: the specification, checklist and builder reference in
`spec/` were written by **gpt-6.2-sol** (ChatGPT seat, Codex Responses transport); the
implementation was written by **deepseek-v4.1-flash** running on OpenCode Go; the code was
graded by **gemini-4-hydrogen-high** through the Antigravity CLI, and every test count in
this README was produced by an independent gatekeeper run, not by the builder's own report.
Review findings that were verified false are recorded rather than silently dropped.
