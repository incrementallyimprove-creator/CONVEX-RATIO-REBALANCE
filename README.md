# CONVEX-RATIO-REBALANCE

This repository is currently in the **read-only Pair Futures API discovery stage**. It is not yet a live trading controller.

## First experiment: identify the Futures Combo order schema

1. In Pionex, manually create one small Futures Combo / Pair Futures bot. Use an amount you are comfortable risking; the probe cannot create or close bots.
2. Confirm the bot is visible as running in the Pionex application.
3. Open this repository's **Actions** tab.
4. Select **Pionex Futures Combo discovery — READ ONLY**.
5. Choose **Run workflow** on `main`.
6. Open the completed run and inspect its **Pionex Futures Combo discovery (read only)** job summary.

The probe reads:

- `GET /api/v1/common/symbols?type=PERP&status=TRADING` (public)
- `GET /api/v1/market/tickers?type=PERP` (public rolling 24-hour ticker)
- `GET /api/v1/bot/orders?status=running` (authenticated, paginated, unfiltered control)
- `GET /api/v1/bot/orders?status=running&buOrderTypes=futures_combo` (authenticated, paginated, explicit test of the frontend identifier as an API filter)

The rolling 24-hour return is calculated as `(close / open - 1) * 100`. Only trading USDT perpetuals are eligible for the displayed top gainer / top loser. This uses Pionex's rolling 24-hour ticker, not UTC daily candles.

The workflow first queries the unfiltered Bot Orders list, then separately tests `buOrderTypes=futures_combo`. The report compares the filtered result with the unfiltered control and records whether the supplied running bot ID matched, without printing that ID. A rejected filter is reported as an API error rather than interpreted as proof that the bot is unsupported. The Bot Orders report includes the observed `buOrderType`, safe order metadata, top-level field names and a sanitized recursive shape of `buOrderData`. Order IDs, account/key IDs, notes, custom names, investment amounts, balances and PnL are not emitted. A small allowlist exposes non-sensitive strategy metadata such as leg symbols/sides, leverage and rebalance/threshold settings when present.

## Required repository secrets

The workflow reads the same variable names as the existing Pionex repositories:

- `PIONEX_API_KEY`
- `PIONEX_API_SECRET`

The key needs **Bot reading** permission for the Bot Orders request. The public market endpoints do not require credentials. No additional secret is introduced.

## Safety boundary

The discovery client only permits HTTP `GET`. It has no create, cancel, close, edit, transfer or other trading-mutation methods. The workflow is manual-dispatch only; it has no cron schedule and does not create, change or close any bot. Do not add a trading schedule until the native Pair Futures API contract has been established and independently verified.

The current public Pionex Bot OpenAPI documents a generic Bot Orders list but enumerates `futures_grid`, `future_hedge_grid`, `spot_grid` and `smart_copy` as supported bot types. Pair Futures / Futures Combo is not currently represented in that published schema. The unfiltered list remains the control, while the separate `futures_combo` filter probe tests whether the frontend identifier is accepted by the API. Neither query mutates bot state.

## If the new bot is not visible in Bot Orders

Use Pionex's web application in a desktop browser:

1. Open browser Developer Tools → **Network** and select **Fetch/XHR**.
2. Create the dummy bot manually and inspect the requests made by the application.
3. Record the request method, URL path, query parameter names, JSON request field names and response field names for list/detail/create operations. Do not record request headers containing cookies, API keys, signatures or authorization tokens.
4. If testing close is necessary, close the dummy bot manually in Pionex and capture the request in the same sanitized way.
5. Share the sanitized endpoint/method/payload schema or a carefully redacted capture. Never upload an unredacted HAR file: HAR files often contain live session cookies and authorization headers.

Internal application endpoints are not automatically supported public APIs. Before using one for automation, establish that Pionex permits the integration and that the observed request is stable and authorized for API use.

## Local verification

```sh
node --check pionex-api.mjs
node --check combo-discovery.mjs
node --check combo-discovery.test.mjs
node combo-discovery.test.mjs
```
