import assert from "node:assert/strict";
import { tracePionexFrontend } from "./pionex-frontend-trace.mjs";

const calls = [];
const trace = await tracePionexFrontend({
  fetchImpl: async (url, options) => {
    calls.push({ url: String(url), options });
    assert.equal(options.method, "GET");
    if (String(url).includes("app.abc123.js")) {
      return {
        ok: true,
        status: 200,
        text: async () => 'const h={kolFHost:"/kol-apis/fapi/v1"}; const path="/api/v1/bot/orders/futuresCombo/order"; const key="buOrderId";',
      };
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
assert.equal(trace.assetsInspected, 1);
assert.equal(trace.publicOrderProbe.attempted, true);
assert.equal(trace.publicOrderProbe.httpStatus, 200);
assert.equal(trace.publicOrderProbe.returnedOrderType, "futures_combo");
assert.equal(trace.publicOrderProbe.returnedStatus, "running");
assert.equal(trace.matchedTerms.includes("futures_combo"), true);
assert.equal(trace.matchedTerms.includes("futuresCombo"), true);
assert.equal(trace.matchedTerms.includes("buOrderId"), true);
assert.equal(trace.matches.some((match) => match.context.includes("/api/v1/bot/orders/futuresCombo/order")), true);
assert.equal(JSON.stringify(trace).includes("8cb99e89-c7bd-4bf5-ab09-11e3604d13ce"), false);
console.log("Pionex frontend ID-first reverse-trace tests passed");
