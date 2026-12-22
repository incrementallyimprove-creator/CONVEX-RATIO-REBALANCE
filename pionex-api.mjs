import { createHmac } from "node:crypto";

const API_BASE_URL = "https://api.pionex.com";
const DEFAULT_HEADERS = Object.freeze({
  Accept: "application/json",
  "User-Agent": "Mozilla/5.0 (compatible; Pionex-ReadOnly-Discovery/1.0)",
  Origin: "https://www.pionex.com",
  Referer: "https://www.pionex.com/",
});
const REQUEST_TIMEOUT_MS = 15_000;

function asQueryString(query = {}) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") continue;
    params.set(key, String(value));
  }
  return params.toString();
}

export function buildSignedGet(path, query, apiSecret, timestamp) {
  if (typeof path !== "string" || !path.startsWith("/")) {
    throw new Error("Pionex request path must be an absolute API path");
  }
  if (typeof apiSecret !== "string" || apiSecret.length === 0) {
    throw new Error("PIONEX_API_SECRET is required for signed requests");
  }
  if (!Number.isSafeInteger(Number(timestamp)) || Number(timestamp) <= 0) {
    throw new Error("A positive millisecond timestamp is required");
  }

  const params = new URLSearchParams(asQueryString(query));
  params.set("timestamp", String(timestamp));
  const sorted = [...params.entries()].sort(([a], [b]) => a.localeCompare(b));
  const signatureQuery = sorted.map(([key, value]) => `${key}=${value}`).join("&");
  const queryString = `?${new URLSearchParams(sorted).toString()}`;
  const signature = createHmac("sha256", apiSecret)
    .update(`GET${path}?${signatureQuery}`)
    .digest("hex");

  return { queryString, signature };
}

export function createPionexClient({
  apiKey,
  apiSecret,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  minRequestGapMs = 250,
  timeoutMs = REQUEST_TIMEOUT_MS,
} = {}) {
  if (typeof fetchImpl !== "function") throw new Error("A Fetch-compatible implementation is required");
  if (typeof now !== "function") throw new Error("A clock function is required");
  let lastRequestAt = 0;

  async function waitForRequestSlot() {
    const elapsed = now() - lastRequestAt;
    if (elapsed < minRequestGapMs) {
      await new Promise((resolve) => setTimeout(resolve, minRequestGapMs - elapsed));
    }
    lastRequestAt = now();
  }

  async function request({ method = "GET", path, query = {}, signed = false } = {}) {
    if (method !== "GET") throw new Error("Discovery client only permits GET requests");
    if (typeof path !== "string" || !path.startsWith("/")) throw new Error("Invalid Pionex API path");
    await waitForRequestSlot();

    const queryText = asQueryString(query);
    const headers = { ...DEFAULT_HEADERS };
    let url;

    if (signed) {
      if (!apiKey || !apiSecret) throw new Error("PIONEX_API_KEY and PIONEX_API_SECRET are required");
      const { queryString, signature } = buildSignedGet(path, query, apiSecret, now());
      url = `${API_BASE_URL}${path}${queryString}`;
      headers["PIONEX-KEY"] = apiKey;
      headers["PIONEX-SIGNATURE"] = signature;
    } else {
      url = `${API_BASE_URL}${path}${queryText ? `?${queryText}` : ""}`;
    }

    let response;
    try {
      response = await fetchImpl(url, {
        method: "GET",
        headers,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const wrapped = new Error(error?.name === "TimeoutError" || error?.name === "AbortError"
        ? "Pionex GET request timed out"
        : "Pionex GET request failed at the transport layer");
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
