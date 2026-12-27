import { createHmac } from "node:crypto";

export const BITGET_BASE_URL = "https://api.bitget.com";
export const BITGET_CATEGORY = "USDT-FUTURES";

const PUBLIC_ENDPOINTS = new Set([
  "GET /api/v3/market/time",
  "GET /api/v3/market/instruments",
  "GET /api/v3/market/candles",
]);

const PRIVATE_READ_ENDPOINTS = new Set([
  "GET /api/v3/account/settings",
  "GET /api/v3/account/assets",
  "GET /api/v3/position/current-position",
  "GET /api/v3/trade/unfilled-orders",
  "GET /api/v3/trade/history-orders",
  "GET /api/v3/trade/order-info",
  "GET /api/v3/trade/fills",
  "GET /api/v3/trade/unfilled-strategy-orders",
  "GET /api/v3/trade/history-strategy-orders",
  "GET /api/v2/spot/account/assets",
  "GET /api/v2/mix/account/accounts",
]);

const READ_ONLY_POST_ENDPOINTS = new Set([
  "POST /api/v3/account/max-open-available",
]);

const ALL_ENDPOINTS = new Set([
  ...PUBLIC_ENDPOINTS,
  ...PRIVATE_READ_ENDPOINTS,
  ...READ_ONLY_POST_ENDPOINTS,
]);

export class BitgetRequestError extends Error {
  constructor(code) {
    super(`Bitget request failed (${code})`);
    this.name = "BitgetRequestError";
    this.code = code;
  }
}

export function loadBitgetCredentials(env = process.env) {
  const credentials = {
    apiKey: env.BITGET_API_KEY,
    apiSecret: env.BITGET_API_SECRET,
    passphrase: env.BITGET_API_PASSPHRASE,
  };
  if (Object.values(credentials).some((value) => typeof value !== "string" || value.length === 0)) {
    return null;
  }
  return credentials;
}

export function serializeQuery(query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null) continue;
    params.append(key, String(value));
  }
  return params.toString();
}

export function signBitgetRequest({ timestamp, method, requestPath, queryString = "", bodyText = "", apiSecret }) {
  if (typeof apiSecret !== "string" || apiSecret.length === 0) throw new Error("Missing Bitget signing secret");
  const upperMethod = String(method).toUpperCase();
  const queryPart = queryString ? `?${queryString}` : "";
  const prehash = `${timestamp}${upperMethod}${requestPath}${queryPart}${bodyText}`;
  return createHmac("sha256", apiSecret).update(prehash, "utf8").digest("base64");
}

function safeResponseCode(value, fallback) {
  const code = typeof value === "string" ? value : fallback;
  return /^[A-Z0-9_-]{1,40}$/.test(code) ? code : fallback;
}

export function createBitgetClient({
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  baseUrl = BITGET_BASE_URL,
  timeoutMs = 10_000,
  maxClockSyncAgeMs = 60_000,
} = {}) {
  if (typeof fetchImpl !== "function") throw new Error("Fetch implementation required");
  const credentials = loadBitgetCredentials(env);
  let serverOffsetMs = null;
  let lastSyncLocalMs = null;

  async function fetchJson(url, init) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(url, { ...init, signal: controller.signal });
      if (!response) throw new BitgetRequestError("HTTP_0");
      let payload;
      try {
        payload = await response.json();
      } catch {
        throw new BitgetRequestError(response.ok ? "INVALID_JSON" : `HTTP_${Number(response.status) || 0}`);
      }
      if (!response.ok) {
        // Preserve only Bitget's safe response code; never expose its free-form message.
        throw new BitgetRequestError(safeResponseCode(payload?.code, `HTTP_${Number(response.status) || 0}`));
      }
      if (!payload || payload.code !== "00000") {
        throw new BitgetRequestError(safeResponseCode(payload?.code, "API_REJECTED"));
      }
      return payload;
    } catch (error) {
      if (error instanceof BitgetRequestError) throw error;
      if (error?.name === "AbortError") throw new BitgetRequestError("TIMEOUT");
      throw new BitgetRequestError("NETWORK_ERROR");
    } finally {
      clearTimeout(timeout);
    }
  }

  async function request({ method = "GET", path, query, body, signed = false } = {}) {
    const upperMethod = String(method).toUpperCase();
    const endpoint = `${upperMethod} ${path}`;
    if (!ALL_ENDPOINTS.has(endpoint)) throw new Error("Bitget endpoint is outside the read-only allowlist");
    if (signed && !PRIVATE_READ_ENDPOINTS.has(endpoint) && !READ_ONLY_POST_ENDPOINTS.has(endpoint)) {
      throw new Error("Signed Bitget endpoint is not an approved read operation");
    }
    if (!signed && (PRIVATE_READ_ENDPOINTS.has(endpoint) || READ_ONLY_POST_ENDPOINTS.has(endpoint))) {
      throw new Error("Private Bitget read requires authentication");
    }

    const queryString = serializeQuery(query);
    const requestTarget = `${path}${queryString ? `?${queryString}` : ""}`;
    const bodyText = body === undefined ? "" : JSON.stringify(body);
    const headers = { locale: "en-US" };
    if (upperMethod === "POST") headers["Content-Type"] = "application/json";

    if (signed) {
      if (!credentials) throw new Error("All three canonical Bitget secrets are required for private reads");
      if (serverOffsetMs === null || lastSyncLocalMs === null || now() - lastSyncLocalMs > maxClockSyncAgeMs) {
        throw new Error("Bitget server time must be synchronized before private reads");
      }
      const timestamp = String(Math.trunc(now() + serverOffsetMs));
      headers["ACCESS-KEY"] = credentials.apiKey;
      headers["ACCESS-PASSPHRASE"] = credentials.passphrase;
      headers["ACCESS-TIMESTAMP"] = timestamp;
      headers["ACCESS-SIGN"] = signBitgetRequest({
        timestamp,
        method: upperMethod,
        requestPath: path,
        queryString,
        bodyText,
        apiSecret: credentials.apiSecret,
      });
    }

    const init = { method: upperMethod, headers };
    if (upperMethod === "POST") init.body = bodyText;
    const payload = await fetchJson(`${baseUrl}${requestTarget}`, init);
    return payload;
  }

  async function syncServerTime() {
    const before = now();
    const payload = await request({ method: "GET", path: "/api/v3/market/time" });
    const after = now();
    const serverTime = Number(payload?.data?.serverTime);
    if (!Number.isSafeInteger(serverTime) || serverTime <= 0 || after - before > 5_000) {
      serverOffsetMs = null;
      lastSyncLocalMs = null;
      throw new Error("Invalid or delayed Bitget server time response");
    }
    serverOffsetMs = serverTime - Math.round((before + after) / 2);
    lastSyncLocalMs = after;
    return { synchronized: true, serverTime };
  }

  function serverNow() {
    if (serverOffsetMs === null) throw new Error("Bitget server time is not synchronized");
    return now() + serverOffsetMs;
  }

  return Object.freeze({ request, syncServerTime, serverNow, hasCredentials: credentials !== null });
}
