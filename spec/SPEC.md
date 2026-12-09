# limitkit — Architecture specification

## Problem and thesis

Rate limiters are easy to implement and easy to get wrong: concurrent calls can admit too much traffic, boundary arithmetic can count a request twice, and clock handling can make tests unreliable. limitkit ships three in-memory algorithms behind one asynchronous interface, an Express-compatible adapter, and a shared conformance suite that checks both the guarantees and the intentional differences of each algorithm.

**Design thesis:** Make each acquisition a synchronous state transaction behind a Promise API, and use one clock-driven test battery to verify each algorithm’s actual guarantees.

## Scope decision: the rolling-window requirement

The brief’s universal rolling cap conflicts with its required fixed-window burst. A standard token bucket also permits bursts that exceed that cap. This specification preserves all three named algorithms rather than silently changing two of them. The same weighted rolling scan runs against all three, with the bounds specified below. `SPEC_COMPLIANCE.md` must mark the universal rolling cap **not met**: it is guaranteed by `SlidingWindow` only. Neither a burst witness nor a test of a weaker bound counts as satisfying the universal cap.

## Package layout

These are the complete implementation deliverables. The three architect documents are inputs to the build, not package modules.

| File | Responsibility |
|---|---|
| `package.json` | Name `limitkit`, version `0.1.0`, ESM, Node engine `>=22`, root runtime and type exports, no dependency declarations. |
| `src/index.js` | Export exactly the three limiter classes and the middleware factory. |
| `src/index.d.ts` | Publish the exact public signatures and structural `Limiter` interface below. |
| `src/contract.js` | Share option, argument and clock validation and decision construction across limiters. |
| `src/token-bucket.js` | Implement the per-key token bucket. |
| `src/sliding-window.js` | Implement the per-key weighted event window. |
| `src/fixed-window.js` | Implement the per-key epoch-aligned counter. |
| `src/middleware.js` | Adapt a `Limiter` to the Express request/response/next convention. |
| `test/api.test.js` | Test package exports, argument validation and clock failures. |
| `test/conformance.test.js` | Register the same conformance cases against all three algorithms. |
| `test/middleware.test.js` | Test the adapter against structural Express doubles. |
| `test/meta.test.js` | Prove the unmodified battery rejects the deliberately broken limiter. |
| `test-support/conformance.js` | Hold the reusable ordered conformance case list and its assertions. |
| `test-support/fixtures.js` | Supply limiter descriptors, a controllable clock and an Express exchange recorder. |
| `test-support/off-by-one-limiter.js` | Supply the deliberately broken fixture; never export it from the package root. |
| `README.md` | Document installation requirements, API, middleware, algorithm selection and deployment limitations. |
| `SPEC_COMPLIANCE.md` | Map each brief requirement to its status and concrete evidence; disclose the rolling-cap exception. |

Set `"type": "module"` and `"engines": {"node": ">=22"}`. Advertise `"types": "./src/index.d.ts"` at the top level. The sole `exports` entry is `"."`, with `"types": "./src/index.d.ts"` before `"import": "./src/index.js"`. No CommonJS entry point, `bin`, subpath exports, dependencies, or build step.

## Public interfaces

The declaration surface is:

```ts
export interface Decision {
  allowed: boolean;
  remaining: number;
  resetAt: number;
}

export interface Limiter {
  acquire(key: string, cost?: number): Promise<Decision>;
  reset(key: string): Promise<void>;
}

export interface LimiterOptions {
  limit: number;
  windowMs: number;
  now?: () => number;
}

export class TokenBucket implements Limiter {
  constructor(options: LimiterOptions);
  acquire(key: string, cost?: number): Promise<Decision>;
  reset(key: string): Promise<void>;
}

export class SlidingWindow implements Limiter {
  constructor(options: LimiterOptions);
  acquire(key: string, cost?: number): Promise<Decision>;
  reset(key: string): Promise<void>;
}

export class FixedWindow implements Limiter {
  constructor(options: LimiterOptions);
  acquire(key: string, cost?: number): Promise<Decision>;
  reset(key: string): Promise<void>;
}

export interface RateLimitRequest {
  ip: string;
}

export interface RateLimitResponse {
  status(code: number): RateLimitResponse;
  json(body: { error: "rate_limit_exceeded"; remaining: number; resetAt: number }): unknown;
}

export type Next = (error?: Error) => void;
export type Middleware = (req: RateLimitRequest, res: RateLimitResponse, next: Next) => Promise<void>;

export function createRateLimitMiddleware(limiter: Limiter): Middleware;
```

