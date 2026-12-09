# limitkit — Builder reference

## Toolchain

Use Node.js `>=22.0.0`, ESM, and Node’s bundled `node:test` and `node:assert/strict`, at the installed Node version. Use JavaScript and handwritten `.d.ts` declarations; TypeScript is not required to build or test. No runtime or development dependencies are allowed. Do not add Express, a Redis client, a rate-limiting library, a fake-clock library, a test framework, a compiler, a bundler, or a generated lockfile. Exercise the root package export with the `limitkit` self-reference.

## Exact fixtures and registration

- `test-support/fixtures.js` exports `MAX = Number.MAX_SAFE_INTEGER`, `makeClock`, `makeExchange`, and `implementations`.
  - `makeClock(initial = 0)` returns `{now, set, setThrow, reads}`. `now()` increments the private read count, then returns the current value or throws the configured value. `set(value)` sets the returned value and clears throw mode. `setThrow(value)` enables throw mode even for `undefined`. `reads()` returns the number of calls to `now()`. Setters do not change the read count.
  - `makeExchange(ip)` returns `{req, res, next, events}`. `req` is `{ip}`. `events` is initially `[]`. `res.status(code)` appends `["status", code]` and returns `res`. `res.json(body)` appends `["json", body]` and returns `res`. `next` appends `["next"]` when called without arguments or `["next", error]` when called with one.
  - `implementations` is the ordered array of descriptors `{id, profile, create}`: `sliding`, `fixed`, `token`, in that order. For each, `id` equals `profile`; `create(options)` constructs the corresponding exported class with those options.
- `test-support/off-by-one-limiter.js` exports only `OffByOneLimiter`. Its constructor takes `{limit, windowMs, now}` and creates an inner `SlidingWindow` with `{limit: limit + 1, windowMs, now}`. Both methods forward their arguments and return the inner Promise unchanged. Do not clamp the reported remaining capacity. The largest original limit used by the battery is `MAX - 1`, so the broken constructor receives a valid inner limit in every case. The fixture is neither a registered test nor a production export.
- `test-support/conformance.js` exports the ordered array `cases` of `{name, run}`. `run(descriptor)` is an async assertion function, not a `node:test` registration. Each run creates fresh state and its own clock. In `test/conformance.test.js`, register one top-level test named `<id>: <name>` for each descriptor and case. Register the cases in the numbered order below.
- In the notation below, `T(r,s)` and `F(r,s)` mean exact objects `{allowed: true, remaining: r, resetAt: s}` and `{allowed: false, remaining: r, resetAt: s}`. Use strict equality for scalars and deep strict equality for objects and ordered arrays. Unless otherwise stated, use key `k`, `L=4`, `W=8`, and initial time `0`. An offer is `acquire` with the stated cost. Read no wall clock.

## `test/conformance.test.js` → exact case names and assertions

The following 11 case names are shared by all three descriptors.

1. **`enforces its capacity envelope`**  
   Offer these `[time, cost]` pairs in order, awaiting each and logging its decision: `[[0,1],[0,1],[0,1],[0,1],[0,1],[1,2],[6,1],[7,2],[8,4],[8,1],[9,2],[15,3],[16,4],[16,1]]`. At ascending distinct offer times, use `assert.ok(weight <= bound, "rolling envelope at " + t)` with the profile’s exact bound from `SPEC.md`. Check the rolling scans first. For fixed, then group accepted weight by aligned bucket and assert each group is at most `L`. Scan weights, bounds, and time products use `BigInt`; the log uses numeric time for the assertion message.
2. **`settles parallel calls in invocation order`**  
   Use `L=25`. Start 200 default-cost offers synchronously and await their Promises together. Assert `assert.equal(allowedCount, 25, "parallel allowed count")` before any other decision assertions. At zero-based index `i`, expect `allowed = i < 25`, `remaining = max(24-i,0)`, and `resetAt = 8` for sliding/fixed or `ceil(min(i+1,25)*8/25)` for token. Deep-compare the complete list in input order.
3. **`reports remaining after weighted decisions`**  
   Offer costs `[2,3,1,1,1]` without moving the clock. Sliding/fixed: `[T(2,8),F(2,8),T(1,8),T(0,8),F(0,8)]`. Token: `[T(2,4),F(2,4),T(1,6),T(0,8),F(0,8)]`.
4. **`rejects oversized costs without consumption`**  
   Offer costs `[5,4]` at `0`. Expect `[F(4,0),T(0,8)]` for every profile.
5. **`demonstrates the documented boundary`**  
   At `6`, offer cost `4`: expect `T(0,14)` for sliding/token and `T(0,8)` for fixed. At `8`, make four cost-1 offers. Sliding: four `F(0,14)`; fixed: `[T(3,16),T(2,16),T(1,16),T(0,16)]`; token: `[T(0,14),F(0,14),F(0,14),F(0,14)]`. Also assert admitted weight in `(0,8]` equals `4`, `8`, or `5` for sliding, fixed, or token respectively.
6. **`restores capacity across exact time boundaries`**  
   Offer `[[0,4],[1,1],[2,1],[7,4],[8,4],[10,4]]` as `[time, cost]`. Sliding/fixed: `[T(0,8),F(0,8),F(0,8),F(0,8),T(0,16),F(0,16)]`. Token: `[T(0,8),F(0,8),T(0,10),F(2,10),F(3,10),T(0,18)]`.
7. **`expires old sliding entries without expiring younger ones`**  
   Offer `[[0,2],[1,2],[8,3],[9,2]]` as `[time, cost]`. Sliding: `[T(2,8),T(0,9),F(2,9),T(2,17)]`. Fixed: `[T(2,8),T(0,8),T(1,16),F(1,16)]`. Token: `[T(2,4),T(0,8),T(0,15),F(1,15)]`.
