import { createPionexClient } from "./pionex-api.mjs";

export const DISCOVERY_ENDPOINTS = Object.freeze({
  symbols: "/api/v1/common/symbols",
  tickers: "/api/v1/market/tickers",
  botOrders: "/api/v1/bot/orders",
  futuresComboOrder: "/api/v1/bot/orders/futuresCombo/order",
});

const DOCUMENTED_BOT_TYPES = new Set([
  "futures_grid",
  "future_hedge_grid",
  "spot_grid",
  "smart_copy",
]);
const MAX_ORDER_PAGES = 50;
const TARGET_ORDER_ID = "8cb99e89-c7bd-4bf5-ab09-11e3604d13ce";
const SAFE_VALUE_KEYS = new Set([
  "buOrderType", "status", "base", "quote", "symbol", "symbols", "contractType",
  "side", "direction", "positionSide", "strategyType", "rebalanceType", "rebalanceMode",
  "rebalanceInterval", "rebalancePeriod", "rebalanceMinutes", "rebalanceUnit",
  "rebalanceIntervalMinutes", "rebalanceIntervalSeconds", "rebalanceFrequency",
  "rebalanceCycle", "rebalanceTime", "rebalanceTrigger", "rebalanceThresholdEnabled",
  "rebalanceThresholdType", "rebalanceThreshold", "thresholdEnabled", "enableThreshold",
  "threshold", "thresholdType", "thresholdPercent", "priceDeviation", "period", "unit",
  "positionMode", "marginMode", "leverageMode", "leverage", "longSymbol", "shortSymbol",
  "longBase", "shortBase", "interval", "intervalUnit", "mode", "type", "enabled", "isEnabled",
]);

function getArray(value, label) {
  if (!Array.isArray(value)) {
    throw new Error(`Pionex ${label} response did not contain the documented array`);
  }
  return value;
}

function parseOrderPage(payload) {
  const data = payload?.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error("Pionex Bot Orders response did not contain an object in data");
  }
  const rawResults = data.results;
  const results = rawResults === null && payload.result === true
    ? []
    : getArray(rawResults, "Bot Orders results");
  const nextPageToken = data.nextPageToken ?? null;
  if (nextPageToken !== null && typeof nextPageToken !== "string") {
    throw new Error("Pionex Bot Orders nextPageToken had an unexpected type");
  }
  return { results, nextPageToken: nextPageToken || null };
}

export async function fetchAllRunningOrders(request, { buOrderTypes } = {}) {
  if (typeof request !== "function") throw new Error("fetchAllRunningOrders requires a request function");
  const allOrders = [];
  const seenTokens = new Set();
  let pageToken = null;

  for (let page = 1; page <= MAX_ORDER_PAGES; page++) {
    const query = { status: "running" };
    if (buOrderTypes) query.buOrderTypes = buOrderTypes;
    if (pageToken) query.pageToken = pageToken;
    // Deliberately omit buOrderTypes: the discovery target may be a new type
    // unknown to the public API schema or its current filter enumeration.
    const payload = await request({ method: "GET", path: DISCOVERY_ENDPOINTS.botOrders, query, signed: true });
    const parsed = parseOrderPage(payload);

    for (const order of parsed.results) {
      if (!order || typeof order !== "object" || Array.isArray(order)) {
        throw new Error(`Pionex Bot Orders page ${page} contained a malformed order`);
      }
      allOrders.push(order);
    }

    if (!parsed.nextPageToken) return { orders: allOrders, pages: page, complete: true };
    if (parsed.nextPageToken === pageToken || seenTokens.has(parsed.nextPageToken)) {
      throw new Error("Pionex Bot Orders pagination repeated a page token");
    }
    seenTokens.add(parsed.nextPageToken);
    pageToken = parsed.nextPageToken;
  }

  throw new Error(`Pionex Bot Orders exceeded the ${MAX_ORDER_PAGES}-page safety limit; discovery is incomplete`);
}

function primitiveType(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return typeof value;
}

