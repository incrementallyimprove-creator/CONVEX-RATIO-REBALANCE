import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allocateNotionals, chooseAffordablePair, grossNotionalFromCollateral, orderSize, runSortinoLiveDeploy } from "./sortino-live-deploy.mjs";

assert.equal(grossNotionalFromCollateral(1), 4.5, "5x leverage should size 4.5x gross notional after a 10% collateral reserve");
assert.throws(() => grossNotionalFromCollateral(1, 5, 1), /Invalid collateral/);
assert.equal(orderSize({
  notional: 100, price: 10, baseStep: "0.01", basePrecision: 2,
  minNotional: "1", minSizeMarket: "0.01", maxSizeMarket: "100",
}).size, "10.00");
assert.deepEqual(allocateNotionals({ grossNotional: 10, longWeight: 0.8, shortWeight: 0.2, longMinimum: 1, shortMinimum: 4 }), { longNotional: 5, shortNotional: 5 });
assert.throws(() => allocateNotionals({ grossNotional: 4, longWeight: 0.8, shortWeight: 0.2, longMinimum: 1, shortMinimum: 4 }), /cannot meet both/);
assert.throws(() => orderSize({
  notional: 0.1, price: 10, baseStep: "0.01", basePrecision: 2,
  minNotional: "1", minSizeMarket: "0.01", maxSizeMarket: "100",
}), /exchange order minimum/);

const pairMeta = Object.fromEntries(["AAA_USDT_PERP", "BBB_USDT_PERP", "CCC_USDT_PERP", "DDD_USDT_PERP"].map(symbol => [symbol, {
  markPrice: 10, baseStep: "0.01", basePrecision: 2, minSizeMarket: "0.01",
  minSizeLimit: "0.01", quoteStep: "0.01", quotePrecision: 2,
  minNotional: symbol === "CCC_USDT_PERP" ? "20" : "1", maxSizeMarket: "1000", maxSizeLimit: "1000",
}]));
const affordablePair = await chooseAffordablePair({
  signal: {
    longCandidates: [{ symbol: "AAA_USDT_PERP", sortino: 10, volatility: 0.02 }, { symbol: "BBB_USDT_PERP", sortino: 9, volatility: 0.03 }],
    shortCandidates: [{ symbol: "CCC_USDT_PERP", sortino: -10, volatility: 0.08 }, { symbol: "DDD_USDT_PERP", sortino: -9, volatility: 0.09 }],
  },
  metadata: pairMeta, getRequest: async () => { throw new Error("cached market prices should be used"); }, grossNotional: 10, positionMode: "BUYSELL",
});
assert.equal(affordablePair.long.symbol, "AAA_USDT_PERP");
assert.equal(affordablePair.short.symbol, "DDD_USDT_PERP", "select next-lowest Sortino when the lowest-ranked contract minimum is unaffordable");
assert.equal(affordablePair.plans[0].price, "10.05", "entry FOK limit should allow up to 0.5% aggressive pricing");
assert.equal(affordablePair.plans[1].price, "9.95", "entry FOK limit should allow up to 0.5% aggressive pricing");

const DAY = Date.UTC(2026, 11, 22);
const symbols = ["AAA_USDT_PERP", "BBB_USDT_PERP", "CCC_USDT_PERP"];
const closes = {
  AAA_USDT_PERP: [100,103,101,106,104,109,107,112],
  BBB_USDT_PERP: [100,101,99,102,100,103,101,104],
  CCC_USDT_PERP: [100,97,99,96,98,95,97,94],
};
const settings = new Map(symbols.map(symbol => [symbol, { leverage: "3", margin: "CROSS" }]));
const orders = new Map();
let futuresFree = 0;
let mainFree = 10;
let nextOrderId = 100;
let positions = [];
let transferCount = 0;
const root = await mkdtemp(join(tmpdir(), "sortino-live-test-"));
const statePath = join(root, "last-day.txt");
const attemptStatePath = join(root, "attempted-day.txt");
const successStatePath = join(root, "deployed-day.txt");
const signalSnapshotPath = join(root, "signal.json");
await writeFile(signalSnapshotPath, JSON.stringify({
  asOfUtc: new Date(DAY).toISOString(), symbolRequestsCompleted: 482,
  long: { symbol: "AAA_USDT_PERP", sortino: 8, volatility: 0.02, inverseVolWeight: 0.6 },
  short: { symbol: "CCC_USDT_PERP", sortino: -1, volatility: 0.08, inverseVolWeight: 0.4 },
  longCandidates: [{ symbol: "AAA_USDT_PERP", sortino: 8, volatility: 0.02 }],
  shortCandidates: [{ symbol: "CCC_USDT_PERP", sortino: -1, volatility: 0.08 }],
}));
let candleRequests = 0;
const now = () => DAY + 60_000;

