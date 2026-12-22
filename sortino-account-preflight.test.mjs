import assert from "node:assert/strict";
import { runSortinoAccountPreflight } from "./sortino-account-preflight.mjs";

const position = (symbol, side = "LONG") => ({
  positionId: "PRIVATE-POSITION-ID",
  symbol,
  positionSide: side,
  netSize: "0.01",
  unrealizedPnL: "123.45",
});
const bot = {
  buOrderId: "PRIVATE-BOT-ID",
  buOrderType: "futures_grid",
  status: "running",
  buOrderData: { symbols: ["AAA_USDT_PERP"] },
  privateNote: "DO-NOT-LEAK",
};

const calls = [];
const request = async ({ method, path, signed }) => {
  calls.push({ method, path, signed });
  assert.equal(method, "GET");
  assert.equal(signed, true);
  if (path === "/uapi/v1/account/positions") {
    return { result: true, data: { positions: [
      position("AAA_USDT_PERP"),
      position("BBB_USDT_PERP", "SHORT"),
    ] } };
  }
  if (path === "/uapi/v1/account/positionMode") {
    return { result: true, data: { positionMode: "OPENCLOSE" } };
  }
  if (path === "/api/v1/bot/orders") {
    return { result: true, data: { results: [bot], nextPageToken: null } };
  }
  throw new Error("Unexpected endpoint");
};

const report = await runSortinoAccountPreflight({ request });
assert.equal(report.ok, true);
assert.equal(report.exchangeMutations, 0);
assert.equal(report.positionMode, "OPENCLOSE");
assert.equal(report.activePositionCount, 2);
assert.equal(report.runningBotOrderCount, 1);
assert.equal(report.positionsMatchingBotSymbolsOrSharedContracts, 1);
assert.equal(report.positionsNotMatchingAnyBotSymbol, 1);
assert.equal(report.closeNonBotCandidatesPermitted, true);
assert.equal(calls.length, 3);
const encoded = JSON.stringify(report);
for (const secret of ["PRIVATE-POSITION-ID", "PRIVATE-BOT-ID", "123.45", "DO-NOT-LEAK", "AAA_USDT_PERP"]) {
  assert.equal(encoded.includes(secret), false);
}

const ambiguous = await runSortinoAccountPreflight({
  request: async ({ path }) => {
    if (path === "/uapi/v1/account/positions") return { result: true, data: { positions: [position("BBB_USDT_PERP")] } };
    if (path === "/uapi/v1/account/positionMode") return { result: true, data: { positionMode: "BUYSELL" } };
    return { result: true, data: { results: [{ buOrderType: "unknown_bot", buOrderData: { base: "XYZ" } }], nextPageToken: null } };
  },
});
assert.equal(ambiguous.ownershipClassificationComplete, false);
assert.equal(ambiguous.closeNonBotCandidatesPermitted, false);

await assert.rejects(() => runSortinoAccountPreflight({
  request: async ({ path }) => {
    if (path === "/uapi/v1/account/positions") return { result: true, data: { positions: [] } };
    if (path === "/uapi/v1/account/positionMode") return { result: true, data: { positionMode: "UNKNOWN" } };
    return { result: true, data: { results: [], nextPageToken: null } };
  },
}), /Unknown futures position mode/);

console.log("Sortino account preflight tests passed");
