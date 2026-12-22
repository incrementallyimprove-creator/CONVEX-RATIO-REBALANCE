import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { runSortinoMonitor } from "./sortino-monitor.mjs";
import { runSortinoAccountPreflight } from "./sortino-account-preflight.mjs";
import { configureSortinoAccount, DEFAULT_LEVERAGE } from "./sortino-account-configure.mjs";
import { createPionexClient } from "./pionex-api.mjs";
import { createPionexTradingClient } from "./pionex-trading-api.mjs";

const DAY = 86_400_000;
const COLLATERAL_RESERVE = 0.10;
const ENTRY_SLIPPAGE = 0.005;
const MAIN_TRANSFER_RESERVE = 0;
const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
const finitePositive = value => Number.isFinite(Number(value)) && Number(value) > 0;

function usdtFree(payload, label) {
  const balances = payload?.data?.balances;
  if (!Array.isArray(balances)) throw new Error(`Invalid ${label} balance response`);
  const row = balances.find(item => item?.coin === "USDT");
  const value = Number(row?.free);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function amountToEightDecimals(value) {
  if (!Number.isFinite(value) || value <= 0) return "0.00000000";
  const units = BigInt(Math.floor(value * 100_000_000 + 1e-6));
  return `${units / 100_000_000n}.${String(units % 100_000_000n).padStart(8, "0")}`;
}

export function grossNotionalFromCollateral(collateral, leverage = DEFAULT_LEVERAGE, reserve = COLLATERAL_RESERVE) {
  if (!finitePositive(collateral) || !Number.isFinite(leverage) || leverage < 1
      || !Number.isFinite(reserve) || reserve < 0 || reserve >= 1) {
    throw new Error("Invalid collateral, leverage, or reserve inputs");
  }
  return collateral * leverage * (1 - reserve);
}

export function orderSize({ symbol, notional, price, baseStep, basePrecision, minNotional, minSize, minSizeMarket, maxSize, maxSizeMarket }) {
  const step = Number(baseStep);
  if (!finitePositive(notional) || !finitePositive(price) || !finitePositive(step)
      || !Number.isInteger(basePrecision) || basePrecision < 0 || basePrecision > 12) {
    throw new Error("Invalid Pionex market size or price metadata");
  }
  const raw = notional / price;
  const quantity = Math.floor(raw / step + 1e-10) * step;
  const size = quantity.toFixed(basePrecision);
  const actual = Number(size);
  const actualNotional = actual * price;
  if (!finitePositive(actual) || actual < Number(minSizeMarket) || actualNotional < Number(minNotional)) {
    throw new Error(`Selected contract ${symbol || "unknown"} cannot meet its exchange order minimum with available collateral`);
  }
  if (finitePositive(maxSizeMarket) && actual > Number(maxSizeMarket)) {
    throw new Error("Selected contract market-order maximum is below the required portfolio size");
  }
  return { size, notional: actualNotional };
}

export function allocateNotionals({ grossNotional, longWeight, shortWeight, longMinimum, shortMinimum }) {
  if (![grossNotional, longWeight, shortWeight, longMinimum, shortMinimum].every(Number.isFinite)
      || grossNotional <= 0 || longWeight <= 0 || shortWeight <= 0
      || longMinimum <= 0 || shortMinimum <= 0
      || Math.abs(longWeight + shortWeight - 1) > 1e-6) {
    throw new Error("Invalid inverse-volatility allocation inputs");
  }
  if (grossNotional < longMinimum + shortMinimum) {
    throw new Error("Available Futures collateral cannot meet both selected contracts' market-order minimums");
  }
  const remaining = grossNotional - longMinimum - shortMinimum;
  return {
    longNotional: longMinimum + remaining * longWeight,
    shortNotional: shortMinimum + remaining * shortWeight,
  };
}

function requiredLimitNotional(info, price) {
  const step = Number(info.baseStep);
  const minimum = Math.max(Number(info.minNotional), Number(info.minSizeLimit) * price);
  return minimum + step * price;
}

export function buildLimitPrice(info, side, slippage = 0.001) {
  const mark = Number(info.markPrice);
  const step = Number(info.quoteStep);
  const precision = Number(info.quotePrecision);
  if (!finitePositive(mark) || !finitePositive(step) || !Number.isInteger(precision)) {
    throw new Error("Selected contract is missing valid limit-price precision metadata");
  }
  const cap = finitePositive(info.maxImpactLimit) ? Math.min(slippage, Number(info.maxImpactLimit)) : slippage;
  const raw = mark * (side === "BUY" ? 1 + cap : 1 - cap);
  const units = side === "BUY" ? Math.ceil(raw / step - 1e-10) : Math.floor(raw / step + 1e-10);
  return (units * step).toFixed(precision);
}

async function ensureMainFundsTransferred({ getRequest, postRequest, now }) {
  const main = await getRequest({ method: "GET", path: "/api/v1/account/balances", query: {}, signed: true });
  const mainFree = usdtFree(main, "main-account");
  if (!(mainFree > 0)) return { transferred: false };

  const amount = amountToEightDecimals(mainFree * (1 - MAIN_TRANSFER_RESERVE));
  if (!(Number(amount) > 0)) return { transferred: false };
  const day = new Date(Math.floor(now() / DAY) * DAY).toISOString().slice(0, 10).replaceAll("-", "");
  const clientId = `sortino-fund-${day}-${amount.replace(".", "")}`;

  const readTransfer = async () => {
    try {
      const response = await getRequest({
        method: "GET", path: "/api/v1/assets/transfer",
        query: { clientId }, signed: true,
      });
      const record = response?.data;
      return record && typeof record === "object" && Object.keys(record).length > 0 ? record : null;
    } catch (error) {
      if (error?.status === 404 || ["NOT_FOUND", "TRANSFER_NOT_FOUND", "RECORD_NOT_FOUND", "TAPI_NO_TRANSFER_RECORD", "API_RESULT_FALSE", "PARAMETER_ERROR"].includes(error?.code)) return null;
      throw error;
    }
  };

  let transfer = await readTransfer();
  if (transfer && (transfer.clientId !== clientId || transfer.fromAccount !== "MAIN"
      || transfer.toAccount !== "TRADE" || transfer.currency !== "USDT")) {
    throw new Error("Existing transfer idempotency record does not match the requested futures funding transfer");
  }
  if (!transfer) {
    try {
      const response = await postRequest({
        method: "POST", path: "/api/v1/assets/transfer",
        body: {
          fromAccount: "MAIN", toAccount: "TRADE", currency: "USDT",
          amount, clientId, comment: "Sortino futures collateral",
        },
      });
      transfer = response?.data;
    } catch (error) {
      transfer = await readTransfer();
      if (!transfer) throw error;
    }
    if (!transfer || !["COMPLETED", "PROCESSING"].includes(transfer.status)) {
      throw new Error("Pionex did not confirm the internal futures funding transfer");
    }
  }
  if (transfer.status === "FAILED") throw new Error("The internal futures funding transfer failed");
  for (let attempt = 0; transfer.status === "PROCESSING" && attempt < 15; attempt++) {
    await sleep(1000);
    transfer = await readTransfer() || transfer;
  }
  if (transfer.status !== "COMPLETED") throw new Error("Internal futures funding transfer is not yet confirmed");
  return { transferred: true };
}

export async function loadSignalSnapshot(path, now = Date.now) {
  try {
    const snapshot = JSON.parse(await readFile(path, "utf8"));
    const expectedAsOf = new Date(Math.floor(now() / DAY) * DAY).toISOString();
    const long = snapshot?.long;
    const short = snapshot?.short;
    const validSymbol = value => typeof value === "string" && /^[A-Z0-9]+_USDT_PERP$/.test(value);
    const validCandidate = item => validSymbol(item?.symbol)
      && Number.isFinite(Number(item?.sortino)) && finitePositive(item?.volatility);
    const validLeg = leg => validCandidate(leg) && finitePositive(leg?.inverseVolWeight);
    const weights = Number(long?.inverseVolWeight) + Number(short?.inverseVolWeight);
    const longCandidates = Array.isArray(snapshot?.longCandidates)
      ? snapshot.longCandidates.filter(validCandidate) : [long].filter(validCandidate);
    const shortCandidates = Array.isArray(snapshot?.shortCandidates)
      ? snapshot.shortCandidates.filter(validCandidate) : [short].filter(validCandidate);
    if (snapshot?.asOfUtc !== expectedAsOf || Number(snapshot?.symbolRequestsCompleted) < 100
        || !validLeg(long) || !validLeg(short) || long.symbol === short.symbol
        || Math.abs(weights - 1) > 1e-6 || longCandidates.length === 0 || shortCandidates.length === 0) return null;
    return { ok: true, skipped: false, asOfUtc: snapshot.asOfUtc, long, short, longCandidates, shortCandidates };
  } catch (error) {
    if (error?.code === "ENOENT" || error instanceof SyntaxError) return null;
    throw error;
  }
}

async function waitForFuturesCollateral({ getRequest }) {
  for (let attempt = 0; attempt < 15; attempt++) {
    const balances = await getRequest({ method: "GET", path: "/uapi/v1/account/balances", query: {}, signed: true });
    const free = usdtFree(balances, "futures");
    if (free > 0) return free;
    await sleep(1000);
  }
  throw new Error("No available USDT collateral was confirmed in the Futures account");
}

async function fetchMarketMetadata({ getRequest }) {
  const [symbolsResponse, indexesResponse] = await Promise.all([
    getRequest({
      method: "GET", path: "/api/v1/common/symbols",
      query: { type: "PERP", status: "TRADING" }, signed: false,
    }),
    getRequest({ method: "GET", path: "/api/v1/market/indexes", query: {}, signed: false }),
  ]);
  const rows = symbolsResponse?.data?.symbols;
  const indexes = indexesResponse?.data?.indexes;
  if (!Array.isArray(rows) || !Array.isArray(indexes)) {
    throw new Error("Invalid perpetual-universe market metadata or index-price response");
  }
  const indexBySymbol = new Map(indexes.map(item => [item.symbol, item]));
  const result = {};
  let eligibleSymbolCount = 0;
  let freshIndexCount = 0;
  for (const info of rows) {
    if (typeof info?.symbol !== "string" || !/^[A-Z0-9]+_USDT_PERP$/.test(info.symbol)
        || info.status !== "TRADING" || info.quoteCurrency !== "USDT"
        || !finitePositive(info.baseStep) || !finitePositive(info.minNotional)
        || !finitePositive(info.minSizeLimit) || !finitePositive(info.quoteStep)
        || !Number.isInteger(info.quotePrecision) || !Number.isInteger(info.basePrecision)) continue;
    eligibleSymbolCount++;
    const index = indexBySymbol.get(info.symbol);
    let updateTime = Number(index?.updateTime);
    if (updateTime > 0 && updateTime < 1_000_000_000_000) updateTime *= 1000;
    const age = Date.now() - updateTime;
    if (!finitePositive(index?.markPrice) || !Number.isFinite(updateTime)
        || age > 60_000 || age < -60_000) continue;
    freshIndexCount++;
    result[info.symbol] = { ...info, markPrice: Number(index.markPrice) };
  }
  if (Object.keys(result).length === 0) {
    throw new Error(`No eligible live market metadata (symbolRows=${rows.length}, indexRows=${indexes.length}, eligibleSymbols=${eligibleSymbolCount}, freshIndexes=${freshIndexCount})`);
  }
  return result;
}

export function chooseAffordablePair({ signal, metadata, grossNotional, positionMode }) {
  const longCandidates = signal.longCandidates || [signal.long];
  const shortCandidates = signal.shortCandidates || [signal.short];
  let cheapestPair = null;

  for (const longCandidate of longCandidates) {
    const longBase = metadata[longCandidate?.symbol];
    if (!longBase) continue;
    for (const shortCandidate of shortCandidates) {
      if (!shortCandidate || longCandidate.symbol === shortCandidate.symbol) continue;
      const shortBase = metadata[shortCandidate.symbol];
      if (!shortBase) continue;
      const longInfo = longBase;
      const shortInfo = shortBase;
      if (!finitePositive(longInfo.markPrice) || !finitePositive(shortInfo.markPrice)) continue;
      const longPrice = buildLimitPrice(longInfo, "BUY", ENTRY_SLIPPAGE);
      const shortPrice = buildLimitPrice(shortInfo, "SELL", ENTRY_SLIPPAGE);
      const longMinimum = requiredLimitNotional(longInfo, Number(longPrice));
      const shortMinimum = requiredLimitNotional(shortInfo, Number(shortPrice));
      const combinedMinimum = longMinimum + shortMinimum;
      if (!cheapestPair || combinedMinimum < cheapestPair.combinedMinimum) {
        cheapestPair = { long: longCandidate.symbol, short: shortCandidate.symbol, combinedMinimum };
      }
      if (grossNotional < combinedMinimum) continue;
      const invLong = 1 / Number(longCandidate.volatility);
      const invShort = 1 / Number(shortCandidate.volatility);
      const weightLong = invLong / (invLong + invShort);
      const weightShort = invShort / (invLong + invShort);
      try {
        const allocations = allocateNotionals({
          grossNotional, longWeight: weightLong, shortWeight: weightShort,
          longMinimum,
          shortMinimum,
        });
        const longSize = orderSize({
          symbol: longCandidate.symbol, notional: allocations.longNotional,
          price: Number(longPrice), baseStep: longInfo.baseStep,
          basePrecision: longInfo.basePrecision, minNotional: longInfo.minNotional,
          minSize: longInfo.minSizeLimit, maxSize: longInfo.maxSizeLimit,
        });
        const shortSize = orderSize({
          symbol: shortCandidate.symbol, notional: allocations.shortNotional,
          price: Number(shortPrice), baseStep: shortInfo.baseStep,
          basePrecision: shortInfo.basePrecision, minNotional: shortInfo.minNotional,
          minSize: shortInfo.minSizeLimit, maxSize: shortInfo.maxSizeLimit,
        });
        const plans = [
          { symbol: longCandidate.symbol, side: "BUY", positionSide: positionMode === "BUYSELL" ? "BOTH" : "LONG", type: "FOK", price: longPrice, marketInfo: longInfo, weight: weightLong, targetNotional: allocations.longNotional, size: longSize.size, estimatedNotional: longSize.notional, label: "long", sortino: longCandidate.sortino },
          { symbol: shortCandidate.symbol, side: "SELL", positionSide: positionMode === "BUYSELL" ? "BOTH" : "SHORT", type: "FOK", price: shortPrice, marketInfo: shortInfo, weight: weightShort, targetNotional: allocations.shortNotional, size: shortSize.size, estimatedNotional: shortSize.notional, label: "short", sortino: shortCandidate.sortino },
        ];
        const actualGross = plans.reduce((sum, item) => sum + item.estimatedNotional, 0);
        for (const plan of plans) plan.allocatedWeight = plan.estimatedNotional / actualGross;
        return { long: { ...longCandidate, inverseVolWeight: weightLong }, short: { ...shortCandidate, inverseVolWeight: weightShort }, plans };
      } catch { /* Try the next ranked, affordable pair without changing account objects. */ }
    }
  }
  const longMetadataMatches = longCandidates.filter(item => metadata[item.symbol]).length;
  const shortMetadataMatches = shortCandidates.filter(item => metadata[item.symbol]).length;
  const detail = cheapestPair
    ? `; lowest combined limit-order minimum is ${cheapestPair.combinedMinimum.toFixed(4)} USDT for ${cheapestPair.long} / ${cheapestPair.short}`
    : `; no candidate pair has matching live metadata (longMatches=${longMetadataMatches}/${longCandidates.length}, shortMatches=${shortMetadataMatches}/${shortCandidates.length}, metadataSymbols=${Object.keys(metadata).length}, sampleLong=${longCandidates[0]?.symbol || "none"}, sampleShort=${shortCandidates[0]?.symbol || "none"}, sampleMetadata=${Object.keys(metadata).slice(0, 3).join(",") || "none"})`;
  throw new Error(`No ranked long/short pair meets both exchange limit-order minimums with available collateral${detail}`);
}

async function assertNoOpenOrders({ getRequest, symbols }) {
  for (const symbol of symbols) {
    const response = await getRequest({
      method: "GET", path: "/uapi/v1/trade/openOrders",
      query: { symbol, limit: 500 }, signed: true,
    });
    const orders = response?.data?.orders;
    if (!Array.isArray(orders)) throw new Error("Invalid open-order response");
    if (orders.length > 0) throw new Error("Existing open orders detected on a selected contract; none were modified");
  }
}

async function getOrderByClientId({ getRequest, symbol, clientOrderId }) {
  return getRequest({
    method: "GET", path: "/uapi/v1/trade/orderByClientOrderId",
    query: { symbol, clientOrderId }, signed: true,
  });
}

async function pollOrder({ getRequest, symbol, clientOrderId }) {
  let order = null;
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const response = await getOrderByClientId({ getRequest, symbol, clientOrderId });
      order = response?.data || order;
      if (order?.status === "CLOSED") return order;
    } catch (error) {
      if (!["NOT_FOUND", "ORDER_NOT_FOUND", "API_RESULT_FALSE"].includes(error?.code)) throw error;
    }
    await sleep(500);
  }
  if (order?.status === "OPEN" && order?.orderId !== undefined) {
    throw new Error("FOK limit order remains open after the confirmation window");
  }
  throw new Error("FOK limit order execution could not be confirmed");
}

