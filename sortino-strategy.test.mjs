import assert from "node:assert/strict";
import { calculateDailySortino, buildDailySortinoPortfolio } from "./sortino-strategy.mjs";

const DAY = 86_400_000;
const asOf = Date.UTC(2026, 11, 22);
function candlesFromCloses(closes) {
  return closes.map((close, index) => ({ time: asOf - (8 - index) * DAY, close: String(close) })).reverse();
}

const valid = candlesFromCloses([100, 102, 101, 104, 103, 106, 105, 108]);
const metric = calculateDailySortino(valid, asOf);
assert.equal(metric.eligible, true);
assert.equal(metric.observations, 7);
assert.ok(Number.isFinite(metric.sortino));
assert.ok(metric.volatility > 0);

const incomplete = calculateDailySortino(valid.slice(1), asOf);
assert.equal(incomplete.eligible, false);
assert.equal(incomplete.reason, "INCOMPLETE_DAILY_CANDLE_WINDOW");

const noDownside = candlesFromCloses([100, 101, 102, 103, 104, 105, 106, 107]);
assert.equal(calculateDailySortino(noDownside, asOf).reason, "UNDEFINED_SORTINO_OR_VOLATILITY");

const portfolio = buildDailySortinoPortfolio({
  asOf,
  symbols: [
    { symbol: "LONG_USDT_PERP" },
    { symbol: "MID_USDT_PERP" },
    { symbol: "SHORT_USDT_PERP" },
  ],
  candlesBySymbol: {
    LONG_USDT_PERP: candlesFromCloses([100, 103, 101, 106, 104, 109, 107, 112]),
    MID_USDT_PERP: candlesFromCloses([100, 101, 99, 102, 100, 103, 101, 104]),
    SHORT_USDT_PERP: candlesFromCloses([100, 97, 99, 96, 98, 95, 97, 94]),
  },
});
assert.equal(portfolio.long.symbol, "LONG_USDT_PERP");
assert.equal(portfolio.short.symbol, "SHORT_USDT_PERP");
assert.ok(Math.abs(portfolio.long.inverseVolWeight + portfolio.short.inverseVolWeight - 1) < 1e-12);
assert.ok(portfolio.long.inverseVolWeight > 0 && portfolio.short.inverseVolWeight > 0);

assert.throws(() => buildDailySortinoPortfolio({
  asOf,
  symbols: [{ symbol: "DUP_USDT_PERP" }, { symbol: "DUP_USDT_PERP" }],
  candlesBySymbol: { DUP_USDT_PERP: candlesFromCloses([100, 103, 101, 106, 104, 109, 107, 112]) },
}), /Duplicate eligible perpetual symbol/);

console.log("Daily Sortino strategy tests passed");
