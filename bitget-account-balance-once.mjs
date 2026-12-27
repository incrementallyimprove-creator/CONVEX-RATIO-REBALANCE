import {
  constants,
  createCipheriv,
  createPublicKey,
  publicEncrypt,
  randomBytes,
} from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { createBitgetClient } from "./bitget-uta-auth.mjs";

const EXPECTED_REPOSITORY = "incrementallyimprove-creator/CONVEX-RATIO-REBALANCE";
const REQUEST_FILE = new URL("./.bitget-balance-request", import.meta.url);
const PUBLIC_KEY_FILE = new URL("./.github/bitget-balance-request-public.pem", import.meta.url);
const RESULT_FILE = new URL("./bitget-one-time-balance-result.enc.json", import.meta.url);
const CLASSIC_FUTURES_PRODUCTS = ["USDT-FUTURES", "USDC-FUTURES", "COIN-FUTURES"];

function blocked(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function decimal(value, code) {
  const candidate = typeof value === "number" && Number.isFinite(value) ? String(value) : value;
  if (typeof candidate !== "string" || !/^-?\d+(?:\.\d+)?$/.test(candidate)
    || !Number.isFinite(Number(candidate))) throw blocked(code);
  return candidate;
}

function optionalDecimal(value, code) {
  if (value === undefined || value === null || value === "") return null;
  return decimal(value, code);
}

function requireArray(value, code) {
  if (!Array.isArray(value)) throw blocked(code);
  return value;
}

function requireObject(value, code) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw blocked(code);
  return value;
}

function safeCode(error) {
  return typeof error?.code === "string" && /^[A-Z0-9_-]{1,48}$/.test(error.code)
    ? error.code
    : "BITGET_READ_FAILED";
}

function readSpotAssets(payload) {
  const rows = requireArray(payload?.data, "BITGET_SPOT_ASSETS_INVALID");
  const assets = rows.map((row) => {
    requireObject(row, "BITGET_SPOT_ASSETS_INVALID");
    if (typeof row.coin !== "string" || !/^[A-Za-z0-9._-]{1,24}$/.test(row.coin)) {
      throw blocked("BITGET_SPOT_ASSETS_INVALID");
    }
    return {
      coin: row.coin,
      available: optionalDecimal(row.available, "BITGET_SPOT_ASSETS_INVALID"),
      frozen: optionalDecimal(row.frozen, "BITGET_SPOT_ASSETS_INVALID"),
      locked: optionalDecimal(row.locked, "BITGET_SPOT_ASSETS_INVALID"),
      limitAvailable: optionalDecimal(row.limitAvailable, "BITGET_SPOT_ASSETS_INVALID"),
      updatedAt: typeof row.uTime === "string" && /^\d{1,20}$/.test(row.uTime) ? row.uTime : null,
    };
  });
  return { requestTime: Number.isSafeInteger(payload.requestTime) ? payload.requestTime : null, assets };
}

function readFuturesAccounts(payload, productType) {
  const rows = requireArray(payload?.data, "BITGET_FUTURES_ACCOUNTS_INVALID");
  const accounts = rows.map((row) => {
    requireObject(row, "BITGET_FUTURES_ACCOUNTS_INVALID");
    if (typeof row.marginCoin !== "string" || !/^[A-Za-z0-9._-]{1,24}$/.test(row.marginCoin)) {
      throw blocked("BITGET_FUTURES_ACCOUNTS_INVALID");
    }
    const assetList = row.assetList == null ? [] : requireArray(
      row.assetList, "BITGET_FUTURES_ASSET_LIST_INVALID",
    ).map((asset) => {
      requireObject(asset, "BITGET_FUTURES_ASSET_LIST_INVALID");
      if (typeof asset.coin !== "string" || !/^[A-Za-z0-9._-]{1,24}$/.test(asset.coin)) {
        throw blocked("BITGET_FUTURES_ASSET_LIST_INVALID");
      }
      return {
        coin: asset.coin,
        balance: optionalDecimal(asset.balance, "BITGET_FUTURES_ASSET_LIST_INVALID"),
        available: optionalDecimal(asset.available, "BITGET_FUTURES_ASSET_LIST_INVALID"),
      };
    });
    return {
      marginCoin: row.marginCoin,
      accountEquity: optionalDecimal(row.accountEquity, "BITGET_FUTURES_ACCOUNTS_INVALID"),
      usdtEquity: optionalDecimal(row.usdtEquity, "BITGET_FUTURES_ACCOUNTS_INVALID"),
      available: optionalDecimal(row.available, "BITGET_FUTURES_ACCOUNTS_INVALID"),
      locked: optionalDecimal(row.locked, "BITGET_FUTURES_ACCOUNTS_INVALID"),
      crossedMaxAvailable: optionalDecimal(row.crossedMaxAvailable, "BITGET_FUTURES_ACCOUNTS_INVALID"),
      isolatedMaxAvailable: optionalDecimal(row.isolatedMaxAvailable, "BITGET_FUTURES_ACCOUNTS_INVALID"),
      maxTransferOut: optionalDecimal(row.maxTransferOut, "BITGET_FUTURES_ACCOUNTS_INVALID"),
      unrealizedPL: optionalDecimal(row.unrealizedPL, "BITGET_FUTURES_ACCOUNTS_INVALID"),
      crossedRiskRate: optionalDecimal(row.crossedRiskRate, "BITGET_FUTURES_ACCOUNTS_INVALID"),
      assetMode: typeof row.assetMode === "string" ? row.assetMode : null,
      assetList,
    };
  });
  return {
    productType,
    requestTime: Number.isSafeInteger(payload.requestTime) ? payload.requestTime : null,
    accounts,
  };
}