function safePrimitiveSample(key, value) {
  if (!SAFE_VALUE_KEYS.has(key)) return undefined;
  if (typeof value === "string") return value.length <= 100 ? value : `${value.slice(0, 97)}...`;
  if (typeof value === "number" || typeof value === "boolean") return value;
  return undefined;
}

export function describeShape(value, key = "", depth = 0) {
  const type = primitiveType(value);
  if (depth >= 5) return { type, truncated: true };

  if (Array.isArray(value)) {
    const shapes = [];
    for (const entry of value.slice(0, 3)) {
      const shape = describeShape(entry, key, depth + 1);
      const encoded = JSON.stringify(shape);
      if (!shapes.some((candidate) => candidate.encoded === encoded)) {
        shapes.push({ encoded, value: shape });
      }
    }
    return {
      type: "array",
      length: value.length,
      itemShapes: shapes.map((entry) => entry.value),
    };
  }

  if (value && typeof value === "object") {
    const entries = Object.entries(value).sort(([a], [b]) => a.localeCompare(b));
    const fields = {};
    for (const [field, fieldValue] of entries.slice(0, 80)) {
      fields[field] = describeShape(fieldValue, field, depth + 1);
    }
    return {
      type: "object",
      fields,
      ...(entries.length > 80 ? { omittedFieldCount: entries.length - 80 } : {}),
    };
  }

  const sample = safePrimitiveSample(key, value);
  return sample === undefined ? { type } : { type, sample };
}

export function summarizeOrder(order, index) {
  const typeValue = typeof order.buOrderType === "string" ? order.buOrderType : null;
  return {
    index: index + 1,
    buOrderType: typeValue,
    documentedType: typeValue === null ? false : DOCUMENTED_BOT_TYPES.has(typeValue.toLowerCase()),
    status: safePrimitiveSample("status", order.status) ?? null,
    base: safePrimitiveSample("base", order.base) ?? null,
    quote: safePrimitiveSample("quote", order.quote) ?? null,
    topLevelFields: Object.keys(order).sort(),
    buOrderData: describeShape(order.buOrderData, "buOrderData"),
  };
}

export function rankRolling24h(symbolRows, tickerRows, quoteCurrency = "USDT") {
  const symbols = getArray(symbolRows, "perpetual symbols");
  const tickers = getArray(tickerRows, "24-hour tickers");
  const eligible = new Set();
  for (const row of symbols) {
    if (!row || typeof row !== "object") continue;
    const perpetualType = row.contractType === "PERPETUAL"
      || row.type === "PERP"
      || row.type === "PERPETUAL";
    if (!perpetualType || row.status !== "TRADING" || row.quoteCurrency !== quoteCurrency) continue;
    if (typeof row.symbol !== "string" || !row.symbol.trim()) continue;
    if (eligible.has(row.symbol)) throw new Error(`Duplicate eligible perpetual symbol: ${row.symbol}`);
    eligible.add(row.symbol);
  }

  const seen = new Set();
  const movers = [];
  let invalidTickerCount = 0;
  for (const ticker of tickers) {
    if (!ticker || typeof ticker !== "object" || typeof ticker.symbol !== "string" || !eligible.has(ticker.symbol)) continue;
    if (seen.has(ticker.symbol)) throw new Error(`Duplicate 24-hour ticker symbol: ${ticker.symbol}`);
    seen.add(ticker.symbol);
    const open = Number(ticker.open);
    const close = Number(ticker.close);
    if (!Number.isFinite(open) || open <= 0 || !Number.isFinite(close) || close <= 0) {
      invalidTickerCount++;
      continue;
    }
    movers.push({
      symbol: ticker.symbol,
      return24hPct: (close / open - 1) * 100,
    });
  }

  if (eligible.size === 0) throw new Error(`No TRADING PERPETUAL ${quoteCurrency} symbols were returned`);
  if (movers.length === 0) throw new Error("No eligible symbols could be matched to valid rolling 24-hour tickers");
  movers.sort((a, b) => b.return24hPct - a.return24hPct || a.symbol.localeCompare(b.symbol));

  const format = (entry) => ({
    symbol: entry.symbol,
    return24hPct: Number(entry.return24hPct.toFixed(8)),
  });
  return {
    quoteCurrency,
    rankingMethod: "Pionex rolling 24-hour ticker close/open return; not UTC daily candles",
    eligibleTradingPerpetuals: eligible.size,
    tickersReturned: tickers.length,
    matchedEligibleTickers: movers.length,
    eligibleSymbolsWithoutValidTicker: eligible.size - movers.length,
    invalidTickerCount,
    topGainer: format(movers[0]),
    topLoser: format(movers[movers.length - 1]),
  };
}