function makeOrder({ symbol, side, positionSide, size, price, type, clientOrderId }) {
  return {
    symbol, side, positionSide, type, size, price,
    reduceOnly: false, clientOrderId,
  };
}

async function cancelOwnOrder({ postRequest, getRequest, symbol, order }) {
  if (order?.status !== "OPEN" || order?.orderId === undefined) return order;
  await postRequest({ method: "DELETE", path: "/uapi/v1/trade/order", body: { symbol, orderId: order.orderId } });
  return pollOrder({ getRequest, symbol, clientOrderId: order.clientOrderId });
}

async function closeOwnFill({ postRequest, getRequest, symbol, marketInfo, positionMode, positionSide, side, filledSize, clientOrderId }) {
  if (!finitePositive(filledSize)) return;
  const closeSide = side === "BUY" ? "SELL" : "BUY";
  const body = {
    symbol, side: closeSide, type: "FOK", size: String(filledSize), price: buildLimitPrice(marketInfo, closeSide, 0.005),
    positionSide: positionMode === "BUYSELL" ? "BOTH" : positionSide,
    reduceOnly: positionMode === "BUYSELL",
    clientOrderId: `${clientOrderId}-close`,
  };
  await postRequest({ method: "POST", path: "/uapi/v1/trade/order", body });
  const closeRecord = await pollOrder({ getRequest, symbol, clientOrderId: body.clientOrderId });
  if (Number(closeRecord.filledSize) < Number(filledSize) * (1 - 1e-8)) {
    throw new Error("Automatic flattening order did not fully close the confirmed partial fill");
  }
}

