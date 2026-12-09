# limitkit — Specification compliance

All commands are run from the delivery root (`deliveries/limitkit`).
Node version used: `v26.13.1` (satisfies `>=22`).

## Acceptance checklist

| # | Item | Status | Evidence (command) |
|---|---|---|---|
| 1 | Root export is exactly `FixedWindow`, `SlidingWindow`, `TokenBucket`, `createRateLimitMiddleware` | PASS | `node --test test/api.test.js` → `exports only the documented runtime names` |
| 2 | `package.json` / `src/index.d.ts` match SPEC (types, ESM, Node `>=22`, no deps/bin) | PASS | `cat package.json src/index.d.ts` |
| 3 | Middleware allows, denies with documented 429, isolates `req.ip` keys | PASS | `node --test test/middleware.test.js` |
| 4 | Each profile passes its weighted rolling scan; fixed also passes aligned-bucket scan | PASS | `node --test test/conformance.test.js` → `*: enforces its capacity envelope` |
| 5 | Boundary case admits 4 (sliding) / 8 (fixed) / 5 (token) units | PASS | `node --test test/conformance.test.js` → `*: demonstrates the documented boundary` |
| 6 | 200 unawaited calls, exactly 25 admitted, full ordered decision list matches | PASS | `node --test test/conformance.test.js` → `*: settles parallel calls in invocation order` |
| 7 | Weighted decisions show post-decision balances; oversized cost preserves balance | PASS | `node --test test/conformance.test.js` → `*: reports remaining after weighted decisions`, `*: rejects oversized costs without consumption` |
| 8 | Restoration, expiry and numeric cases match exact integers (fractional token carry, inclusive/exclusive boundaries, safe timestamps, large weights) | PASS | `node --test test/conformance.test.js` → `*: restores capacity…`, `*: expires old sliding entries…`, `*: keeps exact arithmetic…`, `*: keeps large weighted arithmetic…` |
| 9 | Reset restores only the named key, returns `undefined`, honors invocation order | PASS | `node --test test/conformance.test.js` → `*: resets only the named key`, `*: orders reset among unawaited calls` |
| 10 | Constructor, key, cost and clock errors match class and exact message, including cause | PASS | `node --test test/api.test.js` → `validates constructor arguments`, `validates acquire and reset…`, `rejects invalid or regressing clock readings…` |
| 11 | Injected clock; regression rejected across keys after reset; invalid/failed samples consume no capacity | PASS | `node --test test/api.test.js` → `rejects invalid or regressing clock readings without mutating state` |
| 12 | Factory validation, unchanged `Error` forwarding, non-`Error` wrapping, no response writes on failure | PASS | `node --test test/middleware.test.js` → `validates the middleware factory`, `forwards acquisition failures without writing a response` |
| 13 | `node --test` exits `0`; all 33 matrix cases pass; ≥30 assertions | PASS | `node --test` → 42 tests, 42 pass, 0 fail (33 matrix + 9 API/middleware/meta) |
| 14 | Meta-test runs all shared cases against `OffByOneLimiter` and observes rolling-scan and 26-vs-25 failures | PASS | `node --test test/meta.test.js` |
| 15 | Matrix and negative control call the same cases; no sleeping/wall clock; negative control fails if broken limiter passes | PASS | `cat test/conformance.test.js test/meta.test.js test-support/conformance.js` |
| 16 | README selection table, single-process store, clock/resetAt/no-CLI/proxy/coordination/persistence/sweeping | PASS | `cat README.md` |
| 17 | SPEC_COMPLIANCE maps requirements, labels universal rolling cap not met, names sliding as sole guarantee, cites burst witness | PASS | `cat SPEC_COMPLIANCE.md` |

## Brief requirements

