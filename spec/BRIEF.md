# BRIEF 002 — limitkit
**Source track:** 2026 hackathon shape — reliability/observability agent tooling. Industry equivalent: API gateway rate limiting; interview-standard systems problem.

## Problem
Everyone implements a rate limiter; almost nobody proves it is correct under concurrency. Sliding windows over-count at the boundary, token buckets drift when the clock is injected wrong, and fixed windows allow a 2x burst across the boundary. This delivers three algorithms behind one contract plus a conformance suite that is the actual product.

## Deliverable
A zero-dependency Node.js (>=22, ESM) package exposing a `Limiter` interface and three implementations — `TokenBucket`, `SlidingWindow`, `FixedWindow` — plus an Express-compatible middleware adapter.

## Contract (all three must obey it)
```
await limiter.acquire(key, cost=1) -> { allowed: bool, remaining: number, resetAt: number }
await limiter.reset(key)
```
Clock MUST be injectable (`now()` function) so every test is deterministic.

## Conformance suite (the hard part)
One battery of tests imported and run against all three implementations:
- never allows more than `limit` requests in any window of length `windowMs`, checked by a sliding scan of the decision log
- `remaining` is monotonically consistent with allowed decisions
- concurrency: 200 parallel `acquire(key)` calls on a limiter with limit=25 -> exactly 25 allowed, no lost updates, no duplicate counters
- boundary test: fixed window must be documented and demonstrated to allow a burst; the test asserts the *documented* behaviour per algorithm (fail loudly if a "bursting" limiter silently behaves otherwise)
- reset(key) restores full capacity and does not affect other keys
- cost > 1 is accounted correctly and a cost larger than the remaining budget is rejected without partial consumption
- **meta-test: a deliberately broken `OffByOneLimiter` fixture MUST fail the conformance suite.** If the suite passes the broken limiter, the suite is worthless and the build fails.

## Constraints
Node 22+, ESM, `node:test` + `node:assert`, zero runtime dependencies. Middleware keeps an in-memory store and documents its distributed-system limitations explicitly.

## Definition of done
`node --test` green with >= 30 assertions, README has a table of which algorithm fits which use case and states that the in-memory store is single-process only, `SPEC_COMPLIANCE.md` honest.
