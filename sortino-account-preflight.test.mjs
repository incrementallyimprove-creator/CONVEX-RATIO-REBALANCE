import assert from "node:assert/strict";
import { runSortinoAccountPreflight } from "./sortino-account-preflight.mjs";

const position = (symbol, side = "LONG") => ({
  positionId: "PRIVATE-POSITION-ID",
  symbol,
  positionSide: side,
  netSize: "0.01",
  unrealizedPnL: "123.45",
});

const calls = [];
const request = async ({ method, path, signed }) => {
  calls.push({ method, path, signed });
  assert.equal(method, "GET");
  assert.equal(signed, true);
  if (path === "/uapi/v1/account/positions") {
    return { result: true, data: { positions: [] } };
  }
  if (path === "/uapi/v1/account/positionMode") {
    return { result: true, data: { positionMode: "BUYSELL" } };
  }
  throw new Error("Unexpected endpoint; bot endpoints must not be called");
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
assert.equal(calls.length, 2);
assert.deepEqual(calls.map((call) => call.path), [
  "/uapi/v1/account/positions",
  "/uapi/v1/account/positionMode",
]);

const openPosition = await runSortinoAccountPreflight({
  request: async ({ path }) => {
    if (path === "/uapi/v1/account/positions") {
      return { result: true, data: { positions: [position("AAA_USDT_PERP")] } };
    }
    if (path === "/uapi/v1/account/positionMode") {
      return { result: true, data: { positionMode: "OPENCLOSE" } };
    }
    throw new Error("Bot endpoints must not be called");
  },
});
assert.equal(openPosition.activePositionCount, 1);
assert.equal(openPosition.botInteractions, 0);
assert.equal(openPosition.positionOwnershipInspected, false);
assert.equal(openPosition.manualPositionClosureRequired, true);
assert.equal(openPosition.positionClosurePermitted, false);

const encoded = JSON.stringify(openPosition);
for (const secret of ["PRIVATE-POSITION-ID", "123.45", "AAA_USDT_PERP"]) {
  assert.equal(encoded.includes(secret), false);
}

await assert.rejects(() => runSortinoAccountPreflight({
  request: async ({ path }) => {
    if (path === "/uapi/v1/account/positions") return { result: true, data: { positions: [] } };
    if (path === "/uapi/v1/account/positionMode") return { result: true, data: { positionMode: "UNKNOWN" } };
    throw new Error("Unexpected endpoint");
  },
}), /Unknown futures position mode/);

console.log("Sortino account preflight tests passed");
