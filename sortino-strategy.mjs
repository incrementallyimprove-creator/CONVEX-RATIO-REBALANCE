const DAY_MS = 86_400_000;

function finitePositive(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function utcDayStart(value) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) throw new Error("Invalid asOf timestamp");
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

function sampleStdDev(values) {
  if (values.length < 2) return null;
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
  const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

export function calculateDailySortino(candles, asOf) {
  const closeBoundary = utcDayStart(asOf);
  if (!Array.isArray(candles)) throw new Error("Candles must be an array");

  const byTime = new Map();
  for (const candle of candles) {
    const time = Number(candle?.time);
    const close = finitePositive(candle?.close);
    if (!Number.isSafeInteger(time) || close === null) continue;
    if (time < closeBoundary) {
      if (byTime.has(time)) throw new Error("Duplicate daily candle timestamp");
      byTime.set(time, close);
    }
  }

  // Seven close-to-close daily returns require eight consecutive completed
  // daily closes, ending with the candle immediately before asOf.
  const closes = [];
  for (let offset = 8; offset >= 1; offset--) {
    const time = closeBoundary - offset * DAY_MS;
    const close = byTime.get(time);
    if (close === undefined) {
      return { eligible: false, reason: "INCOMPLETE_DAILY_CANDLE_WINDOW" };
    }
    closes.push(close);
  }

  const returns = [];
  for (let i = 1; i < closes.length; i++) returns.push(closes[i] / closes[i - 1] - 1);

  const meanReturn = returns.reduce((sum, value) => sum + value, 0) / returns.length;
  const downsideDeviation = Math.sqrt(
    returns.reduce((sum, value) => sum + Math.min(value, 0) ** 2, 0) / returns.length,
  );
  const volatility = sampleStdDev(returns);

  if (!(downsideDeviation > 0) || !(volatility > 0)) {
    return { eligible: false, reason: "UNDEFINED_SORTINO_OR_VOLATILITY" };
  }

  return {
    eligible: true,
    observations: returns.length,
    sortino: meanReturn / downsideDeviation,
    volatility,
    meanDailyReturn: meanReturn,
    downsideDeviation,
  };
}

export function buildDailySortinoPortfolio({ symbols, candlesBySymbol, asOf }) {
  if (!Array.isArray(symbols) || symbols.length === 0) throw new Error("No eligible USDT perpetual symbols");
  if (!candlesBySymbol || typeof candlesBySymbol !== "object") throw new Error("Missing candle map");

  const seen = new Set();
  const ranked = [];
  const excluded = [];

  for (const item of symbols) {
    const symbol = item?.symbol;
    if (typeof symbol !== "string" || !symbol.endsWith("_USDT_PERP")) {
      excluded.push({ symbol: typeof symbol === "string" ? symbol : null, reason: "NOT_USDT_PERPETUAL" });
      continue;
    }
    if (seen.has(symbol)) throw new Error("Duplicate eligible perpetual symbol");
    seen.add(symbol);

    const metric = calculateDailySortino(candlesBySymbol[symbol], asOf);
    if (!metric.eligible) {
      excluded.push({ symbol, reason: metric.reason });
      continue;
    }
    ranked.push({ symbol, ...metric });
  }

  ranked.sort((a, b) => b.sortino - a.sortino || a.symbol.localeCompare(b.symbol));
  if (ranked.length < 2) throw new Error("Fewer than two symbols have valid seven-day Sortino and volatility");

  const long = ranked[0];
  const short = ranked[ranked.length - 1];
  if (long.symbol === short.symbol) throw new Error("Long and short symbols must be distinct");

  const inverseVolLong = 1 / long.volatility;
  const inverseVolShort = 1 / short.volatility;
  const inverseVolTotal = inverseVolLong + inverseVolShort;

  return {
    asOfUtc: new Date(utcDayStart(asOf)).toISOString(),
    window: "7 completed UTC daily close-to-close returns",
    sortinoDefinition: "mean(daily return) / RMS(min(daily return, 0)); MAR=0",
    volatilityDefinition: "sample standard deviation of the same seven daily close-to-close returns",
    eligibleUniverseCount: symbols.length,
    rankedCount: ranked.length,
    excludedCount: excluded.length,
    long: { ...long, inverseVolWeight: inverseVolLong / inverseVolTotal },
    short: { ...short, inverseVolWeight: inverseVolShort / inverseVolTotal },
    ranking: ranked,
    excluded,
  };
}