function encryptSnapshot(snapshot, publicKeyPem) {
  let publicKey;
  try {
    publicKey = createPublicKey(publicKeyPem);
  } catch {
    throw blocked("BITGET_BALANCE_PUBLIC_KEY_INVALID");
  }
  const details = publicKey.asymmetricKeyDetails;
  if (publicKey.asymmetricKeyType !== "rsa"
    || !Number.isInteger(details?.modulusLength) || details.modulusLength < 3072) {
    throw blocked("BITGET_BALANCE_PUBLIC_KEY_TOO_WEAK");
  }
  const aesKey = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", aesKey, iv);
  const ciphertext = Buffer.concat([
    cipher.update(Buffer.from(JSON.stringify(snapshot), "utf8")),
    cipher.final(),
  ]);
  const encryptedKey = publicEncrypt({
    key: publicKey,
    padding: constants.RSA_PKCS1_OAEP_PADDING,
    oaepHash: "sha256",
  }, aesKey);
  return {
    version: 1,
    algorithm: "RSA-OAEP-256+A256GCM",
    requestId: snapshot.requestId,
    encryptedKey: encryptedKey.toString("base64"),
    iv: iv.toString("base64"),
    authTag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

export async function runBitgetAccountBalanceCheck({
  env = process.env,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  publicKeyPem,
  requestId,
} = {}) {
  if (env.GITHUB_EVENT_NAME !== "push" || env.GITHUB_REF !== "refs/heads/main"
    || env.GITHUB_REPOSITORY !== EXPECTED_REPOSITORY) {
    throw blocked("BITGET_BALANCE_TRIGGER_NOT_AUTHORIZED");
  }
  const client = createBitgetClient({ env, fetchImpl, now });
  if (!client.hasCredentials) throw blocked("BITGET_SECRETS_MISSING");

  let resolvedRequestId = requestId;
  let resolvedPublicKey = publicKeyPem;
  try {
    if (resolvedRequestId === undefined) resolvedRequestId = (await readFile(REQUEST_FILE, "utf8")).trim();
    if (resolvedPublicKey === undefined) resolvedPublicKey = await readFile(PUBLIC_KEY_FILE, "utf8");
  } catch {
    throw blocked("BITGET_BALANCE_REQUEST_MATERIAL_MISSING");
  }
  if (typeof resolvedRequestId !== "string"
    || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(resolvedRequestId)) {
    throw blocked("BITGET_BALANCE_REQUEST_ID_INVALID");
  }

  await client.syncServerTime();
  const spot = { ok: false, errorCode: null, requestTime: null, assets: [] };
  const futures = [];

  try {
    const payload = await client.request({
      method: "GET",
      path: "/api/v2/spot/account/assets",
      query: { assetType: "all" },
      signed: true,
    });
    Object.assign(spot, { ok: true, errorCode: null, ...readSpotAssets(payload) });
  } catch (error) {
    spot.errorCode = safeCode(error);
  }

  for (const productType of CLASSIC_FUTURES_PRODUCTS) {
    try {
      const payload = await client.request({
        method: "GET",
        path: "/api/v2/mix/account/accounts",
        query: { productType },
        signed: true,
      });
      futures.push({ ok: true, errorCode: null, ...readFuturesAccounts(payload, productType) });
    } catch (error) {
      futures.push({ ok: false, productType, errorCode: safeCode(error), requestTime: null, accounts: [] });
    }
  }

  if (!spot.ok && futures.every((result) => !result.ok)) {
    throw blocked("BITGET_CLASSIC_BALANCE_ALL_ENDPOINTS_FAILED");
  }

  const snapshot = {
    requestId: resolvedRequestId,
    retrievedAt: new Date(now()).toISOString(),
    accountType: "Classic",
    coverage: {
      spot: spot.ok ? "success" : spot.errorCode,
      futures: futures.map(({ productType, ok, errorCode }) => ({
        productType,
        status: ok ? "success" : errorCode,
      })),
    },
    spot,
    futures,
    notes: [
      "Classic Spot and Futures are separate accounts.",
      "Funding-account assets are not included in this Classic API snapshot.",
      "available is the endpoint-reported balance; margin-specific openable and transferable fields are separate.",
    ],
  };
  return encryptSnapshot(snapshot, resolvedPublicKey);
}

if (process.argv[1]?.endsWith("bitget-account-balance-once.mjs")) {
  runBitgetAccountBalanceCheck().then(async (envelope) => {
    const serialized = JSON.stringify(envelope);
    await writeFile(RESULT_FILE, serialized + "\n", { mode: 0o600 });
    process.stdout.write("BITGET_BALANCE_ENVELOPE:" + serialized + "\n");
  }).catch((error) => {
    const code = /^[A-Z0-9_-]{1,48}$/.test(error?.code ?? "")
      ? error.code
      : "BITGET_BALANCE_CHECK_FAILED";
    process.stdout.write("BITGET_BALANCE_STATUS:BLOCKED\nBITGET_BALANCE_CODE:" + code + "\n");
    process.exitCode = 1;
  });
}
