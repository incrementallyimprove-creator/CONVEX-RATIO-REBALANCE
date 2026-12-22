import { createPionexClient } from "./pionex-api.mjs";

const ENDPOINTS = Object.freeze({
  positions: "/uapi/v1/account/positions",
  positionMode: "/uapi/v1/account/positionMode",
  accountDetail: "/uapi/v1/account/detail",
});
const CONTRACT = /^[A-Z0-9]+_USDT_PERP$/;

function requireRows(payload, key, label) {
  const rows = payload?.data?.[key];
  if (!Array.isArray(rows)) throw new Error(`Invalid Pionex ${label} response`);
  return rows;
}

function parsePositions(rows) {
  return rows.map((row) => {
    if (!row || typeof row !== "object" || typeof row.symbol !== "string" || !CONTRACT.test(row.symbol)) {
      throw new Error("Malformed active position; no position may be closed");
    }
    const size = Number(row.netSize);
    if (!Number.isFinite(size) || size === 0) {
      throw new Error("Malformed active position size; no position may be closed");
    }
    const side = row.positionSide;
    if (!["BOTH", "LONG", "SHORT"].includes(side)) {
      throw new Error("Unknown position-side semantics; no position may be closed");
    }
    return { symbol: row.symbol, side };
  });
}

function hasAvailableUsdt(payload) {
  const balances = payload?.data?.balances;
  if (!Array.isArray(balances)) throw new Error("Invalid Pionex account detail balance response");
  const usdt = balances.find((row) => row?.coin === "USDT");
  if (!usdt) return false;
  const available = Number(usdt.available);
  return Number.isFinite(available) && available > 0;
}

export async function runSortinoAccountPreflight({ request }) {
  if (typeof request !== "function") throw new Error("GET-only Pionex request function required");

  // Bots are intentionally out of scope: no bot endpoints or bot ownership inference.
  const positionsPayload = await request({ method: "GET", path: ENDPOINTS.positions, query: {}, signed: true });
  const modePayload = await request({ method: "GET", path: ENDPOINTS.positionMode, query: {}, signed: true });
  const accountPayload = await request({ method: "GET", path: ENDPOINTS.accountDetail, query: {}, signed: true });

  const positions = parsePositions(requireRows(positionsPayload, "positions", "positions"));
  const mode = modePayload?.data?.positionMode;
  if (!["BUYSELL", "OPENCLOSE"].includes(mode)) throw new Error("Unknown futures position mode; no position may be closed");
  const availableUsdt = hasAvailableUsdt(accountPayload);

  return {
    ok: true,
    reportType: "Pionex Sortino account preflight — READ ONLY",
    executionMode: "READ_ONLY_PREFLIGHT",
    exchangeMutations: 0,
    botInteractions: 0,
    positionMode: mode,
    activePositionCount: positions.length,
    positionOwnershipInspected: false,
    manualPositionClosureRequired: positions.length > 0,
    positionClosurePermitted: positions.length === 0,
    availableUsdtPositive: availableUsdt,
    positionPolicy: positions.length === 0
      ? "No open futures positions exist; no closure is needed. Trading bots are outside scope and remain untouched."
      : "Open positions exist, but this preflight does not inspect bots or infer ownership. Do not close any position until its non-bot ownership is independently established. Trading bots remain untouched.",
    privateAccountDataEmitted: false,
  };
}

async function main() {
  const { PIONEX_API_KEY: apiKey, PIONEX_API_SECRET: apiSecret } = process.env;
  if (!apiKey || !apiSecret) throw new Error("Required Pionex repository secrets are unavailable");
  const client = createPionexClient({ apiKey, apiSecret, minRequestGapMs: 350 });
  const report = await runSortinoAccountPreflight({ request: client.request });
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
}

if (process.argv[1]?.endsWith("sortino-account-preflight.mjs")) {
  main().catch((error) => {
    process.stderr.write(JSON.stringify({
      ok: false,
      reportType: "Pionex Sortino account preflight — READ ONLY",
      code: error?.code || "ACCOUNT_PREFLIGHT_FAILED",
      status: Number.isInteger(error?.status) ? error.status : null,
      message: error?.message || "Account preflight failed",
      privateAccountDataEmitted: false,
    }) + "\n");
    process.exitCode = 1;
  });
}
