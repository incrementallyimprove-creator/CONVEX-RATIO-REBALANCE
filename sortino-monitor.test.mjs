import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runSortinoMonitor } from "./sortino-monitor.mjs";
const DAY = 86400000, asOf = Date.UTC(2026, 11, 22);
const root = await mkdtemp(join(tmpdir(), "sortino-monitor-")), statePath = join(root, "state.txt");
const prices = {
  AAA_USDT_PERP: [100,103,101,106,104,109,107,112],
  BBB_USDT_PERP: [100,101,99,102,100,103,101,104],
  CCC_USDT_PERP: [100,97,99,96,98,95,97,94]
};
const calls = [];
const request = async ({method,path,query}) => {
  calls.push(path); assert.equal(method, "GET");
  if (path === "/api/v1/common/symbols") return {data:{symbols:Object.keys(prices).map(symbol=>({symbol,status:"TRADING",quoteCurrency:"USDT",type:"PERP"}))}};
  if (path === "/api/v1/market/klines") return {data:{klines:prices[query.symbol].map((close,i)=>({time:asOf-(8-i)*DAY,close:String(close)})).reverse()}};
  throw new Error("Unexpected endpoint");
};
try {
  const r = await runSortinoMonitor({request,now:()=>asOf+60000,statePath});
  assert.equal(r.liveTradingEnabled,false); assert.equal(r.long.symbol,"AAA_USDT_PERP"); assert.equal(r.short.symbol,"CCC_USDT_PERP");
  assert.equal(calls.length,4); assert.equal((await readFile(statePath,"utf8")).trim(),new Date(asOf).toISOString());
  calls.length=0;
  assert.equal((await runSortinoMonitor({request,now:()=>asOf+120000,statePath})).skipped,true);
  assert.equal(calls.length,0);
} finally { await rm(root,{recursive:true,force:true}); }
console.log("Daily Sortino monitor tests passed");