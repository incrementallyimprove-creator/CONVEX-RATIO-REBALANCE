import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createBitgetClient, loadBitgetCredentials, serializeQuery, signBitgetRequest } from "./bitget-uta-auth.mjs";

const credentials = {
  BITGET_API_KEY: "test-key",
  BITGET_API_SECRET: "test-secret",
  BITGET_API_PASSPHRASE: "test-passphrase",
};
assert.deepEqual(loadBitgetCredentials(credentials), {
  apiKey: "test-key", apiSecret: "test-secret", passphrase: "test-passphrase",
});
assert.equal(loadBitgetCredentials({ BITGET_API_KEY: "x", BITGET_SECRET_KEY: "y", BITGET_API_PASSPHRASE: "z" }), null);
assert.equal(loadBitgetCredentials({ ...credentials, BITGET_API_SECRET: "" }), null);
assert.equal(serializeQuery({ z: "a b", a: 2, empty: null }), "z=a+b&a=2");

const timestamp = "1770000000000";
const signature = signBitgetRequest({
  timestamp, method: "get", requestPath: "/api/v3/position/current-position",
  queryString: "category=USDT-FUTURES&symbol=BTCUSDT", apiSecret: credentials.BITGET_API_SECRET,
});
const expected = createHmac("sha256", credentials.BITGET_API_SECRET)
  .update(`${timestamp}GET/api/v3/position/current-position?category=USDT-FUTURES&symbol=BTCUSDT`)
  .digest("base64");
assert.equal(signature, expected);

const calls = [];
let nowMs = 1_770_000_000_000;
const fakeFetch = async (url, init) => {
  calls.push({ url, init });
  const payload = url.endsWith("/api/v3/market/time")
    ? { code: "00000", data: { serverTime: nowMs } }
    : { code: "00000", data: { ok: true } };
  return { ok: true, status: 200, json: async () => payload };
};
const client = createBitgetClient({ env: credentials, fetchImpl: fakeFetch, now: () => nowMs });
assert.equal(client.hasCredentials, true);
await assert.rejects(() => client.request({ method: "GET", path: "/api/v3/account/settings", signed: true }), /synchronized/);
await client.syncServerTime();
await client.request({ method: "GET", path: "/api/v3/account/settings", signed: true });
assert.equal(calls[1].url, "https://api.bitget.com/api/v3/account/settings");
assert.equal(calls[1].init.headers["ACCESS-KEY"], credentials.BITGET_API_KEY);
assert.equal(calls[1].init.headers["ACCESS-PASSPHRASE"], credentials.BITGET_API_PASSPHRASE);
assert.equal(calls[1].init.headers["ACCESS-TIMESTAMP"], String(nowMs));
assert.equal(calls[1].init.headers["ACCESS-SIGN"], signBitgetRequest({
  timestamp: String(nowMs), method: "GET", requestPath: "/api/v3/account/settings", apiSecret: credentials.BITGET_API_SECRET,
}));
await client.request({ method: "GET", path: "/api/v3/account/settings", query: { symbol: "BTCUSDT", note: "read only" }, signed: true });
assert.equal(calls[2].url, "https://api.bitget.com/api/v3/account/settings?symbol=BTCUSDT&note=read+only");
assert.equal(calls[2].init.headers["ACCESS-SIGN"], signBitgetRequest({
  timestamp: String(nowMs), method: "GET", requestPath: "/api/v3/account/settings",
  queryString: "symbol=BTCUSDT&note=read+only", apiSecret: credentials.BITGET_API_SECRET,
}));

await client.request({
  method: "POST", path: "/api/v3/account/max-open-available", signed: true,
  body: { category: "USDT-FUTURES", symbol: "BTCUSDT", side: "buy", price: "100000" },
});
assert.equal(calls[3].init.body, '{"category":"USDT-FUTURES","symbol":"BTCUSDT","side":"buy","price":"100000"}');
assert.equal(calls[3].init.headers["ACCESS-SIGN"], signBitgetRequest({
  timestamp: String(nowMs), method: "POST", requestPath: "/api/v3/account/max-open-available",
  bodyText: calls[3].init.body, apiSecret: credentials.BITGET_API_SECRET,
}));

await assert.rejects(() => client.request({ method: "POST", path: "/api/v3/trade/place-order", signed: true }), /allowlist/);
await assert.rejects(() => client.request({ method: "POST", path: "/api/v3/trade/cancel-order", signed: true }), /allowlist/);
await assert.rejects(() => client.request({ method: "POST", path: "/api/v3/trade/place-strategy-order", signed: true }), /allowlist/);
await assert.rejects(() => client.request({ method: "POST", path: "/api/v3/trade/cancel-strategy-order", signed: true }), /allowlist/);
await assert.rejects(() => client.request({ method: "POST", path: "/api/v3/account/set-leverage", signed: true }), /allowlist/);
await assert.rejects(() => client.request({ method: "POST", path: "/api/v3/account/transfer", signed: true }), /allowlist/);
await assert.rejects(() => client.request({ method: "POST", path: "/api/v3/account/withdraw", signed: true }), /allowlist/);

const missing = createBitgetClient({ env: {}, fetchImpl: fakeFetch, now: () => nowMs });
assert.equal(missing.hasCredentials, false);
await missing.request({ method: "GET", path: "/api/v3/market/instruments", query: { category: "USDT-FUTURES" } });
await assert.rejects(() => missing.request({ method: "GET", path: "/api/v3/account/settings", signed: true }), /secrets/);
await assert.rejects(() => missing.request({ method: "POST", path: "/api/v3/account/max-open-available", signed: true }), /secrets/);

let staleNow = nowMs;
const staleCalls = [];
const staleClient = createBitgetClient({
  env: credentials, now: () => staleNow, maxClockSyncAgeMs: 1_000,
  fetchImpl: async (url) => {
    staleCalls.push(url);
    return { ok: true, status: 200, json: async () => ({ code: "00000", data: { serverTime: staleNow } }) };
  },
});
await staleClient.syncServerTime();
staleNow += 1_001;
await assert.rejects(() => staleClient.request({ method: "GET", path: "/api/v3/account/settings", signed: true }), /synchronized/);
assert.equal(staleCalls.length, 1);

let leaked = false;
const badClient = createBitgetClient({
  env: credentials,
  fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ code: "401", msg: credentials.BITGET_API_SECRET }) }),
  now: () => nowMs,
});
await assert.rejects(() => badClient.request({ method: "GET", path: "/api/v3/market/time" }), (error) => {
  leaked = error.message.includes(credentials.BITGET_API_SECRET);
  return error.code === "HTTP_401";
});
assert.equal(leaked, false);

console.log("Bitget UTA auth tests passed");
