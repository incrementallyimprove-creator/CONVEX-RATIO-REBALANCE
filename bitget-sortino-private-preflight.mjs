import { createBitgetClient } from "./bitget-uta-auth.mjs";
import { readOnlyBitgetAccountPreflight } from "./bitget-sortino-account.mjs";
import { buildExecutionDecision } from "./bitget-sortino-execution.mjs";

export async function runPrivatePreflight({ env = process.env, fetchImpl = globalThis.fetch } = {}) {
  const client = createBitgetClient({ env, fetchImpl });
  if (!client.hasCredentials) {
    return buildExecutionDecision({ eventName: env.GITHUB_EVENT_NAME, secretsPresent: false });
  }
  if (env.GITHUB_EVENT_NAME !== "schedule") {
    return buildExecutionDecision({ eventName: env.GITHUB_EVENT_NAME, secretsPresent: true });
  }
  const accountPreflight = await readOnlyBitgetAccountPreflight({ client });
  return buildExecutionDecision({ eventName: env.GITHUB_EVENT_NAME, secretsPresent: true, accountPreflight });
}

if (process.argv[1]?.endsWith("bitget-sortino-private-preflight.mjs")) {
  runPrivatePreflight().then((result) => {
    process.stdout.write(`${JSON.stringify(result)}\n`);
  }).catch((error) => {
    const code = /^[A-Z0-9_-]{1,40}$/.test(error?.code ?? "") ? error.code : "BITGET_PRIVATE_PREFLIGHT_FAILED";
    process.stdout.write(`${JSON.stringify({ eventAuthorized: false, mutationAllowed: false, status: "BLOCKED", blocker: code })}\n`);
    process.exitCode = 1;
  });
}
