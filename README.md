# CONVEX-RATIO-REBALANCE

This repository contains two deliberately separate workstreams:

1. **Futures Combo / Pair Futures API discovery** — read-only, with no bot mutations.
2. **Daily Sortino perpetual strategy monitor** — a separate direct-market strategy signal engine and five-minute read-only monitor. It is not a Futures Combo, Futures Grid or trading-bot substitute.

## Daily Sortino strategy

The workflow `.github/workflows/daily-sortino-monitor.yml` runs every five minutes and can also be manually dispatched. GitHub Actions schedules are best-effort, not an exact real-time scheduler. The monitor detects the latest UTC daily boundary, processes that completed daily close once, and persists the processed UTC date in `state/last-sortino-utc-day.txt` to prevent duplicate decisions.

### Signal rules

- Universe: every Pionex perpetual with `status=TRADING`, `quoteCurrency=USDT`, and the perpetual type/symbol fields confirmed by the response. No arbitrary asset-category or top-volume cutoff is applied.
- Candle source: `GET /api/v1/market/klines?interval=1D`. The 24-hour rolling ticker is not used for this calculation.
- Window: seven completed UTC daily close-to-close returns, derived from eight consecutive completed daily closes.
- Sortino: arithmetic mean daily return divided by downside deviation, with MAR = 0 and downside deviation equal to the root mean square of negative daily returns (zero for non-negative observations).
- Ranking: highest signed Sortino is the long candidate; lowest signed Sortino is the short candidate. This is not absolute-Sortino ranking.
- Volatility: sample standard deviation of the same seven daily returns.
- Sizing: inverse-volatility weights, normalized across the selected long and short legs. This is a relative weight only; account equity, leverage, contract filters and order sizing are not inferred by the signal engine.
- Data quality: a symbol needs all eight exact, consecutive completed UTC daily candles, positive finite closes, and defined positive downside deviation and volatility. Invalid/incomplete symbols are excluded with reasons; a failed API request or malformed response aborts the whole cycle rather than silently shrinking the universe.

### Live execution is not enabled

The current workflow is intentionally **read-only**. It reads public market data only; it does not read account balances or positions and cannot place, cancel, close or modify orders.

The intended future rebalance rule is to close only positions demonstrably owned by this strategy that do not have a verified active native trailing stop, preserve positions with active trailing stops, and open the new long/short candidates using inverse-volatility sizing. It must not close manual positions or unrelated bots.

That live phase is blocked until all of the following are independently verified:

1. A supported Pionex API operation can enumerate active trailing-stop orders and associate each with the exact position and quantity. A fixed TP/SL trigger is not equivalent to a trailing stop.
2. Position ownership can be reliably distinguished from manual positions and unrelated bots, including netted/hedge-mode behavior.
3. Futures account mode, position-side semantics, contract precision/minimums, free collateral, leverage and order/fill reconciliation are validated against the current official API.
4. A separate mutation client, idempotent order lifecycle, partial-fill recovery, reduce-only close behavior and fault-injection tests are implemented.
5. The execution workflow has a dedicated schedule and fail-closed reconciliation. The existing Combo discovery client and workflow remain read-only.

The published Futures API is marked Beta. The public specification documents standard futures orders and fixed trigger orders, but the currently inspected schema does not document a native trailing-stop operation. Do not guess an endpoint or treat a fixed stop as a trailing stop.

## Existing Futures Combo discovery

The Combo investigation remains unchanged and read-only. Its workflow is `.github/workflows/combo-discovery.yml`. It traces the known bot ID through public frontend resources and queries the generic Bot Orders list without filtering by bot type. It does not create, change, cancel or close any bot.

The frontend detail function identified is `queryGridOrderBasicByIdWithRestApi(orderId, orderType)`. For `futures_combo`, it calls `Network.get` at `{tradingBotApiHost}/futures_combo/{orderId}/`. The runtime host and compatible authorized credential remain unresolved. Do not guess a host, bypass Cloudflare, or use undocumented internal endpoints as if they were public APIs.

## Future Bitget integration: credential decision

This section records the authentication contract for a possible future Bitget implementation. **It does not mean that Bitget integration or live execution has been implemented.** Existing Pionex workflows and credentials remain unchanged.

The implementation master prompt is maintained in [`BITGET_SORTINO_MASTER_PROMPT.md`](./BITGET_SORTINO_MASTER_PROMPT.md).

### Account and API generation

Bitget recommends its Unified Trading Account (UTA); its documentation says the Classic account is in maintenance mode and receives only essential updates. Prefer UTA and its current v3 API for a new integration when the required market-data and account/trading operations are supported.

Do not mix UTA v3 and Classic v2 endpoint conventions without an explicit compatibility requirement. Verify every endpoint, product category, permission and request schema against current official Bitget documentation before implementation.

Bitget's UTA documentation supports both **system-generated HMAC API keys** and **user-generated RSA API keys**. They are different authentication configurations. The project's secret/environment-variable contract therefore depends on which key type is created.