export function buildDiscoveryReport({ checkedAt, market, orders, pages, comboDetailProbe }) {
  const botTypes = {};
  for (const order of orders) {
    const type = typeof order?.buOrderType === "string" && order.buOrderType.trim()
      ? order.buOrderType.trim()
      : "<missing>";
    botTypes[type] = (botTypes[type] || 0) + 1;
  }
  return {
    reportType: "Pionex Futures Combo discovery — read only",
    checkedAt,
    queriedEndpoints: [
      `GET ${DISCOVERY_ENDPOINTS.symbols}?type=PERP&status=TRADING`,
      `GET ${DISCOVERY_ENDPOINTS.tickers}?type=PERP`,
      `GET ${DISCOVERY_ENDPOINTS.botOrders}?status=running (paginated; unfiltered control)`,
      `GET ${DISCOVERY_ENDPOINTS.futuresComboOrder}?buOrderId=[redacted] (camel-case detail-route hypothesis)`,
    ],
    safety: {
      exchangeRequestsMade: "GET only",
      tradingMutations: 0,
      botOrderTypeFilterApplied: false,
      unfilteredControlAlsoQueried: true,
      dedicatedDetailRouteProbe: "GET only; target order ID redacted",
      orderIdentifiersAndAccountIdentifiers: "redacted",
      financialAmountsAndPnL: "redacted",
    },
    market,
    dedicatedDetailRouteHypothesis: comboDetailProbe ?? { notRun: true },
    runningBotOrders: {
      complete: true,
      pages,
      count: orders.length,
      countsByBuOrderType: botTypes,
      documentedBotTypesInCurrentOpenAPI: [...DOCUMENTED_BOT_TYPES].sort(),
      orders: orders.map(summarizeOrder),
    },
  };
}

function summarizePublicCollection(payload, collectionKey, sampleFields) {
  const data = payload?.data && typeof payload.data === "object" ? payload.data : null;
  const rows = Array.isArray(data?.[collectionKey]) ? data[collectionKey] : null;
  const result = {
    dataFields: data ? Object.keys(data).sort() : [],
    collectionKey,
    collectionType: Array.isArray(data?.[collectionKey]) ? "array" : primitiveType(data?.[collectionKey]),
    rowCount: rows?.length ?? null,
    observedValues: {},
    samples: [],
  };
  if (!rows) return result;

  for (const field of sampleFields) {
    const values = [...new Set(rows
      .map((row) => row && typeof row === "object" ? row[field] : undefined)
      .filter((value) => typeof value === "string" && value.length <= 100))].sort();
    result.observedValues[field] = values.slice(0, 30);
  }
  result.samples = rows.slice(0, 5).map((row) => {
    if (!row || typeof row !== "object") return { rowType: primitiveType(row) };
    const sample = {};
    for (const field of sampleFields) {
      const value = row[field];
      if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
        sample[field] = value;
      }
    }
    sample.fields = Object.keys(row).sort();
    return sample;
  });
  return result;
}