export async function runSortinoLiveDeploy({
  getRequest, postRequest, now = Date.now,
  statePath = "/tmp/sortino-live-deploy-last-day.txt",
  attemptStatePath = "/tmp/sortino-live-attempted-day.txt",
  successStatePath = "/tmp/sortino-live-deployed-day.txt",
  signalSnapshotPath = "state/last-sortino-signal.json",
}) {
  if (typeof getRequest !== "function" || typeof postRequest !== "function") {
    throw new Error("Read-only and allowlisted trading clients are required");
  }
  const dayStart = Math.floor(now() / DAY) * DAY;
  const dayKey = new Date(dayStart).toISOString().slice(0, 10);
  for (const path of [successStatePath, attemptStatePath]) {
    try {
      if ((await readFile(path, "utf8")).trim() === dayKey) {
        return { ok: true, skipped: true, executionMode: "LIVE_SORTINO_PORTFOLIO", reason: "UTC_DAY_ALREADY_DEPLOYED_OR_ATTEMPTED", botInteractions: 0 };
      }
    } catch (error) { if (error?.code !== "ENOENT") throw error; }
  }
  const signal = await loadSignalSnapshot(signalSnapshotPath, now) || await runSortinoMonitor({
    request: getRequest, now, statePath,
  });
  if (!signal.ok || signal.skipped || !signal.long?.symbol || !signal.short?.symbol) {
    throw new Error("A fresh completed-daily-candle Sortino portfolio is unavailable");
  }

  const account = await runSortinoAccountPreflight({ request: getRequest, symbols: [] });
  if (account.activePositionCount !== 0 || !account.positionClosurePermitted) {
    throw new Error("Open positions exist; ownership is not inferred and no position will be closed");
  }
  await ensureMainFundsTransferred({ getRequest, postRequest, now });
  const collateral = await waitForFuturesCollateral({ getRequest });

  const metadata = await fetchMarketMetadata({ getRequest });
  const chosen = chooseAffordablePair({
    signal, metadata, grossNotional: grossNotionalFromCollateral(collateral),
    positionMode: account.positionMode,
  });
  const symbols = [chosen.long.symbol, chosen.short.symbol];

  const preflight = await runSortinoAccountPreflight({ request: getRequest, symbols });
  if (preflight.activePositionCount !== 0 || !preflight.positionClosurePermitted) {
    throw new Error("Open positions appeared during deployment; none were closed");
  }
  if (preflight.symbolSettings.some(item => item.activeTriggerCount > 0)) {
    throw new Error("Active trigger orders exist on a selected contract; none were modified");
  }
  await assertNoOpenOrders({ getRequest, symbols });

  await configureSortinoAccount({ getRequest, postRequest, symbols });
  const verified = await runSortinoAccountPreflight({ request: getRequest, symbols });
  if (verified.activePositionCount !== 0 || !verified.positionClosurePermitted
      || verified.symbolSettings.some(item => !item.leverageFiveX || !item.crossMargin || item.activeTriggerCount > 0)) {
    throw new Error("Final account settings or position checks failed; no live orders were placed");
  }
  await assertNoOpenOrders({ getRequest, symbols });

  const plans = chosen.plans;
  const day = new Date(Math.floor(now() / DAY) * DAY).toISOString().slice(0, 10).replaceAll("-", "");
  const orders = plans.map(plan => makeOrder({
    symbol: plan.symbol, side: plan.side, positionSide: plan.positionSide,
    size: plan.size, price: plan.price, type: plan.type, clientOrderId: `sortino-${day}-${plan.label}`,
  }));

  await mkdir(dirname(attemptStatePath), { recursive: true });
  await writeFile(attemptStatePath, dayKey + "\n", "utf8");
  const results = await Promise.allSettled(orders.map(body =>
    postRequest({ method: "POST", path: "/uapi/v1/trade/order", body }),
  ));
  const acknowledgements = results.map((result, index) => ({
    ok: result.status === "fulfilled",
    symbol: plans[index].symbol,
    clientOrderId: orders[index].clientOrderId,
    error: result.status === "rejected" ? result.reason : null,
  }));

  const settled = await Promise.all(orders.map(async (order, index) => {
    try {
      const ack = results[index];
      if (ack.status === "rejected") {
        try {
          const existing = await getOrderByClientId({ getRequest, symbol: order.symbol, clientOrderId: order.clientOrderId });
          return { order, state: "unknown", record: existing?.data || null };
        } catch { return { order, state: "failed", record: null, error: ack.reason }; }
      }
      const record = await pollOrder({ getRequest, symbol: order.symbol, clientOrderId: order.clientOrderId });
      return { order, state: "closed", record };
    } catch (error) {
      try {
        const existing = await getOrderByClientId({ getRequest, symbol: order.symbol, clientOrderId: order.clientOrderId });
        const record = await cancelOwnOrder({ postRequest, getRequest, symbol: order.symbol, order: existing?.data });
        return { order, state: "closed", record, error };
      } catch {
        return { order, state: "unknown", record: null, error };
      }
    }
  }));

  const complete = settled.every((item, index) =>
    item.state === "closed" && item.record?.status === "CLOSED"
    && Number(item.record.filledSize) >= Number(plans[index].size) * (1 - 1e-8),
  );
  if (!complete) {
    for (let index = 0; index < settled.length; index++) {
      const item = settled[index];
      const filled = Number(item.record?.filledSize || 0);
      if (filled > 0) {
        try {
          await closeOwnFill({
            postRequest, getRequest, symbol: plans[index].symbol,
            marketInfo: plans[index].marketInfo,
            positionMode: verified.positionMode, positionSide: plans[index].positionSide,
            side: plans[index].side, filledSize: item.record.filledSize,
            clientOrderId: orders[index].clientOrderId,
          });
        } catch {
          throw new Error("A partial live fill could not be automatically flattened; account requires immediate review");
        }
      }
    }
    const rollback = await getRequest({ method: "GET", path: "/uapi/v1/account/positions", query: {}, signed: true });
    const residual = rollback?.data?.positions;
    if (!Array.isArray(residual) || residual.some(position => symbols.includes(position?.symbol) && Number(position?.netSize) !== 0)) {
      throw new Error("A strategy leg remains open after rollback; immediate account review is required");
    }
    await assertNoOpenOrders({ getRequest, symbols });
    const outcomes = settled.map((item, index) => ({
      symbol: plans[index].symbol,
      state: item.state,
      status: item.record?.status || null,
      fillRatio: Number.isFinite(Number(item.record?.filledSize))
        ? Math.max(0, Math.min(1, Number(item.record.filledSize) / Number(plans[index].size)))
        : null,
      errorCode: typeof item.error?.code === "string" ? item.error.code : null,
      errorStatus: Number.isInteger(item.error?.status) ? item.error.status : null,
    }));
    throw new Error("Both strategy legs did not fill completely; rollback and open-order checks passed (" + JSON.stringify(outcomes) + ")");
  }

  const finalPositions = await getRequest({
    method: "GET", path: "/uapi/v1/account/positions", query: {}, signed: true,
  });
  if (!Array.isArray(finalPositions?.data?.positions)) throw new Error("Final position verification response is invalid");
  const matching = finalPositions.data.positions.filter(position => symbols.includes(position?.symbol) && Number(position?.netSize) !== 0);
  if (matching.length !== 2 || symbols.some(symbol => !matching.some(position => position.symbol === symbol))) {
    throw new Error("Order fills were confirmed but final positions did not reconcile to both strategy legs");
  }

  await mkdir(dirname(successStatePath), { recursive: true });
  await writeFile(successStatePath, dayKey + "\n", "utf8");
  return {
    ok: true, skipped: false, executionMode: "LIVE_SORTINO_PORTFOLIO",
    signalAsOfUtc: signal.asOfUtc,
    long: { symbol: plans[0].symbol, side: plans[0].side, sortino: plans[0].sortino, targetInverseVolWeight: plans[0].weight, allocatedWeight: plans[0].allocatedWeight, filled: true },
    short: { symbol: plans[1].symbol, side: plans[1].side, sortino: plans[1].sortino, targetInverseVolWeight: plans[1].weight, allocatedWeight: plans[1].allocatedWeight, filled: true },
    leverage: DEFAULT_LEVERAGE, leverageFiveX: true, crossMargin: true,
    positionCountVerified: matching.length,
    botInteractions: 0, privateAccountDataEmitted: false,
  };
}

async function main() {
  const { PIONEX_API_KEY: apiKey, PIONEX_API_SECRET: apiSecret } = process.env;
  if (!apiKey || !apiSecret) throw new Error("Required Pionex repository secrets are unavailable");
  const getClient = createPionexClient({ apiKey, apiSecret, minRequestGapMs: 200 });
  const postClient = createPionexTradingClient({ apiKey, apiSecret, minRequestGapMs: 350 });
  const report = await runSortinoLiveDeploy({
    getRequest: getClient.request, postRequest: postClient.request,
    attemptStatePath: "state/last-sortino-live-attempt.txt",
    successStatePath: "state/last-sortino-live-deployed.txt",
  });
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
}

if (process.argv[1]?.endsWith("sortino-live-deploy.mjs")) {
  main().catch(error => {
    process.stderr.write(JSON.stringify({
      ok: false, executionMode: "LIVE_SORTINO_PORTFOLIO",
      code: error?.code || "SORTINO_LIVE_DEPLOY_FAILED",
      status: Number.isInteger(error?.status) ? error.status : null,
      message: error?.message || "Live Sortino deployment failed",
      botInteractions: 0, privateAccountDataEmitted: false,
    }) + "\n");
    process.exitCode = 1;
  });
}