### Build/runtime version policy

The planned Bitget adapter uses Bitget UTA REST API v3 only and Node.js 26 LTS for its new workflow. Node 26 is Active LTS as of December 23, 2026. Keep the existing Pionex workflows' runtime unchanged. Pin GitHub Actions to verified full commit SHAs; as of this decision, the stable release references to recheck before implementation are `actions/checkout v7.0.1` and `actions/setup-node v7.2.0`.

Keep the Bitget API base URL, UTA v3 generation, and `USDT-FUTURES` category as reviewed adapter constants rather than freely editable GitHub Variables. Use adapter SemVer `0.1.0` during validation, and preserve the existing signal snapshot schema version independently (`signalVersion: 1)). Do not change the financial strategy version unless its methodology is deliberately changed and separately reviewed.

### GitHub Actions secrets and variables — initial build

The initial Bitget workflow uses public market-data endpoints and is read-only. **It requires no Bitget secrets and no repository-level Bitget Variables.** Do not create placeholder credentials.

GitHub automatically supplies a per-run `GITHUB_TOKEN`. Use that built-in token with minimal permissions; the Bitget workflow may need `contents: write` solely to commit its validated state marker/snapshot to `main`. Do not create a PAT, `GH_PAT`, `GITHUB_PAT` or custom `GITHUB_TOKEN` secret.

Only a separately authorized future private-API feature would need the HMAC or RSA secrets documented below. Keep Pionex credentials restricted to the existing Pionex deployment workflow. Never pass them to the Bitget job.

### Credential contract — choose the key type, do not mix the schemes

**A. System-generated HMAC API key (default for a new implementation)**

Bitget's UTA documentation identifies three values for a system-generated API key: API key, system-generated secret key, and user-set passphrase. Use these exact repository secret names and matching environment variables:

| GitHub Actions repository secret / environment variable | Bitget value | Purpose |
| --- | --- | --- |
| `BITGET_API_KEY` | API key | Identifies the API key |
| `BITGET_API_SECRET` | Secret key | HMAC-SHA256 signing key |
| `BITGET_API_PASSPHRASE` | Passphrase | Password selected when creating the API key |

This is the default authentication mode for a new implementation unless the intended Bitget key is explicitly an RSA user-generated key.

**B. User-generated RSA API key (alternative)**

Bitget also documents creating an RSA key pair locally, registering the public key with Bitget as a user-generated API key, and retaining the private key for request signing. For this key type, use:

| GitHub Actions repository secret / environment variable | Value | Purpose |
| --- | --- | --- |
| `BITGET_API_KEY` | Bitget API key | Identifies the registered RSA API key |
| `BITGET_RSA_PRIVATE_KEY` | Locally generated RSA private key (PEM) | RSA-SHA256 signing key |
| `BITGET_API_PASSPHRASE` | Passphrase | Password selected when creating the API key |

For RSA mode, **do not require or use `BITGET_API_SECRET`**. The private key used for signing is the locally generated RSA private key, not the system-generated HMAC secret. The public key is registered with Bitget and is not a signing secret; do not place the private key in source control.

**Per key configuration, there are three credential inputs, but the signing credential differs by authentication type.** Do not create a fourth credential secret, silently switch authentication modes, or attempt to fall back from one signing algorithm to another when authentication fails. Record the selected key type in non-secret documentation/configuration. Do not assume that Bitget mandates GitHub variable names; the names above are this repository's explicit environment-variable convention.

### Authentication and signatures

For authenticated REST calls, Bitget's UTA documentation requires these headers:

- `ACCESS-KEY`
- `ACCESS-SIGN`
- `ACCESS-TIMESTAMP`
- `ACCESS-PASSPHRASE`

For HMAC mode, `ACCESS-SIGN` is Base64-encoded HMAC-SHA256 of the UTF-8 concatenation:

`timestamp + uppercase_method + requestPath + ("?" + queryString when non-empty) + body`

Use the same millisecond timestamp in `ACCESS-TIMESTAMP`. The query string must match the actual transmitted query string; Bitget's examples sort GET query parameters by key. The body must be the exact serialized body sent over the wire.

For RSA mode, sign the same canonical request message using the RSA private key with SHA-256 and Base64-encode the signature, as specified by Bitget. Follow the documented RSA key format and scheme. Do not treat the RSA private key as an HMAC secret.

Bitget documents a 30-second request timestamp validity window and recommends synchronizing local time with the API server time. Implement server-time offset handling and fail closed when timestamps cannot be trusted.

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

Bitget states that the passphrase cannot be retrieved or changed after creation; if it is lost, recreate the API key. Keep HMAC secret keys and RSA private keys out of source, committed configuration, logs, summaries and artifacts. Store the selected signing credential and other credential inputs only as GitHub Actions secrets or equivalent secure environment variables.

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