export async function runDiscovery({ request, now = () => new Date() }) {
  if (typeof request !== "function") throw new Error("runDiscovery requires a request function");

  // Query the authenticated running-bot list first. Market-data parsing must
  // never prevent us from identifying an already-running dummy Combo bot.
  const listed = await fetchAllRunningOrders(request);

  // Test the frontend's futures_combo identifier against the likely
  // dedicated camel-case detail route used by the documented futuresGrid API.
  // This is a signed GET only; no order mutation is possible.
  let comboDetailProbe;
  try {
    const detail = await request({
      method: "GET",
      path: DISCOVERY_ENDPOINTS.futuresComboOrder,
      query: { buOrderId: TARGET_ORDER_ID },
      signed: true,
    });
    const data = detail?.data && typeof detail.data === "object" && !Array.isArray(detail.data)
      ? detail.data
      : null;
    comboDetailProbe = {
      endpoint: DISCOVERY_ENDPOINTS.futuresComboOrder,
      requestAccepted: detail?.result === true,
      responseResult: typeof detail?.result === "boolean" ? detail.result : null,
      topLevelFields: detail && typeof detail === "object" ? Object.keys(detail).sort() : [],
      dataFields: data ? Object.keys(data).sort() : [],
      returnedBuOrderType: typeof data?.buOrderType === "string" ? data.buOrderType : null,
      returnedStatus: typeof data?.status === "string" ? data.status : null,
      responseShape: data ? describeShape(data) : null,
    };
  } catch (error) {
    comboDetailProbe = {
      endpoint: DISCOVERY_ENDPOINTS.futuresComboOrder,
      requestAccepted: false,
      targetOrderIdMatched: null,
      error: {
        code: typeof error?.code === "string" ? error.code : "DETAIL_ROUTE_PROBE_FAILED",
        status: Number.isInteger(error?.status) ? error.status : null,
        message: error?.message || "Dedicated detail-route query failed",
      },
    };
  }

  const symbolsPayload = await request({
    method: "GET",
    path: DISCOVERY_ENDPOINTS.symbols,
    query: { type: "PERP", status: "TRADING" },
    signed: false,
  });
  const tickersPayload = await request({
    method: "GET",
    path: DISCOVERY_ENDPOINTS.tickers,
    query: { type: "PERP" },
    signed: false,
  });

  let market;
  try {
    market = {
      ok: true,
      ...rankRolling24h(
        symbolsPayload?.data?.symbols,
        tickersPayload?.data?.tickers,
        "USDT",
      ),
    };
  } catch (error) {
    market = {
      ok: false,
      error: {
        code: typeof error?.code === "string" ? error.code : "MARKET_DATA_SHAPE_OR_ELIGIBILITY",
        message: error?.message || "Market ranking unavailable",
      },
      symbolsResponse: summarizePublicCollection(
        symbolsPayload,
        "symbols",
        ["symbol", "contractType", "type", "quoteCurrency", "status"],
      ),
      tickersResponse: summarizePublicCollection(
        tickersPayload,
        "tickers",
        ["symbol", "open", "close", "time"],
      ),
    };
  }

  return {
    ok: true,
    ...buildDiscoveryReport({
      checkedAt: now().toISOString(),
      market,
      orders: listed.orders,
      pages: listed.pages,
      comboDetailProbe,
    }),
  };
}

async function main() {
  const apiKey = process.env.PIONEX_API_KEY;
  const apiSecret = process.env.PIONEX_API_SECRET;
  if (!apiKey || !apiSecret) {
    throw new Error("Set repository secrets PIONEX_API_KEY and PIONEX_API_SECRET");
  }
  const client = createPionexClient({ apiKey, apiSecret });
  const report = await runDiscovery({ request: client.request });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  main().catch((error) => {
    const safeError = {
      reportType: "Pionex Futures Combo discovery — read only",
      ok: false,
      error: {
        code: typeof error?.code === "string" ? error.code : "DISCOVERY_FAILED",
        status: Number.isInteger(error?.status) ? error.status : null,
        message: error?.message || "Discovery failed",
      },
    };
    process.stderr.write(`${JSON.stringify(safeError, null, 2)}\n`);
    process.exitCode = 1;
  });
}
