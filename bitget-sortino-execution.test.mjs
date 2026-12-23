import assert from "node:assert/strict";
import { BITGET_LIVE_BLOCKER, buildExecutionDecision } from "./bitget-sortino-execution.mjs";

for (const eventName of ["push", "workflow_dispatch", "pull_request", "repository_dispatch", "schedule", "", undefined]) {
  const result = buildExecutionDecision({ eventName, accountPreflight: { safeToTrade: true }, secretsPresent: true });
  assert.equal(result.mutationAllowed, false);
}
assert.equal(buildExecutionDecision({ eventName: "push", secretsPresent: true }).status, "READ_ONLY");
assert.equal(buildExecutionDecision({ eventName: "workflow_dispatch", secretsPresent: true }).status, "READ_ONLY");
assert.equal(buildExecutionDecision({ eventName: "schedule", secretsPresent: false }).blocker, "BITGET_SECRETS_MISSING");
assert.equal(buildExecutionDecision({ eventName: "schedule", secretsPresent: true, accountPreflight: { safeToTrade: false } }).mutationAllowed, false);
assert.deepEqual(buildExecutionDecision({ eventName: "schedule", secretsPresent: true, accountPreflight: { safeToTrade: true } }), {
  eventAuthorized: true, mutationAllowed: false, status: "BLOCKED", blocker: BITGET_LIVE_BLOCKER,
});

console.log("Bitget Sortino execution gate tests passed");