8. **`resets only the named key`**  
   Offer cost `4` on `k` and `other`: both `T(0,8)`. Reset `k` twice and `missing` once: all results `undefined`; clock reads still `2`. Default-cost offer on `other`: `F(0,8)`. Offer cost `4` on `k`: `T(0,8)`.
9. **`orders reset among unawaited calls`**  
   Use `L=1`. Without awaiting between invocations, acquire `k`, reset `k`, acquire `k`, acquire `k`. Await together and expect `[T(0,8),undefined,T(0,8),F(0,8)]`.
10. **`keeps exact arithmetic near the safe-time limit`**  
    Begin at `t=MAX-8`. A default-cost offer must be `T(3,t+8)` for sliding, `T(3,t+1)` for fixed, and `T(3,t+2)` for token.
11. **`keeps large weighted arithmetic exact`**  
    Use `L=MAX-1`. At `0` offer `MAX-2`: expect `T(1,8)` for every profile. At `7` offer `7881299347898368`: expect `F(1,8)` for sliding/fixed and `F(7881299347898367,8)` for token.

## `test/api.test.js` → exact test names and assertions

- **`exports only the documented runtime names`** → Sorted namespace keys exactly `["FixedWindow","SlidingWindow","TokenBucket","createRateLimitMiddleware"]`; each value is a function.
- **`validates constructor arguments`** → For each class, constructor calls with `undefined`, `null`, or `[]` throw the options error. Starting with otherwise valid options, replace each of `limit` and `windowMs` with each item in `[undefined,0,-1,0.5,NaN,Infinity,MAX+1,"1"]`; assert the corresponding range error. `now: null` throws the `now` type error. Construction with omitted `now` succeeds without acquiring.
- **`validates acquire and reset arguments before reading the clock`** → For each class, `acquire` and `reset` reject for each key in `["",1,null,undefined]`; `acquire("",0)` rejects with the key error. For valid key `k`, each cost in `[0,-1,0.5,NaN,Infinity,MAX+1,"1",null]` rejects with the cost error. Assert clock reads `0`. `acquire("k",undefined)` then allows, reports remaining `3`, and produces keys in order `["allowed","remaining","resetAt"]`; assert reads `1`.
- **`rejects invalid or regressing clock readings without mutating state`** → For each class, at `4` acquire `k` at cost `1`: assert allow and remaining `3`. Reset `missing`: assert `undefined` and reads still `1`. At `3` acquire `other`: assert the regression error, proving both instance-wide checking and no high-water reset. Set the clock in turn to `-1`, `0.5`, `NaN`, `Infinity`, `"4"`, and `MAX-7`; each acquisition on `k` rejects with the invalid-clock error. Then make the clock throw a sentinel and assert the exact wrapper class, message and `cause` identity. At `4`, acquire `k` at cost `3`, then cost `1`: assert `{allowed,remaining}` pairs `[true,0]` and `[false,0]`, and total clock reads `11`.

For each expected error, check the named class and full message from `SPEC.md`, not a substring.

## `test/middleware.test.js` → exact test names and assertions

- **`validates the middleware factory`** → Assert the factory error for `null`, `{}`, and an object that has `acquire` but no `reset`.
- **`calls next without writing a response on allow`** → Construct `FixedWindow` with `L=1,W=8` at `0`. Invoke the middleware on a fresh exchange with IP `client`. Assert returned value awaits to `undefined` and events are exactly `[["next"]]`.
- **`sends one 429 and isolates IP keys`** → Same configuration in a fresh test. Call with fresh exchanges for `client`, `client`, `other` in sequence. Assert event lists, respectively, `[["next"]]`, `[["status",429],["json",{error:"rate_limit_exceeded",remaining:0,resetAt:8}]]`, and `[["next"]]`. Assert the JSON object’s keys are `["error","remaining","resetAt"]`.
- **`forwards acquisition failures without writing a response`** → Use two structural limiter doubles with async no-op `reset`. One `acquire` rejects with a sentinel `Error`; the other throws the string `"failure"` synchronously. For each, assert exactly one event, `"next"` with exactly one argument. The first argument is the identical sentinel; the second is an `Error` whose exact message is `rate limit middleware failed` and whose cause is `"failure"`.

## `test/meta.test.js` → exact test name and assertions

- **`rejects the off-by-one limiter with the shared battery`** → Use `{id: "off-by-one", profile: "sliding", create}` where `create(options)` constructs `OffByOneLimiter`. Await every shared `case.run` in order, recording each thrown error by case name and continuing after failures. Assert 11 attempted cases and require every recorded error to have `code === "ERR_ASSERTION"`; rethrow any other error. Require `enforces its capacity envelope` to fail with message `rolling envelope at 0`. Require `settles parallel calls in invocation order` to fail with message `parallel allowed count`, actual `26`, expected `25`. Other assertion failures are permitted. If the fixture passes the battery, either required failure is missing and this test fails the build.

## Three likely failure modes

| Failure mode | Mitigation |
|---|---|
| Sliding evicts one tick too late, fixed aligns to first use, or the suite forces both burst-capable algorithms to look like sliding. | Use the exact interval predicates and epoch division in the spec. Keep all three exact burst outcomes and the staggered-expiry trace. |
| Token refill floors away fractional credit, loses precision on large products, or refills twice at one timestamp. | Store integer quanta and update the sampled timestamp on every valid acquisition, including denials. Run both the short refill trace and the large-weight assertion. |
| Read/check/write spans an `await`, or the negative control accidentally tests a different path. | Complete state changes before returning each Promise. Verify every parallel decision, not only the count. Import the same case functions into the matrix and the meta-test and require the two specific assertion failures. |
