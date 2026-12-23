import assert from "node:assert/strict";
import { buildUtcDailyCloses, fetchDailySortinoPortfolio, parseHourlyCandlesResponse, parseInstrumentsResponse } from "./bitget-market-data.mjs";

const DAY = 86_400_000;
const asOf = Date.UTC(2026, 11, 22);
const instrument = (symbol, extra = {}) => ({
  category: "USDT-FUTURES", symbol, quoteCoin: "USDT", type: "perpetual", status: "online",
  quantityMultiplier: "0.001", quantityPrecision: "3", priceMultiplier: "0.1", pricePrecision: "1",
  minOrderQty: "0.001", minOrderAmount: "5", maxOrderQty: "100000", ...extra,
});
assert.deepEqual(parseInstrumentsResponse({ data: [instrument("AAAUSDT"), instrument("BBBUSDT")] }).map(x => x.symbol), ["AAAUSDT", "BBBUSDT"]);
assert.equal(parseInstrumentsResponse({ data: [instrument("AAAUSDT"), instrument("BBBUSDT"), instrument("DELIVERYUSDT", { type: "delivery" })] }).length, 2);
assert.throws(() => parseInstrumentsResponse({ data: [instrument("AAAUSDT"), instrument("AAAUSDT")] }), /Duplicate/);
assert.throws(() => parseInstrumentsResponse({ data: [instrument("AAAUSDT", { quantityMultiplier: "0" }), instrument("BBBUSDT")] }), /filters/);
assert.throws(() => parseInstrumentsResponse({ data: [{ symbol: "AAAUSDT" }] }), /metadata/);

const hourlyPayload = (dailyCloses) => {
  const rows = [];
  for (let day = 0; day < 8; day++) {
    for (let hour = 0; hour < 24; hour++) {
      const close = hour === 23 ? dailyCloses[day] : dailyCloses[day] - 0.1;
      rows.push([
        String(asOf - 8 * DAY + day * DAY + hour * 3_600_000),
        String(close), String(close + 1), String(close - 1), String(close), "10", "1000",
      ]);
    }
  }
  return { data: rows.reverse() };
};
const hourly = parseHourlyCandlesResponse(hourlyPayload([100, 101, 102, 103, 104, 105, 106, 107]), "AAAUSDT");
assert.equal(hourly.length, 192);
assert.deepEqual(buildUtcDailyCloses(hourly, asOf).map((candle) => candle.close), [100, 101, 102, 103, 104, 105, 106, 107]);
assert.throws(() => parseHourlyCandlesResponse({ data: [[String(asOf), "1", "1", "1", "1", "1"]] }, "AAAUSDT"), /Malformed/);
assert.throws(() => parseHourlyCandlesResponse({ data: [["bad", "1", "1", "1", "1", "1", "1"]] }, "AAAUSDT"), /values/);
assert.throws(() => buildUtcDailyCloses(hourly.filter((candle) => candle.time !== asOf - 3_600_000), asOf), /does not reach/);
assert.throws(() => buildUtcDailyCloses(hourly.filter((candle) => candle.time !== asOf - 10 * 3_600_000), asOf), /internal gap/);
assert.equal(buildUtcDailyCloses(hourly.filter((candle) => candle.time >= asOf - 7 * DAY), asOf).length, 7);

const prices = {
  AAAUSDT: [100, 103, 101, 106, 104, 109, 107, 112],
  BBBUSDT: [100, 101, 99, 102, 100, 103, 101, 104],
  CCCUSDT: [100, 97, 99, 96, 98, 95, 97, 94],
};
const requests = [];
const request = async ({ method, path, query }) => {
  requests.push({ method, path, query });
  if (path === "/api/v3/market/instruments") return { data: Object.keys(prices).map(symbol => instrument(symbol)) };
  if (path === "/api/v3/market/candles") return hourlyPayload(prices[query.symbol]);
  throw new Error("Unexpected request");
};
const portfolio = await fetchDailySortinoPortfolio({ request, asOf: asOf + 30_000, wait: async () => {} });
assert.equal(portfolio.long.symbol, "AAAUSDT");
assert.equal(portfolio.short.symbol, "CCCUSDT");
assert.equal(portfolio.ranking[0].orderFilters.quantityMultiplier, "0.001");
assert.equal(requests.length, 4);
assert.equal(requests[0].query.category, "USDT-FUTURES");
assert.ok(requests.slice(1).every(call => call.query.interval === "1H"
  && call.query.startTime === asOf - 8 * DAY && call.query.endTime === asOf - 1 && call.query.limit === 200));

let attempts = 0;
await assert.rejects(() => fetchDailySortinoPortfolio({
  asOf,
  request: async () => { attempts++; const e = new Error("rate limited"); e.code = "HTTP_429"; throw e; },
  wait: async () => {},
}));
assert.equal(attempts, 3);

console.log("Bitget market data tests passed");
