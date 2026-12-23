import assert from "node:assert/strict";
import { runPrivatePreflight } from "./bitget-sortino-private-preflight.mjs";

let calls = 0;
const missing = await runPrivatePreflight({ env: { GITHUB_EVENT_NAME: "schedule" }, fetchImpl: async () => { calls++; } });
assert.equal(missing.blocker, "BITGET_SECRETS_MISSING");
assert.equal(calls, 0);

const badEvent = await runPrivatePreflight({
  env: { GITHUB_EVENT_NAME: "workflow_dispatch", BITGET_API_KEY: "a", BITGET_API_SECRET: "b", BITGET_API_PASSPHRASE: "c" },
  fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ code: "401" }) }),
});
assert.equal(badEvent.mutationAllowed, false);
assert.equal(badEvent.status, "READ_ONLY");
assert.equal(calls, 0);

console.log("Bitget Sortino private preflight tests passed");
