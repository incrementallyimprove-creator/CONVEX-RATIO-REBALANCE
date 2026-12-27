import {
  constants,
  createCipheriv,
  createPublicKey,
  publicEncrypt,
  randomBytes,
} from "node:crypto";
import { readFile } from "node:fs/promises";
import { createBitgetClient } from "./bitget-uta-auth.mjs";

const EXPECTED_REPOSITORY = "incrementallyimprove-creator/CONVEX-RATIO-REBALANCE";
const REQUEST_FILE = new URL("./.bitget-balance-request", import.meta.url);
const PUBLIC_KEY_FILE = new URL("./.github/bitget-balance-request-public.pem", import.meta.url);

function blocked(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

function decimal(value, code) {
  if (typeof value !== "string" || !/^-?\\d+(?:\\.\\d+)?$/.test(value) || !Number.isFinite(Number(value))) {
    throw blocked(code);
  }
  return value;
}

function optionalDecimal(value, code) {
  return value === undefined || value === null ? null : decimal(value, code);
}

function makePrivateSnapshot(payload, requestId) {
  const data = payload?.data;
  if (!data || typeof data !== "object" || Array.isArray(data)) throw blocked("BITGET_BALANCE_RESPONSE_INVALID");
  if (!Number.isSafeInteger(payload.requestTime) || payload.requestTime <= 0) throw blocked("BITGET_BALANCE_TIME_INVALID");
  if (!Array.isArray(data.assets)) throw blocked("BITGET_BALANCE_ASSETS_INVALID");

  const totalFields = [
    "accountEquity",
    "usdtEquity",
    "effEquity",
    "unrealisedPnl",
    "usdtUnrealisedPnl",
  ];
  const totals = {};
  for (const field of totalFields) totals[field] = decimal(data[field], "BITGET_BALANCE_RESPONSE_INVALID");

  const assets = data.assets.map((asset) => {
    if (!asset || typeof asset !== "object" || Array.isArray(asset)
      || typeof asset.coin !== "string" || !/^[A-Za-z0-9._-]{1,24}$/.test(asset.coin)) {
      throw blocked("BITGET_BALANCE_ASSETS_INVALID");
    }
    return {
      coin: asset.coin,
      equity: decimal(asset.equity, "BITGET_BALANCE_ASSETS_INVALID"),
      usdValue: decimal(asset.usdValue, "BITGET_BALANCE_ASSETS_INVALID"),
      balance: decimal(asset.balance, "BITGET_BALANCE_ASSETS_INVALID"),
      available: decimal(asset.available, "BITGET_BALANCE_ASSETS_INVALID"),
      locked: optionalDecimal(asset.locked, "BITGET_BALANCE_ASSETS_INVALID"),
      debt: optionalDecimal(asset.debt, "BITGET_BALANCE_ASSETS_INVALID"),
      bonus: optionalDecimal(asset.bonus, "BITGET_BALANCE_ASSETS_INVALID"),
    };
  });

  return {
    requestId,
    retrievedAt: new Date(payload.requestTime).toISOString(),
    denomination: {
      accountEquity: "USD",
      usdtEquity: "USDT",
      effEquity: "USD",
      unrealisedPnl: "USD",
      usdtUnrealisedPnl: "USDT",
    },
    ...totals,
    mmr: optionalDecimal(data.mmr, "BITGET_BALANCE_RESPONSE_INVALID"),
    imr: optionalDecimal(data.imr, "BITGET_BALANCE_RESPONSE_INVALID"),
    mgnRatio: optionalDecimal(data.mgnRatio, "BITGET_BALANCE_RESPONSE_INVALID"),
    assets,
  };
}

function encryptSnapshot(snapshot, publicKeyPem) {
  let publicKey;
  try {
    publicKey = createPublicKey(publicKeyPem);
  } catch {
    throw blocked("BITGET_BALANCE_PUBLIC_KEY_INVALID");
  }
  const keyDetails = publicKey.asymmetricKeyDetails;
  if (publicKey.asymmetricKeyType !== "rsa" || !Number.isInteger(keyDetails?.modulusLength) || keyDetails.modulusLength < 3072) {
    throw blocked("BITGET_BALANCE_PUBLIC_KEY_TOO_WEAK");
  }

  const aesKey = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", aesKey, iv);
  const plaintext = Buffer.from(JSON.stringify(snapshot), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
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
  if (env.GITHUB_EVENT_NAME !== "push"
    || env.GITHUB_REF !== "refs/heads/main"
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
  const payload = await client.request({
    method: "GET",
    path: "/api/v3/account/assets",
    signed: true,
  });
  const snapshot = makePrivateSnapshot(payload, resolvedRequestId);
  return encryptSnapshot(snapshot, resolvedPublicKey);
}

if (process.argv[1]?.endsWith("bitget-account-balance-once.mjs")) {
  runBitgetAccountBalanceCheck().then((envelope) => {
    process.stdout.write(`BITGET_BALANCE_ENVELOPE:${JSON.stringify(envelope)}\\n`);
  }).catch((error) => {
    const code = /^[A-Z0-9_-]{1,48}$/.test(error?.code ?? "")
      ? error.code
      : "BITGET_BALANCE_CHECK_FAILED";
    process.stdout.write(`BITGET_BALANCE_STATUS:BLOCKED\\nBITGET_BALANCE_CODE:${code}\\n`);
    process.exitCode = 1;
  });
}
