### Build/runtime version policy

The planned Bitget adapter uses Bitget UTA REST API v3 only and Node.js 26 LTS for its new workflow. Node 26 is Active LTS as of December 23, 2026. Keep the existing Pionex workflows' runtime unchanged. Pin GitHub Actions to verified full commit SHAs; as of this decision, the stable release references to recheck before implementation are `actions/checkout v7.0.1` and `actions/setup-node v7.2.0`.

Keep the Bitget API base URL, UTA v3 generation, and `USDT-FUTURES` category as reviewed adapter constants rather than freely editable GitHub Variables. Use adapter SemVer `0.1.0` during validation, and preserve the existing signal snapshot schema version independently (`signalVersion: 1`). Do not change the financial strategy version unless its methodology is deliberately changed and separately reviewed.

### GitHub Actions secrets and variables — only Bitget API credentials

The initial market-data-only stage uses public Bitget endpoints and requires no API credentials. When the authorized private Bitget API integration is ready, the only user-created GitHub Actions secrets for Bitget are:

- `BITGET_API_KEY`
- `BITGET_API_SECRET`
- `BITGET_API_PASSPHRASE`

Use the system-generated HMAC-SHA256 API-key method. Do not configure RSA or create a fourth credential.

No additional user-supplied token is required. GitHub Actions automatically supplies its own short-lived `GITHUB_TOKEN` for workflow operations; it is not a repository secret that the user needs to create, enter or maintain. Set only the minimal workflow permissions needed for state persistence. Do not create a personal access token, `GH_PAT`, `GITHUB_PAT` or custom `GITHUB_TOKEN` secret.

No repository-level Bitget Variables are required. Keep API base URL, UTA API generation/version, product category, settlement coin, retry policy and financial methodology as reviewed code constants. Do not introduce a `BITGET_ENABLE_TRADING` variable or any runtime switch that can activate account mutation.

Keep existing `PIONEX_API_KEY` and `PIONEX_API_SECRET` exclusively in the existing Pionex deployment workflow. Never pass Pionex credentials to the Bitget job.

### Credential contract — HMAC-SHA256 only

Bitget supports HMAC and RSA signatures. For this repository, select **system-generated HMAC-SHA256** because it is directly documented in the UTA Quick Start, uses Node.js built-in cryptography, and has a simpler implementation, testing, rotation and maintenance path. Do not implement RSA, add an RSA fallback or create an RSA private-key secret. Reconsider only if Bitget changes HMAC support or a separately reviewed security requirement justifies the extra complexity.

Use exactly these three GitHub Actions repository secrets and matching environment variables:

| Secret / environment variable | Bitget credential | Purpose |
| --- | --- | --- |
| `BITGET_API_KEY` | API key | Identifies the API key |
| `BITGET_API_SECRET` | System-generated secret key | HMAC-SHA256 signing key |
| `BITGET_API_PASSPHRASE` | User-selected passphrase | Passphrase selected when creating the API key |

Matching Node.js accesses:

- `process.env.BITGET_API_KEY`
- `process.env.BITGET_API_SECRET`
- `process.env.BITGET_API_PASSPHRASE`

These names are this repository's conventions, not variable names mandated by Bitget. Do not rename the passphrase to `BITGET_API_PASSWORD`.

### Authentication and signatures

For authenticated REST calls, Bitget's UTA documentation requires these headers:

- `ACCESS-KEY`
- `ACCESS-SIGN`
- `ACCESS-TIMESTAMP`
- `ACCESS-PASSPHRASE`

Generate `ACCESS-SIGN` as Base64-encoded HMAC-SHA256 of the UTF-8 concatenation:

`timestamp + uppercase_method + requestPath + ("?" + queryString when non-empty) + body`

Use the same millisecond timestamp in `ACCESS-TIMESTAMP`. The query string must match the actual transmitted query string; follow Bitget's documented ascending-key canonicalization. The body must be the exact serialized body sent over the wire.

Bitget documents a 30-second request timestamp validity window and recommends synchronizing local time with server time. Implement server-time offset handling and fail closed when timestamps cannot be trusted.

Public market-data endpoints do not require authentication. The read-only Sortino market-data workflow should use public endpoints and require **no Bitget API credentials**. Private account, position, order and trading endpoints require authentication and the exact permission set documented for each endpoint.

### Permissions and security

Map the permissions required by each intended UTA endpoint instead of assuming one generic permission label covers every operation. Bitget documents separate UTA trade read-only/read-write and UTA management read-only/read-write permissions. Order placement/cancellation requires the relevant trade write permission; account reads and account setting changes may require distinct management permissions.

Use the least privilege needed:
- Public market-data-only ranking: no API key or private credentials.
- Private account/position inspection: only the relevant read-only permissions.
- Live order placement/cancellation, only after separately authorized and independently validated: the relevant trade read/write permission.
- Account setting changes such as leverage or position mode: management write permission only if the implementation genuinely requires them.
- Do not grant transfer or withdrawal permission.

Bitget strongly recommends IP-binding API keys. Use trusted, stable runner egress IPs where practical; do not assume standard GitHub-hosted runner egress addresses are stable or suitable for a narrow allowlist.

Bitget states that the passphrase cannot be retrieved or changed after creation; if it is lost, recreate the API key. Keep the HMAC secret key out of source, committed configuration, logs, summaries and artifacts. Store the selected signing credential and other credential inputs only as GitHub Actions secrets or equivalent secure environment variables.

### Identity verification and account eligibility

Bitget's API documentation states that demo trading requires KYC. Do not assume Bitget avoids identity verification. Before any private trading integration, verify the account's current identity-verification status, jurisdictional eligibility, product availability and permissions in the account itself. Never attempt to bypass verification or product restrictions.

### Official references

- [Bitget UTA REST API — credentials, permissions, authenticated/public interfaces and signature](https://www.bitget.com/docs/uta/rest-api)
- [Bitget UTA Quick Start — key setup, HMAC/RSA signing, timestamps and WebSocket authentication](https://www.bitget.com/docs/uta/quick-start)
- [Bitget Support — creating an RSA key pair and user-generated RSA API key](https://www.bitget.com/support/articles/12560603795900)
- [Bitget UTA upgrade guide — v2/v3 authentication compatibility](https://www.bitget.com/docs/classic/uta-api-upgrade-guide)
- [Bitget UTA Demo Trading — separate demo API key and `paptrading: 1` header; KYC note](https://www.bitget.com/docs/uta/demo-trading/rest-api)

## Credentials and privacy

The read-only Sortino monitor needs no secrets. The existing Combo discovery workflow uses only the existing repository secrets:

- `PIONEX_API_KEY`
- `PIONEX_API_SECRET`

Never emit credentials, signatures, cookies, tokens, user/key/order IDs, custom notes, private bot names, balances, investment amounts or PnL in logs, summaries or artifacts.

## Local verification

```sh
node combo-discovery.test.mjs
node pionex-frontend-trace.test.mjs
node sortino-strategy.test.mjs
node sortino-monitor.test.mjs
node --check pionex-api.mjs
node --check combo-discovery.mjs
node --check pionex-frontend-trace.mjs
node --check sortino-strategy.mjs
node --check sortino-monitor.mjs
```

All repository workflows that check out source must configure SHA-256 Git object format before checkout:

```sh
git config --global init.defaultObjectFormat sha256
```

Keep `ref: main` explicit in workflow checkouts.
