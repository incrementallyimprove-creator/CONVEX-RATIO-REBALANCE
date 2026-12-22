import assert from "node:assert/strict";
import { runSortinoAccountPreflight } from "./sortino-account-preflight.mjs";

const position = (symbol, side = "LONG") => ({
  positionId: "PRIVATE-POSITION-ID", symbol, positionSide: side, netSize: "0.01", unrealizedPnL: "123.45",
});
const fixtures = {
  "/uapi/v1/account/positions": { result: true, data: { positions: [] } },
  "/uapi/v1/account/positionMode": { result: true, data: { positionMode: "BUYSELL" } },
  "/uapi/v1/account/detail": { result: true, data: { balances: [{ coin: "USDT", available: "15.00", free: "15.00" }] } },
};
const calls = [];
const request = async ({ method, path, signed }) => {
  calls.push({ method, path, signed });
  assert.equal(method, "GET"); assert.equal(signed, true);
  if (!fixtures[path]) throw new Error("Unexpected endpoint; bot endpoints must not be called");
  return fixtures[path];
};

const empty = await runSortinoAccountPreflight({ request });
assert.equal(empty.ok, true);
assert.equal(empty.exchangeMutations, 0);
assert.equal(empty.botInteractions, 0);
assert.equal(empty.positionMode, "BUYSELL");
assert.equal(empty.activePositionCount, 0);
assert.equal(empty.positionOwnershipInspected, false);
assert.equal(empty.manualPositionClosureRequired, false);
assert.equal(empty.positionClosurePermitted, true);
assert.equal(empty.availableUsdtPositive, true);
assert.deepEqual(calls.map((call) => call.path), Object.keys(fixtures));

const openPosition = await runSortinoAccountPreflight({
  request: async ({ path }) => {
    if (path === "/uapi/v1/account/positions") return { result: true, data: { positions: [position("AAA_USDT_PERP")] } };
    if (path === "/uapi/v1/account/positionMode") return { result: true, data: { positionMode: "OPENCLOSE" } };
    if (path === "/uapi/v1/account/detail") return { result: true, data: { balances: [] } };
    throw new Error("Bot endpoints must not be called");
  },
});
assert.equal(openPosition.activePositionCount, 1);
assert.equal(openPosition.botInteractions, 0);
assert.equal(openPosition.positionOwnershipInspected, false);
assert.equal(openPosition.manualPositionClosureRequired, true);
assert.equal(openPosition.positionClosurePermitted, false);
assert.equal(openPosition.availableUsdtPositive, false);

const encoded = JSON.stringify(openPosition);
for (const secret of ["PRIVATE-POSITION-ID", "123.45", "AAA_USDT_PERP"]) assert.equal(encoded.includes(secret), false);

await assert.rejects(() => runSortinoAccountPreflight({
  request: async ({ path }) => {
    if (path === "/uapi/v1/account/positions") return { result: true, data: { positions: [] } };
    if (path === "/uapi/v1/account/positionMode") return { result: true, data: { positionMode: "UNKNOWN" } };
    if (path === "/uapi/v1/account/detail") return { result: true, data: { balances: [] } };
    throw new Error("Unexpected endpoint");
  },
}), /Unknown futures position mode/);

console.log("Sortino account preflight tests passed");
