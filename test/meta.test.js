import test from "node:test";
import assert from "node:assert/strict";
import { cases } from "../test-support/conformance.js";
import { OffByOneLimiter } from "../test-support/off-by-one-limiter.js";

test("rejects the off-by-one limiter with the shared battery", async () => {
  const descriptor = {
    id: "off-by-one",
    profile: "sliding",
    create: (options) => new OffByOneLimiter(options),
  };

  const failures = new Map();
  let attempted = 0;
  for (const testCase of cases) {
    attempted += 1;
    try {
      await testCase.run(descriptor);
    } catch (error) {
      if (error.code !== "ERR_ASSERTION") {
        throw error;
      }
      failures.set(testCase.name, error);
    }
  }

  assert.equal(attempted, 11);

  const envelope = failures.get("enforces its capacity envelope");
  assert.ok(envelope !== undefined, "envelope case must fail");
  assert.equal(envelope.code, "ERR_ASSERTION");
  assert.equal(envelope.message, "rolling envelope at 0");

  const parallel = failures.get("settles parallel calls in invocation order");
  assert.ok(parallel !== undefined, "parallel case must fail");
  assert.equal(parallel.code, "ERR_ASSERTION");
  assert.equal(parallel.message, "parallel allowed count");
  assert.equal(parallel.actual, 26);
  assert.equal(parallel.expected, 25);
});