`Limiter` and the other types are type-only. Constructor options must be a non-null, non-array object; read `limit`, `windowMs`, then `now`, once each. Ignore other properties. `limit`, `windowMs`, and `cost` must be positive safe integers. Omitted or `undefined` `now` uses `() => Date.now()`; omitted or `undefined` `cost` means `1`. Keys are nonempty strings, matched exactly and case-sensitively, with no trimming or coercion. The contract covers ordinary data records and callbacks; configuration proxies and throwing accessors are not supported. A clock callback must not call back into the same limiter.

`acquire` returns a new plain object with exactly `allowed`, `remaining`, `resetAt`, in that insertion order. `remaining` is the whole immediately spendable capacity **after** the decision. `resetAt` is the earliest clock time at which capacity would be full if there were no further calls or resets. It equals the sampled time when capacity is already full. A valid cost above `limit`, or above current capacity, returns a denial without consuming any capacity. Replenishment or expiry due to time still applies on a denial.

`reset` deletes only the named key’s state, resolves to `undefined` even for a missing key, does not read the clock, and does not change the instance’s clock high-water mark.

### Middleware

The factory accepts a non-null, non-array limiter object with callable `acquire` and `reset` methods. Each invocation awaits `limiter.acquire(req.ip, 1)` with `limiter` as the receiver. On allow, call `next()` once and do not touch the response. On deny, call `res.status(429).json({ error: "rate_limit_exceeded", remaining, resetAt })` once, with fields in that order; do not call `next()` and do not set headers. On an error while reading the request, acquiring, or writing the denial, call `next(error)` once, preserving an `Error` or wrapping a non-`Error` as specified below. Call `next` outside the catch scope; if it throws, reject with its exception and do not call it again.

The adapter adds no second store: it uses the supplied limiter’s in-memory map. The app owns the Express `trust proxy` setting that determines `req.ip`. Maps are local to one limiter instance in one process. There is no cross-worker coordination, persistence, background sweeping, or cap on distinct keys; `reset` explicitly removes a key.

## CLI and exit contract

There is **no product CLI**: no executable, flags, positional arguments, process exits, or command output are provided by limitkit. Library imports and methods do not write to stdout or stderr.

The supported verification command is `node --test` from the repository root, requiring no install or build. `--test` is Node’s flag, not a limitkit option. With the default Node reporter, the runner writes test results, assertion diagnostics, and the summary to stdout; Node may emit its own process diagnostics to stderr. Tests do not write separate application output. Exit `0` means all tests passed, including the negative control; exit `1` means a test failed. Node startup errors, signals, and other host-level exits are outside the package contract.

## Error taxonomy

Use the exact messages below, without interpolating input. Validate constructor fields in the order documented above. Validate `key`, then `cost`, before reading the clock.

| Condition | Class and exact message | Delivery |
|---|---|---|
| Invalid options object | `TypeError`: `options must be an object` | Constructor throws. |
| Invalid `limit` | `RangeError`: `limit must be a positive safe integer` | Constructor throws. |
| Invalid `windowMs` | `RangeError`: `windowMs must be a positive safe integer` | Constructor throws. |
| Defined `now` is not callable | `TypeError`: `now must be a function` | Constructor throws. |
| Invalid key | `TypeError`: `key must be a non-empty string` | `acquire` or `reset` rejects. |
| Invalid cost | `RangeError`: `cost must be a positive safe integer` | `acquire` rejects. |
| Clock callback throws | `Error`: `now() threw`; preserve thrown value as `cause` | `acquire` rejects. |
| Invalid clock result | `RangeError`: `now() must return a safe integer from 0 through MAX_SAFE_INTEGER - windowMs` | `acquire` rejects. |
| Valid clock result below high-water mark | `RangeError`: `now() must not move backwards` | `acquire` rejects. |
| Invalid middleware limiter | `TypeError`: `limiter must provide acquire and reset methods` | Factory throws. |
| Middleware catches a non-`Error` | `Error`: `rate limit middleware failed`; preserve caught value as `cause` | Forward to `next`. |

