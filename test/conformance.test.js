import test from "node:test";
import { cases } from "../test-support/conformance.js";
import { implementations } from "../test-support/fixtures.js";

for (const descriptor of implementations) {
  for (const testCase of cases) {
    test(`${descriptor.id}: ${testCase.name}`, async () => {
      await testCase.run(descriptor);
    });
  }
}
