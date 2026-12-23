import { BITGET_CATEGORY } from "./bitget-uta-auth.mjs";
import { buildDailySortinoPortfolio } from "./sortino-strategy.mjs";

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const positiveNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : null;
};
const nonNegativeNumber = (value) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
};
const integer = (value) => Number.isInteger(Number(value)) && Number(value) >= 0;

export function parseInstrumentsResponse(payload) {
  if (!Array.isArray(payload?.data) || payload.data.length === 0) {
    throw new Error("Invalid Bitget instruments response");
  }
  const seen = new Set();
  const eligible = [];
  for (const row of payload.data) {
    if (!row || typeof row !== "object" || Array.isArray(row)) throw new Error("Malformed Bitget instrument row");
    for (const key of ["category", "symbol", "quoteCoin", "type", "status"]) {
      if (typeof row[key] !== "string" || row[key].length === 0) throw new Error("Malformed Bitget instrument metadata");
    }
    if (row.category !== BITGET_CATEGORY) throw new Error("Unexpected category in Bitget futures universe");
    if (seen.has(row.symbol)) throw new Error("Duplicate Bitget instrument symbol");
    seen.add(row.symbol);

    if (row.quoteCoin !== "USDT" || row.type !== "perpetual" || row.status !== "online") continue;
    const quantityMultiplier = positiveNumber(row.quantityMultiplier);
    const priceMultiplier = positiveNumber(row.priceMultiplier);
    const minOrderQty = positiveNumber(row.minOrderQty);
    const minOrderAmount = positiveNumber(row.minOrderAmount);
    if (!row.symbol.endsWith("USDT") || !quantityMultiplier || !priceMultiplier || !minOrderQty || !minOrderAmount
      || !integer(row.quantityPrecision) || !integer(row.pricePrecision)) {
      throw new Error("Missing required Bitget perpetual order filters");
    }
    const maxOrderQty = nonNegativeNumber(row.maxOrderQty);
    if (maxOrderQty === null) throw new Error("Invalid Bitget maximum order quantity");
    eligible.push({
      symbol: row.symbol,
      category: row.category,
      quoteCoin: row.quoteCoin,
      type: row.type,
      status: row.status,
      quantityMultiplier: String(row.quantityMultiplier),
      quantityPrecision: Number(row.quantityPrecision),
      priceMultiplier: String(row.priceMultiplier),
      pricePrecision: Number(row.pricePrecision),
      minOrderQty: String(row.minOrderQty),
      minOrderAmount: String(row.minOrderAmount),
      maxOrderQty: String(row.maxOrderQty),
      maxLeverage: row.maxLeverage === undefined ? null : String(row.maxLeverage),
    });
  }
  if (eligible.length < 2) throw new Error("Fewer than two active USDT perpetual instruments");
  return eligible;
}

export function parseHourlyCandlesResponse(payload, symbol) {
  if (!Array.isArray(payload?.data)) throw new Error(`Invalid Bitget candle response for ${symbol}`);
  const rows = [];
  const seen = new Set();
  for (const row of payload.data) {
    if (!Array.isArray(row) || row.length !== 7) throw new Error(`Malformed Bitget daily candle for ${symbol}`);
    const time = Number(row[0]);
    const open = positiveNumber(row[1]);
    const high = positiveNumber(row[2]);
    const low = positiveNumber(row[3]);
    const close = positiveNumber(row[4]);
    const baseVolume = nonNegativeNumber(row[5]);
    const quoteTurnover = nonNegativeNumber(row[6]);
    if (!Number.isSafeInteger(time) || time % HOUR_MS !== 0 || !open || !high || !low || !close
      || baseVolume === null || quoteTurnover === null || low > Math.min(open, close) || high < Math.max(open, close)) {
      throw new Error(`Invalid Bitget hourly candle values for ${symbol}`);
    }
    if (seen.has(time)) throw new Error(`Duplicate Bitget hourly candle timestamp for ${symbol}`);
    seen.add(time);
    rows.push({ time, close });
  }
  return rows.sort((a, b) => a.time - b.time);
}

