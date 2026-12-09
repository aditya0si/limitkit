# limitkit — Binary acceptance checklist

Grade each item pass or fail. Run commands from the repository root with Node 22 or newer. The named tests and exact expected results are in `REFERENCE.md`.

## API surface

1. **Verify** `node --test test/api.test.js` passes the root-export case: exactly `FixedWindow`, `SlidingWindow`, `TokenBucket`, and `createRateLimitMiddleware`.
2. **Inspect** `cat package.json src/index.d.ts` and confirm the root export and all signatures match `SPEC.md`, including the type-only `Limiter`, Promise return types, and optional clock and cost. Confirm Node `>=22`, ESM, and no dependency or executable declarations.
3. **Run** `node --test test/middleware.test.js` and confirm the adapter calls `next()` on allow, sends exactly the documented 429 response on deny, and uses `req.ip` to isolate keys.

## Behaviour

4. **Run** `node --test test/conformance.test.js` and confirm each profile passes its weighted rolling scan; fixed must also pass the aligned-bucket scan.
5. **Verify** the boundary case reports 4 total admitted units for sliding, 8 for fixed, and 5 for token on the same input trace. A fixed or token implementation that suppresses its documented burst fails.
6. **Verify** the parallel case makes 200 calls without awaiting any individually, admits exactly 25, and matches the full ordered decision list without duplicate admitted counters.
7. **Verify** the weighted-decision and oversized-cost cases show post-decision balances, preserve balance on denial, and account for all accepted costs.
8. **Verify** the restoration, expiry, and numeric cases match exact integer results, including fractional-token carry, inclusive/exclusive boundaries, safe timestamps, and large weights.
9. **Verify** the reset cases restore full capacity only for the named key, return `undefined`, and honor invocation order without interleaved awaits.

## Error handling

10. **Run** `node --test test/api.test.js` and confirm all constructor, key, cost, and clock errors match the specified classes and messages, including the clock error cause.
11. **Verify** the clock cases use an injected clock, reject a regression across keys even after reset, and show that invalid calls and failed clock samples do not consume capacity.
12. **Run** `node --test test/middleware.test.js` and confirm factory validation, unchanged forwarding of an `Error`, wrapping of a non-`Error`, and no response writes on acquisition failure.

## Tests

13. **Run** `node --test` and require exit `0`. Confirm all 33 matrix cases execute and pass; with at least one `node:assert/strict` assertion executed per case, this establishes the brief’s floor of **at least 30 assertions** without counting assertions in the other suites.
14. **Run** `node --test test/meta.test.js` and confirm it executes all shared case functions against `OffByOneLimiter`, observing both the rolling-scan assertion failure and the 26-versus-25 parallel assertion failure. A load error or skipped case is not evidence.
15. **Inspect** `cat test/conformance.test.js test/meta.test.js test-support/conformance.js` and confirm the normal registrations and the negative control call the same cases, no test sleeps or reads wall time, and the negative control fails if the broken limiter passes.

## Docs

16. **Read** `cat README.md` and confirm its selection table has one row per algorithm, lists the intended use and burst trade-off, and explicitly says the in-memory store is **single-process only**. Confirm it also covers clock injection, `resetAt`, the no-CLI decision, proxy trust, and lack of cross-worker coordination, persistence, and background sweeping.
17. **Read** `cat SPEC_COMPLIANCE.md` and confirm it maps every brief requirement to evidence, labels the universal rolling cap **not met**, identifies sliding as the only profile with that guarantee, and points to the fixed and token burst witness instead of claiming full compliance.
