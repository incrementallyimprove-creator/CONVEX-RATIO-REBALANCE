import assert from "node:assert/strict";
import {
  constants,
  createDecipheriv,
  generateKeyPairSync,
  privateDecrypt,
} from "node:crypto";
import { runBitgetAccountBalanceCheck } from "./bitget-account-balance-once.mjs";

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 3072 });
const publicKeyPem = publicKey.export({ type: "spki", format: "pem" }).toString();
const requestId = "d718691f-ba4d-4664-b16e-3acb303c01ba";
const env = {
  GITHUB_EVENT_NAME: "push",
  GITHUB_REF: "refs/heads/main",
  GITHUB_REPOSITORY: "incrementallyimprove-creator/CONVEX-RATIO-REBALANCE",
  BITGET_API_KEY: "test-key",
  BITGET_API_SECRET: "test-secret",
  BITGET_API_PASSPHRASE: "test-passphrase",
};
const calls = [];
const fetchImpl = async (url, init) => {
  const parsed = new URL(url);
  calls.push({ path: parsed.pathname, query: parsed.searchParams, init });
  assert.equal(init.method, "GET");
  if (parsed.pathname === "/api/v3/market/time") {
    return { ok: true, json: async () => ({ code: "00000", data: { serverTime: String(Date.now()) } }) };
  }
  assert.equal(init.headers["ACCESS-KEY"], "test-key");
  assert.equal(init.headers["ACCESS-PASSPHRASE"], "test-passphrase");
  assert.ok(init.headers["ACCESS-SIGN"]);
  if (parsed.pathname === "/api/v2/spot/account/assets") {
    assert.equal(parsed.searchParams.get("assetType"), "all");
    return { ok: true, json: async () => ({
      code: "00000", requestTime: 1798344000000,
      data: [{ coin: "usdt", available: "100.25", frozen: "1.00", locked: "0", limitAvailable: "0", uTime: "1798344000000" }],
    }) };
  }
  assert.equal(parsed.pathname, "/api/v2/mix/account/accounts");
  const productType = parsed.searchParams.get("productType");
  assert.ok(["USDT-FUTURES", "USDC-FUTURES", "COIN-FUTURES"].includes(productType));
  const marginCoin = productType === "COIN-FUTURES" ? "BTC" : productType === "USDC-FUTURES" ? "USDC" : "USDT";
  return { ok: true, json: async () => ({
    code: "00000", requestTime: 1798344000000,
    data: [{
      marginCoin, available: "90", locked: "2", crossedMaxAvailable: "85",
      isolatedMaxAvailable: "80", maxTransferOut: "75", accountEquity: "92",
      usdtEquity: "92", unrealizedPL: "2", crossedRiskRate: "0.1",
      assetMode: "single",
    }],
  }) };
};

const envelope = await runBitgetAccountBalanceCheck({ env, fetchImpl, publicKeyPem, requestId });
assert.equal(calls.length, 5);
assert.equal(envelope.algorithm, "RSA-OAEP-256+A256GCM");
assert.equal(envelope.requestId, requestId);
assert.equal(JSON.stringify(envelope).includes("100.25"), false);

const aesKey = privateDecrypt({
  key: privateKey,
  padding: constants.RSA_PKCS1_OAEP_PADDING,
  oaepHash: "sha256",
}, Buffer.from(envelope.encryptedKey, "base64"));
const decipher = createDecipheriv("aes-256-gcm", aesKey, Buffer.from(envelope.iv, "base64"));
decipher.setAuthTag(Buffer.from(envelope.authTag, "base64"));
const plaintext = Buffer.concat([
  decipher.update(Buffer.from(envelope.ciphertext, "base64")),
  decipher.final(),
]);
const decoded = JSON.parse(plaintext.toString("utf8"));
assert.equal(decoded.requestId, requestId);
assert.equal(decoded.accountType, "Classic");
assert.equal(decoded.spot.assets[0].available, "100.25");
assert.equal(decoded.futures.find((entry) => entry.productType === "USDT-FUTURES").accounts[0].usdtEquity, "92");
assert.equal(decoded.coverage.futures.length, 3);

await assert.rejects(() => runBitgetAccountBalanceCheck({
  env: { ...env, GITHUB_REF: "refs/heads/other" }, fetchImpl, publicKeyPem, requestId,
}), (error) => error.code === "BITGET_BALANCE_TRIGGER_NOT_AUTHORIZED");

await assert.rejects(() => runBitgetAccountBalanceCheck({
  env: {
    GITHUB_EVENT_NAME: "push",
    GITHUB_REF: "refs/heads/main",
    GITHUB_REPOSITORY: "incrementallyimprove-creator/CONVEX-RATIO-REBALANCE",
  },
  fetchImpl, publicKeyPem, requestId,
}), (error) => error.code === "BITGET_SECRETS_MISSING");

console.log("Encrypted one-time Classic Bitget balance check tests passed");
