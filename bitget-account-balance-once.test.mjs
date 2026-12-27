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

const sample = {
  code: "00000",
  requestTime: 1798344000000,
  data: {
    accountEquity: "125.50",
    usdtEquity: "125.50",
    effEquity: "120.25",
    unrealisedPnl: "1.25",
    usdtUnrealisedPnl: "1.25",
    mmr: "0",
    imr: "5.25",
    mgnRatio: "0.05",
    assets: [{
      coin: "USDT",
      equity: "125.50",
      usdValue: "125.50",
      balance: "125.50",
      available: "120.25",
      locked: "5.25",
      debt: "0",
      bonus: "0",
    }],
  },
};

let requests = 0;
const fetchImpl = async (url, init) => {
  requests += 1;
  const parsed = new URL(url);
  assert.equal(init.method, "GET");
  if (parsed.pathname === "/api/v3/market/time") {
    return { ok: true, json: async () => ({ code: "00000", data: { serverTime: String(Date.now()) } }) };
  }
  assert.equal(parsed.pathname, "/api/v3/account/assets");
  assert.equal(init.headers["ACCESS-KEY"], "test-key");
  assert.equal(init.headers["ACCESS-PASSPHRASE"], "test-passphrase");
  assert.ok(init.headers["ACCESS-SIGN"]);
  return { ok: true, json: async () => sample };
};

const envelope = await runBitgetAccountBalanceCheck({
  env,
  fetchImpl,
  publicKeyPem,
  requestId,
});
assert.equal(requests, 2);
assert.equal(envelope.algorithm, "RSA-OAEP-256+A256GCM");
assert.equal(envelope.requestId, requestId);
assert.equal(JSON.stringify(envelope).includes("125.50"), false);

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
assert.equal(decoded.usdtEquity, "125.50");
assert.equal(decoded.assets[0].available, "120.25");
assert.equal(decoded.assets[0].coin, "USDT");

await assert.rejects(() => runBitgetAccountBalanceCheck({
  env: { ...env, GITHUB_REF: "refs/heads/other" },
  fetchImpl,
  publicKeyPem,
  requestId,
}), (error) => error.code === "BITGET_BALANCE_TRIGGER_NOT_AUTHORIZED");

await assert.rejects(() => runBitgetAccountBalanceCheck({
  env: {
    GITHUB_EVENT_NAME: "push",
    GITHUB_REF: "refs/heads/main",
    GITHUB_REPOSITORY: "incrementallyimprove-creator/CONVEX-RATIO-REBALANCE",
  },
  fetchImpl,
  publicKeyPem,
  requestId,
}), (error) => error.code === "BITGET_SECRETS_MISSING");

console.log("Encrypted one-time Bitget balance check tests passed");