export function buildUtcDailyCloses(hourlyCandles, asOf) {
  if (!Array.isArray(hourlyCandles)) throw new Error("Bitget hourly candles must be an array");
  const dayStart = Math.floor(Number(asOf) / DAY_MS) * DAY_MS;
  if (!Number.isSafeInteger(dayStart) || dayStart <= 0) throw new Error("Invalid Bitget UTC signal boundary");
  const firstExpectedHour = dayStart - 8 * DAY_MS;
  const lastExpectedHour = dayStart - HOUR_MS;
  const inWindow = hourlyCandles.filter(({ time }) => time >= firstExpectedHour && time <= lastExpectedHour);

  if (inWindow.length === 0) throw new Error("Bitget hourly candle response is empty");
  if (inWindow.at(-1).time !== lastExpectedHour) throw new Error("Bitget hourly candle response does not reach the completed UTC boundary");
  for (let i = 1; i < inWindow.length; i++) {
    if (inWindow[i].time - inWindow[i - 1].time !== HOUR_MS) {
      throw new Error("Bitget hourly candle response has an internal gap");
    }
  }

  const byTime = new Map(inWindow.map((candle) => [candle.time, candle.close]));
  const dailyCloses = [];
  for (let daysAgo = 8; daysAgo >= 1; daysAgo--) {
    const utcDay = dayStart - daysAgo * DAY_MS;
    let complete = true;
    for (let hour = 0; hour < 24; hour++) {
      if (!byTime.has(utcDay + hour * HOUR_MS)) {
        complete = false;
        break;
      }
    }
    if (complete) dailyCloses.push({ time: utcDay, close: byTime.get(utcDay + 23 * HOUR_MS) });
  }
  return dailyCloses;
}

function retryable(error) {
  return ["HTTP_429", "HTTP_500", "HTTP_502", "HTTP_503", "HTTP_504", "NETWORK_ERROR", "TIMEOUT"]
    .includes(error?.code);
}

async function retryRead(request, args, wait) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      return await request(args);
    } catch (error) {
      if (!retryable(error) || attempt === 2) throw error;
      await wait(500 * (2 ** attempt));
    }
  }
  throw new Error("Unreachable Bitget read retry state");
}

export async function fetchDailySortinoPortfolio({ request, asOf, wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms)) }) {
  if (typeof request !== "function") throw new Error("Bitget public request function required");
  const dayStart = Math.floor(Number(asOf) / DAY_MS) * DAY_MS;
  if (!Number.isSafeInteger(dayStart) || dayStart <= 0) throw new Error("Invalid Bitget signal boundary");

  const instrumentResponse = await retryRead(request, {
    method: "GET", path: "/api/v3/market/instruments", query: { category: BITGET_CATEGORY },
  }, wait);
  const instruments = parseInstrumentsResponse(instrumentResponse);
  const candlesBySymbol = {};
  for (const { symbol } of instruments) {
    const candleResponse = await retryRead(request, {
      method: "GET",
      path: "/api/v3/market/candles",
      query: {
        category: BITGET_CATEGORY,
        symbol,
        interval: "1H",
        startTime: dayStart - 8 * DAY_MS,
        endTime: dayStart - 1,
        limit: 200,
      },
    }, wait);
    candlesBySymbol[symbol] = buildUtcDailyCloses(parseHourlyCandlesResponse(candleResponse, symbol), dayStart);
  }

  const portfolio = buildDailySortinoPortfolio({ symbols: instruments, candlesBySymbol, asOf: dayStart });
  const filters = new Map(instruments.map((instrument) => [instrument.symbol, instrument]));
  return {
    signalSchemaVersion: 1,
    strategyId: "daily-sortino-signed-7d-v1",
    source: "bitget-uta-v3-public-market-data",
    ...portfolio,
    ranking: portfolio.ranking.map((item) => ({ ...item, orderFilters: filters.get(item.symbol) })),
    long: { ...portfolio.long, orderFilters: filters.get(portfolio.long.symbol) },
    short: { ...portfolio.short, orderFilters: filters.get(portfolio.short.symbol) },
  };
}
