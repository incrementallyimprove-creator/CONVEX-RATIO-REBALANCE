import { BITGET_CATEGORY } from "./bitget-uta-auth.mjs";

const MAX_ORDER_PAGES = 4;

function invalid(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function requireObject(value, code) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid(code);
  return value;
}

function requireList(value, code) {
  if (!Array.isArray(value)) throw invalid(code);
  return value;
}

export async function readOnlyBitgetAccountPreflight({ client }) {
  if (!client || typeof client.request !== "function" || typeof client.syncServerTime !== "function") {
    throw new Error("Bitget read-only client required");
  }
  if (!client.hasCredentials) return { checked: false, skipped: true, safeToTrade: false, blocker: "BITGET_SECRETS_MISSING" };

  await client.syncServerTime();
  const settingsPayload = await client.request({ method: "GET", path: "/api/v3/account/settings", signed: true });
  const settings = requireObject(settingsPayload?.data, "ACCOUNT_SETTINGS_INVALID");
  if (!Array.isArray(settings.symbolConfigList)
    || !["one_way_mode", "hedge_mode"].includes(settings.holdMode)
    || !["unified", "hybrid"].includes(settings.accountMode)) {
    throw invalid("ACCOUNT_SETTINGS_UNSUPPORTED");
  }

  const positionPayload = await client.request({
    method: "GET", path: "/api/v3/position/current-position", query: { category: BITGET_CATEGORY }, signed: true,
  });
  const positionsData = requireObject(positionPayload?.data, "POSITIONS_INVALID");
  const positions = requireList(positionsData.list, "POSITIONS_INVALID");
  for (const position of positions) {
    requireObject(position, "POSITIONS_INVALID");
    if (typeof position.symbol !== "string" || !["long", "short"].includes(position.posSide)
      || typeof position.total !== "string" || !Number.isFinite(Number(position.total)) || Number(position.total) < 0) {
      throw invalid("POSITIONS_INVALID");
    }
  }

  const openOrders = [];
  const cursors = new Set();
  let cursor;
  for (let page = 0; page < MAX_ORDER_PAGES; page++) {
    const query = { category: BITGET_CATEGORY, limit: 100 };
    if (cursor) query.cursor = cursor;
    const payload = await client.request({
      method: "GET", path: "/api/v3/trade/unfilled-orders", query, signed: true,
    });
    const data = requireObject(payload?.data, "OPEN_ORDERS_INVALID");
    const list = requireList(data.list, "OPEN_ORDERS_INVALID");
    openOrders.push(...list);
    if (data.cursor === undefined || data.cursor === null || data.cursor === "") {
      cursor = null;
      break;
    }
    if (typeof data.cursor !== "string" || cursors.has(data.cursor)) throw invalid("OPEN_ORDERS_PAGINATION_INVALID");
    cursors.add(data.cursor);
    cursor = data.cursor;
    if (page === MAX_ORDER_PAGES - 1) throw invalid("OPEN_ORDERS_PAGINATION_INCOMPLETE");
  }

  const strategyPayload = await client.request({
    method: "GET", path: "/api/v3/trade/unfilled-strategy-orders", query: { category: BITGET_CATEGORY }, signed: true,
  });
  const strategyOrders = requireList(strategyPayload?.data, "STRATEGY_ORDERS_INVALID");
  for (const order of [...openOrders, ...strategyOrders]) requireObject(order, "OPEN_ORDERS_INVALID");

  return {
    checked: true,
    skipped: false,
    safeToTrade: false,
    publicOutputContainsAccountData: false,
    blocker: "BITGET_TRAILING_STOP_CONTRACT_UNVERIFIED",
  };
}
