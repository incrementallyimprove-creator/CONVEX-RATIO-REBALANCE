import { createHmac } from "node:crypto";

const API_BASE_URL = "https://api.pionex.com";
const ALLOWED_POST_PATHS = new Set([
  "/uapi/v1/account/leverage",
  "/uapi/v1/trade/isolatedMode",
  "/uapi/v1/trade/order",
  "/api/v1/assets/transfer",
]);
const DEFAULT_HEADERS = Object.freeze({
  Accept: "application/json",
  "Content-Type": "application/json",
  "User-Agent": "Mozilla/5.0 (compatible; Pionex-Sortino-Trading/1.0)",
  Origin: "https://www.pionex.com",
  Referer: "https://www.pionex.com/",
});

const ALLOWED_DELETE_PATHS = new Set(["/uapi/v1/trade/order"]);

export function buildSignedPost(path, body, apiSecret, timestamp) {
  if (typeof path !== "string" || !ALLOWED_POST_PATHS.has(path)) {
    throw new Error("Pionex trading client does not permit this POST endpoint");
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new Error("Pionex POST body must be a JSON object");
  }
  if (typeof apiSecret !== "string" || apiSecret.length === 0) {
    throw new Error("PIONEX_API_SECRET is required for signed requests");
  }
  if (!Number.isSafeInteger(Number(timestamp)) || Number(timestamp) <= 0) {
    throw new Error("A positive millisecond timestamp is required");
  }
  const bodyText = JSON.stringify(body);
  const query = `timestamp=${timestamp}`;
  const signature = createHmac("sha256", apiSecret)
    .update(`POST${path}?${query}${bodyText}`)
    .digest("hex");
  return { queryString: `?${query}`, bodyText, signature };
}

export function createPionexTradingClient({
  apiKey,
  apiSecret,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  minRequestGapMs = 350,
  timeoutMs = 15_000,
} = {}) {
  if (typeof fetchImpl !== "function") throw new Error("A Fetch-compatible implementation is required");
  if (typeof now !== "function") throw new Error("A clock function is required");
  let lastRequestAt = 0;

  async function request({ method = "POST", path, body } = {}) {
    const allowed = method === "POST" ? ALLOWED_POST_PATHS.has(path)
      : method === "DELETE" ? ALLOWED_DELETE_PATHS.has(path) : false;
    if (!allowed) throw new Error("Trading client permits only explicitly allowlisted Pionex POST/DELETE endpoints");
    if (!apiKey || !apiSecret) throw new Error("PIONEX_API_KEY and PIONEX_API_SECRET are required");
    const elapsed = now() - lastRequestAt;
    if (elapsed < minRequestGapMs) {
      await new Promise((resolve) => setTimeout(resolve, minRequestGapMs - elapsed));
    }
    lastRequestAt = now();
    const timestamp = now();
    const bodyText = JSON.stringify(body);
    if (!body || typeof body !== "object" || Array.isArray(body)) throw new Error("Pionex request body must be a JSON object");
    const queryString = `?timestamp=${timestamp}`;
    const signature = createHmac("sha256", apiSecret).update(`${method}${path}${queryString}${bodyText}`).digest("hex");
    let response;
    try {
      response = await fetchImpl(`${API_BASE_URL}${path}${queryString}`, {
        method,
        headers: { ...DEFAULT_HEADERS, "PIONEX-KEY": apiKey, "PIONEX-SIGNATURE": signature },
        body: bodyText,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const wrapped = new Error(error?.name === "TimeoutError" || error?.name === "AbortError"
        ? "Pionex POST request timed out"
        : "Pionex POST request failed at the transport layer");
      wrapped.code = error?.name === "TimeoutError" || error?.name === "AbortError" ? "REQUEST_TIMEOUT" : "NETWORK_ERROR";
      throw wrapped;
    }
    let payload;
    try {
      payload = await response.json();
    } catch {
      const error = new Error(`Pionex returned a non-JSON response (HTTP ${response.status})`);
      error.status = response.status;
      error.code = "NON_JSON_RESPONSE";
      throw error;
    }
    if (!response.ok) {
      const error = new Error(`Pionex returned HTTP ${response.status}`);
      error.status = response.status;
      error.code = typeof payload?.code === "string" ? payload.code : "HTTP_ERROR";
      throw error;
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      const error = new Error("Pionex response did not contain a JSON object");
      error.code = "INVALID_RESPONSE_SHAPE";
      throw error;
    }
    if (payload.result !== true) {
      const error = new Error("Pionex API did not report result=true");
      error.code = typeof payload.code === "string" ? payload.code : "API_RESULT_FALSE";
      throw error;
    }
    return payload;
  }
  return Object.freeze({ request });
}
