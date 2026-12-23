import assert from "node:assert/strict";
import { readOnlyBitgetAccountPreflight } from "./bitget-sortino-account.mjs";

const calls = [];
const client = {
  hasCredentials: true,
  syncServerTime: async () => ({ synchronized: true }),
  request: async (args) => {
    calls.push(args);
    if (args.path === "/api/v3/account/settings") return { data: {
      uid: "PRIVATE-UID", accountMode: "unified", holdMode: "hedge_mode", symbolConfigList: [],
    } };
    if (args.path === "/api/v3/position/current-position") return { data: { list: [] } };
    if (args.path === "/api/v3/trade/unfilled-orders") return { data: { list: [], cursor: "" } };
    if (args.path === "/api/v3/trade/unfilled-strategy-orders") return { data: [] };
    throw new Error("Unexpected endpoint");
  },
};
const result = await readOnlyBitgetAccountPreflight({ client });
assert.deepEqual(result, {
  checked: true,
  skipped: false,
  safeToTrade: false,
  publicOutputContainsAccountData: false,
  blocker: "BITGET_TRAILING_STOP_CONTRACT_UNVERIFIED",
});
assert.equal(calls.length, 4);
assert.ok(calls.every(call => call.signed === true));
assert.equal(calls.some(call => call.path.includes("place-") || call.path.includes("cancel-")), false);

const missingCalls = [];
const missing = await readOnlyBitgetAccountPreflight({ client: {
  hasCredentials: false,
  syncServerTime: async () => { throw new Error("must not sync"); },
  request: async (...args) => { missingCalls.push(args); },
} });
assert.equal(missing.skipped, true);
assert.equal(missingCalls.length, 0);

const pagedCalls = [];
const paged = { ...client, request: async (args) => {
  pagedCalls.push(args);
  if (args.path === "/api/v3/account/settings") return { data: { accountMode: "unified", holdMode: "one_way_mode", symbolConfigList: [] } };
  if (args.path === "/api/v3/position/current-position") return { data: { list: [] } };
  if (args.path === "/api/v3/trade/unfilled-orders") {
    return args.query.cursor ? { data: { list: [], cursor: "" } } : { data: { list: [], cursor: "cursor-1" } };
  }
  if (args.path === "/api/v3/trade/unfilled-strategy-orders") return { data: [] };
  throw new Error("Unexpected endpoint");
} };
await readOnlyBitgetAccountPreflight({ client: paged });
assert.equal(pagedCalls.filter(call => call.path === "/api/v3/trade/unfilled-orders").length, 2);

const unsafePosition = { ...client, request: async (args) => {
  if (args.path === "/api/v3/account/settings") return { data: { accountMode: "switching", holdMode: "one_way_mode", symbolConfigList: [] } };
  throw new Error("Unexpected request after unsafe settings");
} };
await assert.rejects(() => readOnlyBitgetAccountPreflight({ client: unsafePosition }), /ACCOUNT_SETTINGS_UNSUPPORTED/);

console.log("Bitget Sortino account tests passed");