Ordinary denials are not errors. No class has a library exit code. An unexpected error or wrong error shape in a test is a test failure and maps to runner exit `1`; an expected rejection asserted by a passing test does not.

## Time, concurrency, and numeric rules

- Let `L = limit`, `W = windowMs`, and `M = Number.MAX_SAFE_INTEGER`. Sample `now()` exactly once per acquisition with valid arguments, with no receiver. Require a safe integer `t` with `0 <= t <= M-W`; treat `-0` as `0`. Compare with the last successful sample for this instance, including samples from denied acquisitions and different keys. Equal samples are valid. An invalid or throwing sample changes neither the high-water mark nor key state.
- Implement `acquire` and `reset` as async methods with **no suspension or deferred state work**. Validate, read, decide, and commit before returning the Promise. Requests issued without awaiting are processed in invocation order; equal timestamps use that same order. This is a single-process guarantee, not shared-memory or distributed atomicity.
- Use exact integer arithmetic. Use `BigInt` for token quanta, time/capacity products and divisions, and weighted test sums. Sliding/fixed counters may be numbers if they never exceed `L`; compare a cost to the available balance before adding it. Convert public values to numbers only after they are known to be safe integers. No float tolerance is permitted.
- Tests never sleep, read wall time, or depend on runner output order. Compare parallel decisions in input order using `Promise.all`; decision fields use the insertion order above.

## Algorithms

**SlidingWindow.** For each key store a FIFO of accepted `(timestamp, cost)` entries and their total cost. At `t`, remove entries with `timestamp <= t-W`, subtracting their full weight. The active interval is `(t-W, t]`. Admit iff `cost <= L-total`, then append and add. A denial adds nothing. Return `remaining = L-total`. If the queue is empty, `resetAt = t`; otherwise use `newestTimestamp + W`. Entries at one timestamp retain invocation order and all expire at the same time.

**FixedWindow.** Compute `bucket = floor(t/W)` by integer division. A bucket spans `[bucket*W, (bucket+1)*W)`; a call at an exact boundary is in the new bucket. For that key, start the current bucket at spent `0` if the stored bucket differs or is missing. Admit iff `cost <= L-spent`, then add; a denial adds nothing. Return `remaining = L-spent`. If spent is zero, `resetAt = t`; otherwise use `(bucket+1)*W`. Adjacent buckets may admit `2L` units in a rolling interval of length `W` when `W >= 2`.

**TokenBucket.** For each key store integer quanta `B` and the last sample time `s` for that key. Capacity is `C = L*W`; a new key starts with `B = C` and `s = t`. Refill to `min(C, B+(t-s)*L)`. Set `s = t` on every valid acquisition. Admit iff `cost*W <= B`, then subtract `cost*W`; a denial subtracts nothing. Return `remaining = floor(B/W)` and `resetAt = t + ceil((C-B)/L)`. Compute ceiling division of nonnegative `x` by positive `y` as `(x+y-1)/y` using integer division. Retain fractional-token credit as quanta across calls; never round it down internally.

### Conformance bounds

For each distinct logged offer time `t`, scan all allowed log entries in `(t-W,t]`, counting their costs, including all ties. Checking offer times is sufficient: rolling weight cannot increase between offers.

| Profile | Required bound |
|---|---|
| `sliding` | Rolling weight is at most `L`. |
| `fixed` | Rolling weight is at most `2L`, and every epoch-aligned bucket independently admits at most `L`. |
| `token` | Empty scans weigh zero. Otherwise, with first and last accepted timestamps `a` and `b` in the scan, weight is at most `L + floor(L*(b-a)/W)`. The bucket can start with at most `L` tokens and can refill only over `b-a`. |

The scan is necessary but not sufficient: the shared battery also checks exact decisions, including a witness that must burst for the fixed and token profiles.
