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

## Future OKX integration: credential decision

This section records the credential contract for a possible future OKX implementation. **It does not mean that OKX integration or live execution has been implemented.** The current Pionex workflows and credentials remain unchanged.

OKX's official API v5 REST authentication documentation requires three distinct credential values for private (authenticated) requests:

| GitHub Actions repository secret | OKX credential | Purpose |
| --- | --- | --- |
| `OKX_API_KEY` | API key | Identifies the API key |
| `OKX_API_SECRET` | Secret key | HMAC-SHA256 signing key |
| `OKX_API_PASSPHRASE` | Passphrase | The passphrase chosen when the API key was created |

**Decision: use exactly these three secret names if and when private OKX API access is implemented.** Do not create a fourth credential secret based on the currently documented REST authentication requirements. Do not rename the passphrase to `OKX_API_PASSWORD`.

All private REST requests require the `OK-ACCESS-KEY`, `OK-ACCESS-SIGN`, `OK-ACCESS-TIMESTAMP` and `OK-ACCESS-PASSPHRASE` headers. The signature is Base64-encoded HMAC-SHA256 over the concatenation of the ISO-8601 UTC timestamp, uppercase HTTP method, request path (including the query string for GET requests), and request body (when present), using `OKX_API_SECRET` as the signing key. The timestamp must be synchronized closely with OKX server time; OKX documents a 30-second tolerance.

Public market-data endpoints do not require these credentials. The three secrets are therefore needed only when the implementation uses private endpoints, such as account, position, order or trading operations. OKX WebSocket private-channel login uses the same API key, secret key for signing, and passphrase; it does not establish a need for additional secret variables.

No separate demo/production configuration variable is being adopted. If demo trading is later implemented, its environment selection and required simulated-trading request header must be handled explicitly in the implementation and documented with its tests, not introduced as an unrequested repository variable.

For least privilege, an API key intended for account inspection and eventual order execution should receive only the required `Read` and `Trade` permissions. Do not grant `Withdraw`. Bind the key to trusted source IP addresses where the runner architecture makes that practical. GitHub-hosted runner egress addresses can be dynamic; do not assume a generic hosted runner has a stable IP suitable for a narrow allowlist.

The passphrase is selected by the account owner when creating the API key and cannot be recovered from OKX if lost; a replacement API key must then be created. Store all three values only as GitHub Actions secrets (or equivalent secure local environment variables), never in source, committed configuration, logs, summaries or artifacts.

Official references:
- [OKX API v5 documentation — REST authentication and signing](https://www.okx.com/docs-v5/en/#overview-rest-authentication)
- [OKX API FAQ — creating and managing API keys and passphrases](https://www.okx.com/help/api-faq)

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
