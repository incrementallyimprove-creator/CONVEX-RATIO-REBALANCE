import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { buildSignedPost, createPionexTradingClient } from "./pionex-trading-api.mjs";

const body = { symbol: "BTC_USDT_PERP", leverage: "1" };
const signed = buildSignedPost("/uapi/v1/account/leverage", body, "test-secret", 1234567890);
assert.equal(signed.queryString, "?timestamp=1234567890");
assert.equal(signed.bodyText, JSON.stringify(body));
assert.equal(signed.signature, createHmac("sha256", "test-secret")
  .update("POST/uapi/v1/account/leverage?timestamp=1234567890"+JSON.stringify(body)).digest("hex"));
assert.throws(() => buildSignedPost("/uapi/v1/account/positions", body, "secret", 123), /does not permit/);
assert.throws(() => buildSignedPost("/uapi/v1/account/leverage", [], "secret", 123), /JSON object/);

let call;
const client = createPionexTradingClient({
  apiKey: "test-key", apiSecret: "test-secret", now: () => 1234567890, minRequestGapMs: 0,
  fetchImpl: async (url, init) => {
    call = { url, init };
    return { ok: true, status: 200, json: async () => ({ result: init.method === "DELETE" ? false : true, data: { symbol: "BTC_USDT_PERP", leverage: "1" } }) };
  },
});
const result = await client.request({ method: "POST", path: "/uapi/v1/account/leverage", body });
assert.equal(result.data.leverage, "1");
assert.equal(call.url, "https://api.pionex.com/uapi/v1/account/leverage?timestamp=1234567890");
assert.equal(call.init.method, "POST");
assert.equal(call.init.body, JSON.stringify(body));
assert.equal(call.init.headers["PIONEX-KEY"], "test-key");
assert.equal(call.init.headers["PIONEX-SIGNATURE"], signed.signature);
await assert.rejects(client.request({ method: "DELETE", path: "/uapi/v1/trade/order", body }), /did not report result=true/);
console.log("Pionex trading API tests passed");
