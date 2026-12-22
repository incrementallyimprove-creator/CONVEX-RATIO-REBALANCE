import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { buildSignedGet, createPionexClient } from "./pionex-api.mjs";
import {
  buildDiscoveryReport,
  describeShape,
  fetchAllRunningOrders,
  rankRolling24h,
  runDiscovery,
} from "./combo-discovery.mjs";

const signed = buildSignedGet("/api/v1/bot/orders", { status: "running" }, "test-secret", 1234567890);
const expectedQuery = "?status=running&timestamp=1234567890";
assert.equal(signed.queryString, expectedQuery);
assert.equal(
  signed.signature,
  createHmac("sha256", "test-secret").update(`GET/api/v1/bot/orders${expectedQuery}`).digest("hex"),
);
const cursorSignature = buildSignedGet("/uapi/v1/trade/allTriggers", { pageCursor: "cursor/2+", state: "WAITING" }, "test-secret", 1234567890);
assert.equal(cursorSignature.queryString, "?pageCursor=cursor%2F2%2B&state=WAITING&timestamp=1234567890");
assert.equal(cursorSignature.signature, createHmac("sha256", "test-secret").update("GET/uapi/v1/trade/allTriggers?pageCursor=cursor/2+&state=WAITING&timestamp=1234567890").digest("hex"));
assert.throws(() => buildSignedGet("not-absolute", {}, "secret", 123), /absolute API path/);
assert.throws(() => buildSignedGet("/path", {}, "", 123), /PIONEX_API_SECRET/);

const clientCalls = [];
const client = createPionexClient({
  apiKey: "unit-test-key",
  apiSecret: "unit-test-secret",
  now: () => 1_700_000_000_000,
  minRequestGapMs: 0,
  fetchImpl: async (url, options) => {
    clientCalls.push({ url: String(url), options });
    return { ok: true, status: 200, json: async () => ({ result: true, data: { ok: true } }) };
  },
});
const clientResponse = await client.request({ method: "GET", path: "/api/v1/bot/orders", query: { status: "running" }, signed: true });
assert.equal(clientResponse.result, true);
assert.equal(clientCalls.length, 1);
assert.equal(clientCalls[0].options.method, "GET");
assert.equal(clientCalls[0].options.headers.Origin, "https://www.pionex.com");
assert.equal(clientCalls[0].options.headers.Referer, "https://www.pionex.com/");
assert.match(clientCalls[0].options.headers["User-Agent"], /Pionex-ReadOnly-Discovery/);
assert.equal(clientCalls[0].options.headers["PIONEX-KEY"], "unit-test-key");
const expectedClientSignature = createHmac("sha256", "unit-test-secret")
  .update("GET/api/v1/bot/orders?status=running&timestamp=1700000000000")
  .digest("hex");
assert.equal(clientCalls[0].options.headers["PIONEX-SIGNATURE"], expectedClientSignature);
assert.equal(clientCalls[0].url.includes("timestamp=1700000000000"), true);
await assert.rejects(
  () => client.request({ method: "POST", path: "/api/v1/bot/orders/futuresCombo/create", signed: true }),
  /only permits GET/,
);

const ranked = rankRolling24h(
  [
    { symbol: "AAA_USDT_PERP", contractType: "PERPETUAL", quoteCurrency: "USDT", status: "TRADING" },
    { symbol: "BBB_USDT_PERP", contractType: "PERPETUAL", quoteCurrency: "USDT", status: "TRADING" },
    { symbol: "CCC_USDT_PERP", contractType: "PERPETUAL", quoteCurrency: "USDT", status: "OFFLINE" },
    { symbol: "DDD_USDC_PERP", contractType: "PERPETUAL", quoteCurrency: "USDC", status: "TRADING" },
  ],
  [
    { symbol: "AAA_USDT_PERP", open: "100", close: "120" },
    { symbol: "BBB_USDT_PERP", open: "100", close: "80" },
    { symbol: "CCC_USDT_PERP", open: "100", close: "1" },
    { symbol: "DDD_USDC_PERP", open: "100", close: "200" },
  ],
);
assert.equal(ranked.rankingMethod.includes("rolling 24-hour"), true);
assert.deepEqual(ranked.topGainer, { symbol: "AAA_USDT_PERP", return24hPct: 20 });
assert.deepEqual(ranked.topLoser, { symbol: "BBB_USDT_PERP", return24hPct: -20 });
assert.equal(ranked.eligibleTradingPerpetuals, 2);
assert.throws(
  () => rankRolling24h(
    [{ symbol: "AAA_USDT_PERP", contractType: "PERPETUAL", quoteCurrency: "USDT", status: "TRADING" }],
    [{ symbol: "AAA_USDT_PERP", open: "0", close: "1" }],
  ),
  /No eligible symbols could be matched/,
);
assert.throws(
  () => rankRolling24h(
    [
      { symbol: "AAA_USDT_PERP", contractType: "PERPETUAL", quoteCurrency: "USDT", status: "TRADING" },
      { symbol: "AAA_USDT_PERP", contractType: "PERPETUAL", quoteCurrency: "USDT", status: "TRADING" },
    ],
    [],
  ),
  /Duplicate eligible perpetual symbol/,
);

