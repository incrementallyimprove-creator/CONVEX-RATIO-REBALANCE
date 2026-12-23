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

This section replaces the previous OKX integration decision. It records the credential contract for a possible future Bitget implementation. **It does not mean that Bitget integration or live execution has been implemented.** Existing Pionex workflows and credentials remain unchanged.

### Identity verification and account eligibility

Bitget's support documentation states that identity verification has been required since January 1, 2024 to access core services including trading. Bitget's demo-trading API documentation also explicitly states that KYC is needed. Therefore, Bitget should not be treated as a way to avoid identity verification. API-key creation instructions do not, by themselves, guarantee that a user is eligible to trade derivatives or use every API product. Confirm account verification, jurisdictional eligibility, and USDT perpetual availability in the actual Bitget account before any private trading integration is enabled.

### Exact credential contract

Bitget API authentication uses three credential values:

| GitHub Actions repository secret | Bitget credential | Purpose |
| --- | --- | --- |
| `BITGET_API_KEY` | API key | Identifies the API key |
| `BITGET_API_SECRET` | Secret key | HMAC-SHA256 signing key |
| `BITGET_API_PASSPHRASE` | Passphrase | The passphrase selected when the API key was created |

**Decision: use exactly these three secret names if and when private Bitget API access is implemented.** Do not create a fourth credential secret. Do not rename the passphrase to `BITGET_API_PASSWORD`.

Use the matching environment variables exactly:

- `process.env.BITGET_API_KEY`
- `process.env.BITGET_API_SECRET`
- `process.env.BITGET_API_PASSPHRASE`

Bitget private REST requests require the `ACCESS-KEY`, `ACCESS-SIGN`, `ACCESS-TIMESTAMP`, and `ACCESS-PASSPHRASE` headers. The signature is Base64-encoded HMAC-SHA256 using the secret key over the documented concatenation of the millisecond timestamp, uppercase HTTP method, request path, query string (when present), and request body (when present). The exact canonicalization must follow the selected current Bitget API version's official documentation. Bitget documents a 30-second request timestamp validity window and recommends synchronizing with server time.

Public market-data endpoints do not require authentication. The three secrets are needed only for private account, position, order or trading operations. Do not unnecessarily expose credentials to public market-data code.

### API generation and product choice

Bitget's current documentation recommends the Unified Trading Account (UTA); its Classic account is described as being in maintenance mode and receiving only essential updates. Prefer the current UTA API where the required USDT perpetual market-data and account/trading operations are supported. Before implementation, explicitly verify the current UTA product endpoints, contract identifiers, instrument metadata, candle pagination, permissions, and account-mode semantics. Do not mix Classic v2 and UTA v3 endpoint conventions without a documented compatibility reason.

The target research universe is all eligible, actively trading USDT-margined perpetual swaps supported by the selected Bitget account/API product. Do not impose arbitrary asset-category or top-volume limits. Public market data should be used for the read-only Sortino monitor.

### Permissions and key security

For least privilege:
- A read-only signal monitor needs no private API key at all.
- If private account inspection is later implemented, grant only the required read permissions.
- If live order placement is separately authorized and implemented, grant only the required trade permission.
- Do not grant transfer or withdrawal permissions.
- Bind the API key to trusted source IP addresses where the runner architecture makes that practical. Do not assume GitHub-hosted runner egress addresses are stable.
- Bitget states that a forgotten passphrase cannot be retrieved; the API key must be recreated.

Store the three values only as GitHub Actions secrets (or equivalent secure local environment variables), never in source, committed configuration, logs, summaries or artifacts.

### Official references

- [Bitget API documentation — REST API, authentication, permissions and signature](https://www.bitget.com/docs/uta/rest-api)
- [Bitget API documentation — UTA quick start](https://www.bitget.com/docs/uta/quick-start)
- [Bitget support — individual identity verification requirements](https://www.bitget.com/support/articles/12560603808893)
- [Bitget API documentation — demo trading](https://www.bitget.com/docs/classic/demo-trading/rest-api)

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
