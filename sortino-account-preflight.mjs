import { createPionexClient } from "./pionex-api.mjs";
import { fetchAllRunningOrders } from "./combo-discovery.mjs";

const ENDPOINTS = Object.freeze({
  positions: "/uapi/v1/account/positions",
  positionMode: "/uapi/v1/account/positionMode",
});
const CONTRACT = /^[A-Z0-9]+_USDT_PERP$/;

function requireRows(payload, key, label) {
  const rows = payload?.data?.[key];
  if (!Array.isArray(rows)) throw new Error(`Invalid Pionex ${label} response`);
  return rows;
}

function collectPerpetualSymbols(value, found = new Set(), depth = 0) {
  if (depth > 8 || value === null || value === undefined) return found;
  if (typeof value === "string") {
    if (CONTRACT.test(value)) found.add(value);
    return found;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectPerpetualSymbols(item, found, depth + 1);
    return found;
  }
  if (typeof value === "object") {
    for (const item of Object.values(value)) collectPerpetualSymbols(item, found, depth + 1);
  }
  return found;
}

function parsePositions(rows) {
  return rows.map((row) => {
    if (!row || typeof row !== "object" || typeof row.symbol !== "string" || !CONTRACT.test(row.symbol)) {
      throw new Error("Malformed active position; ownership classification aborted");
    }
    const size = Number(row.netSize);
    if (!Number.isFinite(size) || size === 0) {
      throw new Error("Malformed active position size; ownership classification aborted");
    }
    const side = row.positionSide;
    if (!["BOTH", "LONG", "SHORT"].includes(side)) {
      throw new Error("Unknown position-side semantics; ownership classification aborted");
    }
    return { symbol: row.symbol, side };
  });
}

export async function runSortinoAccountPreflight({ request }) {
  if (typeof request !== "function") throw new Error("GET-only Pionex request function required");

  // Keep signed private calls sequential; the shared client enforces a request gap.
  const positionsPayload = await request({ method: "GET", path: ENDPOINTS.positions, query: {}, signed: true });
  const modePayload = await request({ method: "GET", path: ENDPOINTS.positionMode, query: {}, signed: true });
  const botOrders = await fetchAllRunningOrders(request);

  const positions = parsePositions(requireRows(positionsPayload, "positions", "positions"));
  const mode = modePayload?.data?.positionMode;
  if (!["BUYSELL", "OPENCLOSE"].includes(mode)) {
    throw new Error("Unknown futures position mode; no position may be closed");
  }
  if (!botOrders.complete) {
    throw new Error("Running bot-order pagination incomplete; ownership classification aborted");
  }

  const botSymbols = new Set();
  let unclassifiableBotOrders = 0;
  for (const order of botOrders.orders) {
    const symbols = collectPerpetualSymbols(order);
    if (symbols.size === 0) unclassifiableBotOrders++;
    for (const symbol of symbols) botSymbols.add(symbol);
  }

  const classified = positions.map((position) => ({
    ...position,
    ownership: botSymbols.has(position.symbol) ? "BOT_OR_SHARED_SYMBOL" : "NON_BOT_CANDIDATE",
  }));
  const classificationComplete = unclassifiableBotOrders === 0;
  const botManagedCount = classified.filter((p) => p.ownership === "BOT_OR_SHARED_SYMBOL").length;
  const nonBotCandidateCount = classified.filter((p) => p.ownership === "NON_BOT_CANDIDATE").length;

  return {
    ok: true,
    reportType: "Pionex Sortino account preflight — READ ONLY",
    executionMode: "READ_ONLY_PREFLIGHT",
    exchangeMutations: 0,
    positionMode: mode,
    activePositionCount: positions.length,
    runningBotOrderCount: botOrders.orders.length,
    botOrderPaginationComplete: botOrders.complete,
    botOrdersWithoutRecognizedPerpetualSymbol: unclassifiableBotOrders,
    positionsMatchingBotSymbolsOrSharedContracts: botManagedCount,
    positionsNotMatchingAnyBotSymbol: nonBotCandidateCount,
    ownershipClassificationComplete: classificationComplete,
    closeNonBotCandidatesPermitted: classificationComplete,
    closePolicy: "Only positions whose contract does not appear in any fully classified running bot order may be considered for reduce-only closure. Shared-symbol positions are preserved. Any unclassifiable running bot order blocks all closures.",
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