const liveSchemaRanking = rankRolling24h(
  [
    { symbol: "AAA_USDT_PERP", type: "PERP", quoteCurrency: "USDT", status: "TRADING" },
    { symbol: "BBB_USDT_PERP", type: "PERP", quoteCurrency: "USDT", status: "TRADING" },
  ],
  [
    { symbol: "AAA_USDT_PERP", open: "100", close: "101" },
    { symbol: "BBB_USDT_PERP", open: "100", close: "99" },
  ],
);
assert.deepEqual(liveSchemaRanking.topGainer, { symbol: "AAA_USDT_PERP", return24hPct: 1 });
assert.deepEqual(liveSchemaRanking.topLoser, { symbol: "BBB_USDT_PERP", return24hPct: -1 });

const rawOrders = [
  {
    buOrderId: "DO-NOT-LEAK-ORDER-ID",
    userId: "DO-NOT-LEAK-USER-ID",
    buOrderType: "futures_combo",
    status: "running",
    base: "BTC",
    quote: "USDT",
    buOrderData: {
      legs: [
        { symbol: "BTC_USDT_PERP", side: "LONG", leverage: 2, quoteInvestment: "12345.67" },
        { symbol: "ETH_USDT_PERP", side: "SHORT", leverage: 2, quoteInvestment: "7654.32" },
      ],
      rebalanceInterval: 30,
      thresholdEnabled: false,
      privateNote: "DO-NOT-LEAK-NOTE",
    },
  },
];
let listPageCalls = 0;
const fetched = await fetchAllRunningOrders(async (request) => {
  listPageCalls++;
  assert.equal(request.method, "GET");
  assert.equal(request.path, "/api/v1/bot/orders");
  assert.equal(request.signed, true);
  assert.equal(request.query.status, "running");
  assert.equal(Object.hasOwn(request.query, "buOrderTypes"), false);
  return { result: true, data: { results: rawOrders, nextPageToken: null } };
});
assert.equal(listPageCalls, 1);
assert.equal(fetched.complete, true);
assert.equal(fetched.orders.length, 1);

const shape = describeShape(rawOrders[0].buOrderData);
assert.equal(shape.fields.legs.type, "array");
assert.equal(shape.fields.rebalanceInterval.sample, 30);
assert.equal(shape.fields.thresholdEnabled.sample, false);
assert.equal(shape.fields.privateNote.sample, undefined);
assert.equal(shape.fields.legs.itemShapes[0].fields.quoteInvestment.sample, undefined);
assert.equal(shape.fields.legs.itemShapes[0].fields.side.sample, "LONG");

const report = buildDiscoveryReport({
  checkedAt: "2026-12-21T00:00:00.000Z",
  market: ranked,
  orders: rawOrders,
  pages: 1,
  comboDetailProbe: { requestAccepted: true, returnedBuOrderType: "futures_combo" },
});
const reportText = JSON.stringify(report);
assert.equal(report.runningBotOrders.countsByBuOrderType.futures_combo, 1);
assert.equal(reportText.includes("DO-NOT-LEAK"), false);
assert.equal(reportText.includes("12345.67"), false);
assert.equal(reportText.includes("7654.32"), false);
assert.equal(reportText.includes("futures_combo"), true);

let paginationCalls = 0;
const paginated = await fetchAllRunningOrders(async (request) => {
  paginationCalls++;
  if (paginationCalls === 1) {
    assert.equal(request.query.pageToken, undefined);
    return { result: true, data: { results: [{ buOrderType: "futures_combo" }], nextPageToken: "cursor/2+" } };
  }
  assert.equal(request.query.pageToken, "cursor/2+");
  return { result: true, data: { results: [{ buOrderType: "other_combo" }], nextPageToken: null } };
});
assert.equal(paginated.pages, 2);

assert.equal(paginated.orders.length, 2);

let targetScanCalls = 0;
const targetScan = await fetchAllRunningOrders(async (request) => {
  targetScanCalls++;
  assert.equal(request.query.status, "finished");
  return {
    result: true,
    data: {
      results: targetScanCalls === 1
        ? [{ buOrderId: "8cb99e89-c7bd-4bf5-ab09-11e3604d13ce", buOrderType: "futures_combo" }]
        : [],
      nextPageToken: "another-page",
    },
  };
}, {
  status: "finished",
  stopWhen: (order) => order.buOrderId === "8cb99e89-c7bd-4bf5-ab09-11e3604d13ce",
});
assert.equal(targetScanCalls, 1);
assert.equal(targetScan.stoppedOnMatch, true);
assert.equal(targetScan.complete, false);
assert.equal(targetScan.orders.length, 1);

