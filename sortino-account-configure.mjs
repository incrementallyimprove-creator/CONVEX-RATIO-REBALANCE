import { createPionexClient } from "./pionex-api.mjs";
import { createPionexTradingClient } from "./pionex-trading-api.mjs";

const LEVERAGE_PATH = "/uapi/v1/account/leverage";
const MARGIN_PATH = "/uapi/v1/trade/isolatedMode";
const CONTRACT = /^[A-Z0-9]+_USDT_PERP$/;
export const DEFAULT_LEVERAGE = 5;

function requireResult(payload, label) {
  if (!payload || payload.result !== true || !payload.data || typeof payload.data !== "object") {
    throw new Error(`Invalid Pionex ${label} response`);
  }
  return payload.data;
}

function readLeverage(payload, symbol, label) {
  const data = requireResult(payload, label);
  const row = data.leverage !== undefined ? data
    : Array.isArray(data.leverages) ? data.leverages.find(item => item?.symbol === symbol) : null;
  return row?.leverage;
}

export async function configureSortinoAccount({ getRequest, postRequest, symbols, leverage = DEFAULT_LEVERAGE }) {
  if (typeof getRequest !== "function" || typeof postRequest !== "function") {
    throw new Error("Separate read-only GET and allowlisted POST request functions are required");
  }
  if (!Number.isInteger(leverage) || leverage < 1 || leverage > 125) throw new Error("Leverage must be an integer from 1 to 125");
  if (!Array.isArray(symbols) || symbols.length !== 2 || new Set(symbols).size !== 2
      || symbols.some(symbol => typeof symbol !== "string" || !CONTRACT.test(symbol))) {
    throw new Error("Exactly two distinct USDT perpetual symbols are required");
  }

  const initial = [];
  for (const symbol of symbols) {
    const [levBefore, marginBefore] = await Promise.all([
      getRequest({ method: "GET", path: LEVERAGE_PATH, query: { symbol }, signed: true }),
      getRequest({ method: "GET", path: MARGIN_PATH, query: { symbol }, signed: true }),
    ]);
    const leverage = readLeverage(levBefore, symbol, "leverage");
    const marginMode = requireResult(marginBefore, "margin mode").isolatedMode;
    if (!["string", "number"].includes(typeof leverage) || !Number.isFinite(Number(leverage))) {
      throw new Error("Unrecognized leverage response; account settings left unchanged");
    }
    if (!["CROSS", "ISOLATED"].includes(marginMode)) {
      throw new Error("Unrecognized margin mode response; account settings left unchanged");
    }
    initial.push({ symbol, leverage, marginMode });
  }

  const configured = [];
  for (const item of initial) {
    const { symbol, leverage, marginMode } = item;
    let leverageChanged = false;
    let marginChanged = false;
    if (Number(leverage) !== DEFAULT_LEVERAGE) {
      await postRequest({ method: "POST", path: LEVERAGE_PATH, body: { symbol, leverage: String(DEFAULT_LEVERAGE) } });
      leverageChanged = true;
    }
    if (marginMode !== "CROSS") {
      await postRequest({ method: "POST", path: MARGIN_PATH, body: { symbol, isolatedMode: "CROSS" } });
      marginChanged = true;
    }

    const [levAfter, marginAfter] = await Promise.all([
      getRequest({ method: "GET", path: LEVERAGE_PATH, query: { symbol }, signed: true }),
      getRequest({ method: "GET", path: MARGIN_PATH, query: { symbol }, signed: true }),
    ]);
    const verifiedLeverage = readLeverage(levAfter, symbol, "leverage verification");
    const verifiedMargin = requireResult(marginAfter, "margin verification").isolatedMode;
    if (Number(verifiedLeverage) !== DEFAULT_LEVERAGE || verifiedMargin !== "CROSS") {
      throw new Error(`Pionex did not confirm ${DEFAULT_LEVERAGE}x cross-margin settings; trading must remain disabled`);
    }
    configured.push({ symbol, leverage: DEFAULT_LEVERAGE, leverageFiveX: true, crossMargin: true, leverageChanged, marginChanged });
  }
  return { ok: true, executionMode: "ACCOUNT_SETTINGS_ONLY", exchangeOrdersPlaced: 0, botInteractions: 0, configured };
}

async function main() {
  const { PIONEX_API_KEY: apiKey, PIONEX_API_SECRET: apiSecret } = process.env;
  if (!apiKey || !apiSecret) throw new Error("Required Pionex repository secrets are unavailable");
  const symbols = [process.env.SORTINO_LONG_SYMBOL, process.env.SORTINO_SHORT_SYMBOL];
  const getClient = createPionexClient({ apiKey, apiSecret, minRequestGapMs: 350 });
  const postClient = createPionexTradingClient({ apiKey, apiSecret, minRequestGapMs: 350 });
  const report = await configureSortinoAccount({ getRequest: getClient.request, postRequest: postClient.request, symbols });
  process.stdout.write(JSON.stringify(report, null, 2) + "\n");
}

if (process.argv[1]?.endsWith("sortino-account-configure.mjs")) {
  main().catch(error => {
    process.stderr.write(JSON.stringify({
      ok: false, executionMode: "ACCOUNT_SETTINGS_ONLY",
      code: error?.code || "ACCOUNT_CONFIGURATION_FAILED",
      status: Number.isInteger(error?.status) ? error.status : null,
      message: error?.message || "Account configuration failed",
      exchangeOrdersPlaced: 0, botInteractions: 0,
    }) + "\n");
    process.exitCode = 1;
  });
}
