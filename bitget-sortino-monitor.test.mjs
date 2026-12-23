import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { runBitgetPublicMonitor } from "./bitget-sortino-monitor.mjs";

const DAY = 86_400_000;
const asOf = Date.UTC(2026, 11, 22);
const root = await mkdtemp(join(tmpdir(), "bitget-sortino-monitor-"));
const statePath = join(root, "state", "signal.json");
const prices = {
  AAAUSDT: [100, 103, 101, 106, 104, 109, 107, 112],
  BBBUSDT: [100, 101, 99, 102, 100, 103, 101, 104],
  CCCUSDT: [100, 97, 99, 96, 98, 95, 97, 94],
};
const instr = (symbol) => ({
  category: "USDT-FUTURES", symbol, quoteCoin: "USDT", type: "perpetual", status: "online",
  quantityMultiplier: "0.001", quantityPrecision: "3", priceMultiplier: "0.1", pricePrecision: "1",
  minOrderQty: "0.001", minOrderAmount: "5", maxOrderQty: "100000",
});
const hourlyPayload = (closes) => {
  const rows = [];
  for (let day = 0; day < 8; day++) {
    for (let hour = 0; hour < 24; hour++) {
      const close = hour === 23 ? closes[day] : closes[day] - 0.1;
      rows.push([
        String(asOf - 8 * DAY + day * DAY + hour * 3_600_000),
        String(close), String(close + 1), String(close - 1), String(close), "10", "1000",
      ]);
    }
  }
  return { data: rows.reverse() };
};
const calls = [];
const request = async ({ path, query }) => {
  calls.push(path);
  if (path === "/api/v3/market/instruments") return { data: Object.keys(prices).map(instr) };
  if (path === "/api/v3/market/candles") return hourlyPayload(prices[query.symbol]);
  throw new Error("Unexpected endpoint");
};

try {
  const result = await runBitgetPublicMonitor({ request, now: () => asOf + 30_000, statePath, wait: async () => {} });
  assert.equal(result.ok, true);
  assert.equal(result.liveTradingEnabled, false);
  assert.equal(result.signal.long.symbol, "AAAUSDT");
  assert.equal(result.signal.short.symbol, "CCCUSDT");
  assert.equal(calls.length, 4);
  const persisted = JSON.parse(await readFile(statePath, "utf8"));
  assert.equal(persisted.asOfUtc, new Date(asOf).toISOString());
  calls.length = 0;
  const cached = await runBitgetPublicMonitor({ request, now: () => asOf + 90_000, statePath });
  assert.equal(cached.cached, true);
  assert.equal(calls.length, 0);
  persisted.ranking[0].sortino = -999;
  await writeFile(statePath, JSON.stringify(persisted), "utf8");
  const rebuilt = await runBitgetPublicMonitor({ request, now: () => asOf + 120_000, statePath, wait: async () => {} });
  assert.equal(rebuilt.cached, false);
  assert.equal(calls.length, 4);
} finally {
  await rm(root, { recursive: true, force: true });
}

console.log("Bitget Sortino monitor tests passed");
