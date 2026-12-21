import assert from "node:assert/strict";
import { tracePionexFrontend } from "./pionex-frontend-trace.mjs";

const calls = [];
const trace = await tracePionexFrontend({
  fetchImpl: async (url, options) => {
    calls.push({ url: String(url), options });
    assert.equal(options.method, "GET");
    if (String(url).endsWith("/assets/app.abc123.js")) {
      return {
        ok: true,
        status: 200,
        text: async () => 'const h={kolFHost:"/kol-apis/fapi/v1",tradingBotApiHost:"/bot-api"}; const path="/api/v1/bot/orders/futuresCombo/order"; const combo="/futures_combo/check/"; const key="buOrderId";\n//# sourceMappingURL=app.abc123.js.map',
      };
    }
    if (String(url).endsWith("app.abc123.js.map")) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ sources: ["src/trade-runtime.ts"], sourcesContent: ['getTradeDependencyInstance().setTradeDependency({getRunTimeHost:()=>({tradingBotApiHost:"/private-bot"})})'] }) };
    }
    if (String(url).includes("/kol-apis/fapi/v1/trading_bot_order?")) {
      return { ok: true, status: 200, text: async () => JSON.stringify({ code: 0, data: { bu_order_id: "fixture-id", bu_order_type: "futures_combo", status: "running" } }) };
    }
    if (String(url).startsWith("https://www.pionex.com/")) {
      return {
        ok: true,
        status: 200,
        text: async () => '<html><script src="/assets/app.abc123.js"></script><script>const orderType="futures_combo";</script></html>',
      };
    }
    if (String(url).startsWith("https://share.pionex.com/")) {
      return { ok: true, status: 200, text: async () => "<html>public share</html>" };
    }
    throw new Error("Unexpected URL");
  },
});

assert.equal(calls.length, 4);
assert.equal(trace.pages.length, 2);
assert.equal(trace.assetsInspected, 2);
assert.equal(trace.sourceMapFindings.length, 1);
assert.equal(trace.sourceMapFindings[0].sourcesInspected, 1);
assert.equal(trace.sourceMapFindings[0].sourceFindings.length, 1);
assert.equal(trace.publicOrderProbe.attempted, false);
assert.match(trace.publicOrderProbe.reason, /HTTP 403/);
assert.equal(trace.matchedTerms.includes("futures_combo"), true);
assert.equal(trace.matchedTerms.includes("futuresCombo"), true);
assert.equal(trace.matchedTerms.includes("buOrderId"), true);
assert.equal(trace.bundleFindings[0].detailApiContexts.length > 0, true);
assert.equal(JSON.stringify(trace).includes("8cb99e89-c7bd-4bf5-ab09-11e3604d13ce"), false);
console.log("Pionex frontend ID-first reverse-trace tests passed");