| Brief requirement | Status | Evidence |
|---|---|---|
| `Limiter` contract `acquire` / `reset` on Node.js ESM | PASS | `src/index.d.ts`, `node --test test/api.test.js` |
| Three implementations `TokenBucket`, `SlidingWindow`, `FixedWindow` | PASS | `node --test test/conformance.test.js` (3 profiles × 11 cases) |
| Express-compatible middleware adapter | PASS | `node --test test/middleware.test.js` |
| Injectable `now()` clock; deterministic tests | PASS | `test-support/fixtures.js` `makeClock`; all suites use it. No test sleeps or reads wall time. |
| Universal "never more than `limit` in any `windowMs`" rolling cap | **NOT MET** | Guaranteed by `SlidingWindow` only. `FixedWindow` and `TokenBucket` are intentionally burst-capable; see the burst witness in `*: demonstrates the documented boundary` and the weaker profile bounds in `*: enforces its capacity envelope`. |
| `remaining` consistent with allowed decisions | PASS | `*: reports remaining after weighted decisions`; parallel case compares every ordered decision. |
| Concurrency: 200 parallel calls, limit 25 → exactly 25 allowed, no lost updates | PASS | `*: settles parallel calls in invocation order` |
| Fixed window boundary burst documented and demonstrated per algorithm | PASS | `*: demonstrates the documented boundary` (4 / 8 / 5 admitted units) |
| `reset` restores full capacity without affecting other keys | PASS | `*: resets only the named key`, `*: orders reset among unawaited calls` |
| `cost > 1` accounting; oversized cost rejected without partial consumption | PASS | `*: reports remaining after weighted decisions`, `*: rejects oversized costs without consumption` |
| Meta-test: broken limiter must fail the battery | PASS | `node --test test/meta.test.js` (requires `rolling envelope at 0` and `parallel allowed count` 26 vs 25) |
| Zero dependencies, `node:test` + `node:assert`, Node `>=22` | PASS | `package.json`; `node --test` |
| `node --test` green with ≥30 assertions | PASS | 42 tests / 42 pass; 33 shared matrix cases each assert at least one condition |
| README algorithm table and single-process disclosure | PASS | `README.md` |

## Universal rolling-cap exception

The brief demands a single universal cap of `limit` requests per rolling
`windowMs`, but also demands that the fixed window demonstrate a boundary burst.
Those requirements conflict: a correct fixed window admits up to `2 * limit`
units across an epoch boundary, and a standard token bucket admits a bounded
initial burst. This build preserves the three named algorithms and documents the
difference rather than silently changing two of them.

- `SlidingWindow` is the **only** profile with the universal `limit` rolling cap.
- `FixedWindow` is bounded by `2 * limit` on the rolling scan and by `limit` per
  aligned bucket; its `2 * limit`-capable burst is demonstrated (8 admitted units
  in `(0, 8]`).
- `TokenBucket` is bounded by `limit + floor(limit * (b - a) / windowMs)` on the
  rolling scan; its refill burst is demonstrated (5 admitted units in `(0, 8]`).

Neither the burst witness nor the weaker bounds are claimed to satisfy the
universal rolling cap.

## Reference reconciliation

Two token-bucket expected values in `REFERENCE.md` are internally inconsistent
with the token-bucket formula in `SPEC.md` (`C = limit * windowMs`, refill
`(t - s) * limit` quanta, `resetAt = t + ceil((C - B) / limit)`). The
implementation follows the SPEC formula, and the shared battery asserts the
formula-derived values:

| Case | REFERENCE token value | SPEC-derived value asserted |
|---|---|---|
| `demonstrates the documented boundary`, first offer at `t = 8` | `{allowed: true, remaining: 0, resetAt: 14}` | `{allowed: true, remaining: 0, resetAt: 16}` |
| `expires old sliding entries without expiring younger ones`, offer at `t = 8` | `{allowed: true, remaining: 0, resetAt: 15}` | `{allowed: true, remaining: 1, resetAt: 14}` |

Derivation for the first: at `t = 6` a fresh bucket spends all `32` quanta
(`B = 0`, `s = 6`); at `t = 8` it refills `(8 - 6) * 4 = 8` quanta, admits a
cost-1 offer (`8` quanta), leaving `B = 0`; `resetAt = 8 + ceil((32 - 0) / 4) =
16`. Derivation for the second: after `t = 0` and `t = 1` the balance is `4`
quanta at `s = 1`; at `t = 8` it refills `(8 - 1) * 4 = 28`, caps at `32`,
admits cost 3 (`24` quanta), leaving `B = 8`; `remaining = floor(8 / 8) = 1` and
`resetAt = 8 + ceil((32 - 8) / 4) = 14`. The brief's substantive boundary
requirements (the 4 / 8 / 5 admitted-unit burst witness and the rolling bounds)
are unaffected and pass.