let cappedCalls = 0;
const cappedScan = await fetchAllRunningOrders(async () => {
  cappedCalls++;
  return {
    result: true,
    data: {
      results: [],
      nextPageToken: `cursor-${cappedCalls}`,
    },
  };
}, { status: "finished" });
assert.equal(cappedCalls, 50);
assert.equal(cappedScan.pages, 50);
assert.equal(cappedScan.complete, false);
assert.equal(cappedScan.stoppedOnMatch, false);

const filteredProbe = await fetchAllRunningOrders(async (request) => {
  assert.equal(request.query.status, "running");
  assert.equal(request.query.buOrderTypes, "futures_combo");
  return {
    result: true,
    data: {
      results: [{ buOrderId: "8cb99e89-c7bd-4bf5-ab09-11e3604d13ce", buOrderType: "futures_combo" }],
      nextPageToken: null,
    },
  };
}, { buOrderTypes: "futures_combo" });
assert.equal(filteredProbe.orders.length, 1);
assert.equal(filteredProbe.orders[0].buOrderType, "futures_combo");

await assert.rejects(
  () => fetchAllRunningOrders(async () => ({
    result: true,
    data: { results: [], nextPageToken: "same" },
  })),
  /pagination repeated a page token/,
);

const fullReport = await runDiscovery({
  now: () => new Date("2026-12-21T00:00:00.000Z"),
  request: async (request) => {
    if (request.path === "/api/v1/common/symbols") {
      return { result: true, data: { symbols: [{ symbol: "AAA_USDT_PERP", contractType: "PERPETUAL", quoteCurrency: "USDT", status: "TRADING" }] } };
    }
    if (request.path === "/api/v1/market/tickers") {
      return { result: true, data: { tickers: [{ symbol: "AAA_USDT_PERP", open: "10", close: "11" }] } };
    }
    if (request.path === "/api/v1/bot/orders") {
      return { result: true, data: { results: rawOrders, nextPageToken: null } };
    }
    throw new Error("Unexpected endpoint");
  },
});
assert.equal(fullReport.market.topGainer.symbol, "AAA_USDT_PERP");
assert.equal(fullReport.runningBotOrders.count, 1);
assert.equal(fullReport.dedicatedDetailRouteHypothesis.attempted, false);
assert.equal(fullReport.ok, true);
assert.equal(fullReport.market.ok, true);

const requestOrder = [];
const botListStatuses = [];
const reportWithoutRecognizedMarketFields = await runDiscovery({
  now: () => new Date("2026-12-21T00:00:00.000Z"),
  request: async (request) => {
    requestOrder.push(request.path);
    if (request.path === "/api/v1/bot/orders") {
      botListStatuses.push(request.query.status);
      return {
        result: true,
        data: {
          results: [{ buOrderType: "futures_combo", status: request.query.status, buOrderData: { rebalanceMinutes: 30 } }],
          nextPageToken: null,
        },
      };
    }
    if (request.path === "/api/v1/common/symbols") {
      return {
        result: true,
        data: {
          symbols: [{ symbol: "X_USDT_PERP", contractType: "PERPETUAL", quoteCurrency: "USDT", status: "ONLINE" }],
        },
      };
    }
    if (request.path === "/api/v1/market/tickers") {
      return { result: true, data: { tickers: [{ symbol: "X_USDT_PERP", open: "10", close: "11" }] } };
    }
    throw new Error("Unexpected endpoint");
  },
});
assert.deepEqual(requestOrder, [
  "/api/v1/bot/orders",
  "/api/v1/bot/orders",
  "/api/v1/common/symbols",
  "/api/v1/market/tickers",
]);
assert.deepEqual(botListStatuses, ["running", "finished"]);
assert.equal(reportWithoutRecognizedMarketFields.ok, true);
assert.equal(reportWithoutRecognizedMarketFields.runningBotOrders.count, 1);
assert.equal(reportWithoutRecognizedMarketFields.runningBotOrders.countsByBuOrderType.futures_combo, 1);
assert.equal(reportWithoutRecognizedMarketFields.dedicatedDetailRouteHypothesis.attempted, false);
assert.equal(reportWithoutRecognizedMarketFields.market.ok, false);

const rejectedDetailRouteReport = await runDiscovery({
  now: () => new Date("2026-12-21T00:00:00.000Z"),
  request: async (request) => {
    if (request.path === "/api/v1/bot/orders") {
      return { result: true, data: { results: [], nextPageToken: null } };
    }
    if (request.path === "/api/v1/common/symbols") {
      return { result: true, data: { symbols: [{ symbol: "AAA_USDT_PERP", contractType: "PERPETUAL", quoteCurrency: "USDT", status: "TRADING" }] } };
    }
    if (request.path === "/api/v1/market/tickers") {
      return { result: true, data: { tickers: [{ symbol: "AAA_USDT_PERP", open: "10", close: "11" }] } };
    }
    throw new Error("Unexpected endpoint");
  },
});
assert.equal(rejectedDetailRouteReport.dedicatedDetailRouteHypothesis.attempted, false);

assert.deepEqual(reportWithoutRecognizedMarketFields.market.symbolsResponse.observedValues.status, ["ONLINE"]);

console.log("Pionex Combo dedicated-detail-route discovery regression tests passed");
