export const BITGET_LIVE_BLOCKER = "BITGET_TRAILING_STOP_CONTRACT_UNVERIFIED";

const TRUSTED_EVENTS = new Set(["schedule", "push", "workflow_dispatch"]);

export function buildExecutionDecision({ eventName, accountPreflight = null, secretsPresent = false } = {}) {
  if (!TRUSTED_EVENTS.has(eventName)) {
    return {
      eventAuthorized: false,
      mutationAllowed: false,
      status: "BLOCKED",
      blocker: "UNSUPPORTED_GITHUB_EVENT",
    };
  }
  if (!secretsPresent) {
    return {
      eventAuthorized: eventName === "schedule",
      mutationAllowed: false,
      status: "SKIPPED",
      blocker: "BITGET_SECRETS_MISSING",
    };
  }
  if (eventName !== "schedule") {
    return {
      eventAuthorized: false,
      mutationAllowed: false,
      status: "READ_ONLY",
      blocker: "LIVE_MUTATIONS_REQUIRE_SCHEDULE_EVENT",
    };
  }
  if (accountPreflight?.safeToTrade !== true) {
    return {
      eventAuthorized: true,
      mutationAllowed: false,
      status: "BLOCKED",
      blocker: accountPreflight?.blocker ?? "BITGET_PREFLIGHT_FAILED",
    };
  }
  return {
    eventAuthorized: true,
    mutationAllowed: false,
    status: "BLOCKED",
    blocker: BITGET_LIVE_BLOCKER,
  };
}
