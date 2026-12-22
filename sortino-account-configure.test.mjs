import assert from "node:assert/strict";
import { configureSortinoAccount } from "./sortino-account-configure.mjs";

const settings = new Map([
  ["AAA_USDT_PERP", { leverage: "3", margin: "CROSS" }],
  ["BBB_USDT_PERP", { leverage: "1", margin: "ISOLATED" }],
]);
const posts = [];
const gets = [];
const getRequest = async ({ path, query }) => {
  gets.push({ path, symbol: query.symbol });
  const row = settings.get(query.symbol);
  if (path.endsWith("/leverage")) return { result: true, data: { leverages: [{ symbol: query.symbol, leverage: row.leverage }] } };
  if (path.endsWith("/isolatedMode")) return { result: true, data: { symbol: query.symbol, isolatedMode: row.margin } };
  throw new Error("Unexpected GET");
};
const postRequest = async ({ path, body }) => {
  posts.push({ path, body });
  const row = settings.get(body.symbol);
  if (path.endsWith("/leverage")) row.leverage = body.leverage;
  else if (path.endsWith("/isolatedMode")) row.margin = body.isolatedMode;
  else throw new Error("Unexpected POST");
  return { result: true, data: {} };
};
const result = await configureSortinoAccount({
  getRequest, postRequest, symbols: ["AAA_USDT_PERP", "BBB_USDT_PERP"],
});
assert.equal(result.ok, true);
assert.equal(result.executionMode, "ACCOUNT_SETTINGS_ONLY");
assert.equal(result.exchangeOrdersPlaced, 0);
assert.deepEqual(posts, [
  { path: "/uapi/v1/account/leverage", body: { symbol: "AAA_USDT_PERP", leverage: "5" } },
  { path: "/uapi/v1/account/leverage", body: { symbol: "BBB_USDT_PERP", leverage: "5" } },
  { path: "/uapi/v1/trade/isolatedMode", body: { symbol: "BBB_USDT_PERP", isolatedMode: "CROSS" } },
]);
assert.equal(settings.get("AAA_USDT_PERP").leverage, "5");
assert.equal(settings.get("BBB_USDT_PERP").margin, "CROSS");
assert.equal(gets.length, 8);
await assert.rejects(configureSortinoAccount({ getRequest, postRequest, symbols: ["AAA_USDT_PERP"] }), /Exactly two/);
await assert.rejects(configureSortinoAccount({
  getRequest: async () => ({ result: true, data: { leverage: "2", isolatedMode: "CROSS" } }),
  postRequest: async () => ({ result: true, data: {} }),
  symbols: ["AAA_USDT_PERP", "BBB_USDT_PERP"],
}), /did not confirm 5x cross-margin settings/);
console.log("Sortino account configuration tests passed");