const getRequest = async ({ path, query = {} }) => {
  if (path === "/api/v1/common/symbols") {
    if (query.symbols) return { result: true, data: { symbols: query.symbols.split(",").map(symbol => ({
      symbol, status: "TRADING", quoteCurrency: "USDT", baseStep: "0.01",
      basePrecision: 2, minNotional: "1", minSizeMarket: "0.01", minSizeLimit: "0.01",
      quoteStep: "0.01", quotePrecision: 2, maxSizeMarket: "1000", maxSizeLimit: "1000",
    })) } };
    return { result: true, data: { symbols: symbols.map(symbol => ({
      symbol, status: "TRADING", quoteCurrency: "USDT", type: "PERP",
      baseStep: "0.01", basePrecision: 2, minNotional: "1", minSizeMarket: "0.01", minSizeLimit: "0.01",
      quoteStep: "0.01", quotePrecision: 2, maxSizeMarket: "1000", maxSizeLimit: "1000",
    })) } };
  }
  if (path === "/api/v1/market/klines") {
    candleRequests++;
    return { result: true, data: { klines: closes[query.symbol].map((close, i) => ({
      time: DAY - (8 - i) * 86_400_000, close: String(close),
    })).reverse() } };
  }
  if (path === "/api/v1/market/indexes") {
    return { result: true, data: { indexes: symbols.map(symbol => ({ symbol, markPrice: "10", updateTime: Date.now() })) } };
  }
  if (path === "/api/v1/account/balances") return { result: true, data: { balances: [{ coin: "USDT", free: String(mainFree) }] } };
  if (path === "/uapi/v1/account/balances") return { result: true, data: { balances: [{ coin: "USDT", free: String(futuresFree) }] } };
  if (path === "/uapi/v1/account/detail") return { result: true, data: { balances: [{ coin: "USDT", free: String(futuresFree), available: String(futuresFree) }] } };
  if (path === "/uapi/v1/account/positions") return { result: true, data: { positions } };
  if (path === "/uapi/v1/account/positionMode") return { result: true, data: { positionMode: "BUYSELL" } };
  if (path === "/uapi/v1/account/leverage") return { result: true, data: { symbol: query.symbol, leverage: settings.get(query.symbol).leverage } };
  if (path === "/uapi/v1/trade/isolatedMode") return { result: true, data: { symbol: query.symbol, isolatedMode: settings.get(query.symbol).margin } };
  if (path === "/uapi/v1/trade/allTriggers") return { result: true, data: { triggers: [], nextPageCursor: "" } };
  if (path === "/uapi/v1/trade/openOrders") return { result: true, data: { orders: [] } };
  if (path === "/api/v1/assets/transfer") { const error = new Error("no transfer record"); error.code = "TAPI_NO_TRANSFER_RECORD"; throw error; }
  if (path === "/uapi/v1/trade/orderByClientOrderId") {
    const order = orders.get(query.clientOrderId);
    if (!order) { const e = new Error("not found"); e.code = "NOT_FOUND"; throw e; }
    return { result: true, data: order };
  }
  throw new Error("Unexpected GET " + path);
};

const postRequest = async ({ method, path, body }) => {
  if (method === "POST" && path === "/api/v1/assets/transfer") {
    transferCount++;
    mainFree -= Number(body.amount);
    futuresFree += Number(body.amount);
    return { result: true, data: { status: "COMPLETED" } };
  }
  if (method === "POST" && path === "/uapi/v1/account/leverage") {
    settings.get(body.symbol).leverage = body.leverage;
    return { result: true, data: {} };
  }
  if (method === "POST" && path === "/uapi/v1/trade/isolatedMode") {
    settings.get(body.symbol).margin = body.isolatedMode;
    return { result: true, data: {} };
  }
  if (method === "POST" && path === "/uapi/v1/trade/order") {
    const order = { ...body, orderId: nextOrderId++, status: "CLOSED", filledSize: body.size };
    orders.set(body.clientOrderId, order);
    if (!body.reduceOnly) positions.push({ symbol: body.symbol, netSize: body.side === "BUY" ? body.size : "-" + body.size });
    return { result: true, data: { orderId: order.orderId } };
  }
  throw new Error("Unexpected POST " + path);
};

try {
  const result = await runSortinoLiveDeploy({ getRequest, postRequest, now, statePath, attemptStatePath, successStatePath, signalSnapshotPath });
  assert.equal(result.ok, true);
  assert.equal(result.executionMode, "LIVE_SORTINO_PORTFOLIO");
  assert.equal(result.leverageFiveX, true);
  assert.equal(result.leverage, 5);
  assert.equal(result.crossMargin, true);
  assert.equal(result.positionCountVerified, 2);
  assert.equal(result.botInteractions, 0);
  assert.equal(transferCount, 1);
  assert.equal(futuresFree > 0, true);
  assert.equal(["AAA_USDT_PERP", "CCC_USDT_PERP"].every(symbol => settings.get(symbol).leverage === "5" && settings.get(symbol).margin === "CROSS"), true);
  assert.equal(orders.size, 2);
  assert.equal(candleRequests, 0, "valid daily signal snapshot should avoid a duplicate full-universe scan");
  assert.equal((await readFile(attemptStatePath, "utf8")).trim(), "2026-12-22");
  assert.equal((await readFile(successStatePath, "utf8")).trim(), "2026-12-22");
  const skipped = await runSortinoLiveDeploy({ getRequest: async () => { throw new Error("must skip before API reads"); }, postRequest: async () => { throw new Error("must skip before API writes"); }, now, statePath, attemptStatePath, successStatePath, signalSnapshotPath });
  assert.equal(skipped.skipped, true);
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log("Sortino live deployment tests passed");
