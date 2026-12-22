import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createPionexClient } from "./pionex-api.mjs";
import { buildDailySortinoPortfolio } from "./sortino-strategy.mjs";
const DAY = 86_400_000;
const STATE = "state/last-sortino-utc-day.txt";
const utcStart = (n) => Math.floor(n / DAY) * DAY;
async function requestWithRetry(request, args) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try { return await request(args); }
    catch (error) {
      const retryable = error?.status === 429 || (Number(error?.status) >= 500 && Number(error?.status) <= 599)
        || error?.code === "NETWORK_ERROR" || error?.code === "REQUEST_TIMEOUT";
      if (!retryable || attempt === 3) throw error;
      await new Promise(resolve => setTimeout(resolve, 1500 * (2 ** attempt)));
    }
  }
  throw new Error("Unreachable retry state");
}
const eligible = (r) => r && r.status === "TRADING" && r.quoteCurrency === "USDT"
  && (r.type === "PERP" || r.contractType === "PERPETUAL")
  && typeof r.symbol === "string" && r.symbol.endsWith("_USDT_PERP");

export async function runSortinoMonitor({ request, now = Date.now, statePath = STATE }) {
  if (typeof request !== "function") throw new Error("GET-only request function required");
  const asOf = utcStart(now());
  const asOfUtc = new Date(asOf).toISOString();
  let last = "";
  try { last = (await readFile(statePath, "utf8")).trim(); }
  catch (e) { if (e.code !== "ENOENT") throw e; }
  if (last === asOfUtc) return { ok: true, skipped: true, asOfUtc };

  const response = await requestWithRetry(request, { method: "GET", path: "/api/v1/common/symbols", query: { type: "PERP", status: "TRADING" }, signed: false });
  if (!Array.isArray(response?.data?.symbols)) throw new Error("Invalid symbols response");
  const symbols = response.data.symbols.filter(eligible);
  if (symbols.length < 2 || new Set(symbols.map(x => x.symbol)).size !== symbols.length) throw new Error("Invalid or duplicate eligible universe");

  const candlesBySymbol = {};
  for (const { symbol } of symbols) {
    const data = await requestWithRetry(request, { method: "GET", path: "/api/v1/market/klines", query: { symbol, interval: "1D", endTime: asOf - 1, limit: 8 }, signed: false });
    if (!Array.isArray(data?.data?.klines)) throw new Error("Invalid daily kline response");
    candlesBySymbol[symbol] = data.data.klines;
  }
  const portfolio = buildDailySortinoPortfolio({ symbols, candlesBySymbol, asOf });
  const report = {
    ok: true, skipped: false, executionMode: "READ_ONLY_SIGNAL_MONITOR", liveTradingEnabled: false,
    asOfUtc, symbolRequestsCompleted: symbols.length, ...portfolio,
    executionBlockers: [
      "No published Futures API operation verified for detecting and preserving active native trailing stops.",
      "Position ownership and separation from manual or unrelated bot positions are unverified.",
      "Futures API is Beta; account mode, order filters, balances and fill reconciliation require separate verification."
    ]
  };
  await mkdir("state", { recursive: true });
  await writeFile(statePath, asOfUtc + "\n", "utf8");
  return report;
}
async function main() {
  const client = createPionexClient({ minRequestGapMs: 150 });
  const report = await runSortinoMonitor({ request: client.request });
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
}
if (process.argv[1]?.endsWith("sortino-monitor.mjs")) {
  main().catch(e => {
    process.stderr.write(JSON.stringify({ ok: false, code: e.code || "SORTINO_MONITOR_FAILED", message: e.message || "Monitor failed" }) + "\n");
    process.exitCode = 1;
  });
}