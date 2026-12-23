import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname } from "node:path";
import { fetchDailySortinoPortfolio } from "./bitget-market-data.mjs";

const DAY_MS = 86_400_000;
const DEFAULT_STATE = "state/bitget-sortino-signal.json";
const BLOCKER = "BITGET_TRAILING_STOP_CONTRACT_UNVERIFIED";

function validCachedSignal(value, asOfUtc) {
  if (!(value?.signalSchemaVersion === 1
    && value?.strategyId === "daily-sortino-signed-7d-v1"
    && value?.asOfUtc === asOfUtc
    && Array.isArray(value?.ranking)
    && value?.ranking.length >= 2
    && Number.isInteger(value?.eligibleUniverseCount)
    && Number.isInteger(value?.rankedCount)
    && Number.isInteger(value?.excludedCount)
    && value.rankedCount === value.ranking.length
    && value.eligibleUniverseCount === value.rankedCount + value.excludedCount
    && value?.long?.symbol
    && value?.short?.symbol)) return false;

  const filtersAreValid = (filters, symbol) => filters?.symbol === symbol
    && filters?.category === "USDT-FUTURES"
    && filters?.quoteCoin === "USDT"
    && filters?.type === "perpetual"
    && filters?.status === "online"
    && Number(filters?.quantityMultiplier) > 0
    && Number(filters?.priceMultiplier) > 0
    && Number(filters?.minOrderQty) > 0
    && Number(filters?.minOrderAmount) > 0;
  for (let i = 0; i < value.ranking.length; i++) {
    const item = value.ranking[i];
    if (typeof item?.symbol !== "string" || !Number.isFinite(item.sortino)
      || !Number.isFinite(item.volatility) || item.volatility <= 0
      || !filtersAreValid(item.orderFilters, item.symbol)) return false;
    const next = value.ranking[i + 1];
    if (next && (item.sortino < next.sortino
      || (item.sortino === next.sortino && item.symbol.localeCompare(next.symbol) > 0))) return false;
  }
  const first = value.ranking[0];
  const last = value.ranking.at(-1);
  return value.long.symbol === first.symbol
    && value.short.symbol === last.symbol
    && first.symbol !== last.symbol
    && filtersAreValid(value.long.orderFilters, value.long.symbol)
    && filtersAreValid(value.short.orderFilters, value.short.symbol)
    && Number.isFinite(value.long.inverseVolWeight)
    && Number.isFinite(value.short.inverseVolWeight)
    && Math.abs(value.long.inverseVolWeight + value.short.inverseVolWeight - 1) < 1e-10;
}

async function loadSignal(path, asOfUtc) {
  try {
    const parsed = JSON.parse(await readFile(path, "utf8"));
    return validCachedSignal(parsed, asOfUtc) ? parsed : null;
  } catch (error) {
    if (error?.code === "ENOENT" || error instanceof SyntaxError) return null;
    throw error;
  }
}

async function writeAtomic(path, value) {
  await mkdir(dirname(path), { recursive: true });
  const temporary = `${path}.${randomUUID()}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", flag: "wx" });
  await rename(temporary, path);
}

export async function runBitgetPublicMonitor({ request, now, statePath = DEFAULT_STATE, wait } = {}) {
  if (typeof request !== "function" || typeof now !== "function") throw new Error("Bitget public monitor requires request and server time");
  const asOf = Math.floor(Number(now()) / DAY_MS) * DAY_MS;
  if (!Number.isSafeInteger(asOf) || asOf <= 0) throw new Error("Invalid Bitget server time");
  const asOfUtc = new Date(asOf).toISOString();
  let signal = await loadSignal(statePath, asOfUtc);
  const cached = signal !== null;

  if (!signal) {
    signal = await fetchDailySortinoPortfolio({ request, asOf, wait });
    await writeAtomic(statePath, signal);
  }

  return {
    ok: true,
    cached,
    liveTradingEnabled: false,
    executionMode: "PUBLIC_SIGNAL_AND_READ_ONLY_PREFLIGHT",
    asOfUtc,
    signal,
    executionBlockers: [BLOCKER],
  };
}

export async function main() {
  const { createBitgetClient } = await import("./bitget-uta-auth.mjs");
  const client = createBitgetClient();
  const time = await client.syncServerTime();
  const result = await runBitgetPublicMonitor({ request: client.request, now: () => time.serverTime });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (process.argv[1]?.endsWith("bitget-sortino-monitor.mjs")) {
  main().catch((error) => {
    const code = /^[A-Z0-9_-]{1,40}$/.test(error?.code ?? "") ? error.code : "BITGET_PUBLIC_MONITOR_FAILED";
    process.stderr.write(`${JSON.stringify({ ok: false, code })}\n`);
    process.exitCode = 1;
  });
}
