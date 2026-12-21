# CONVEX-RATIO-REBALANCE

This repository is currently in the **read-only Pair Futures API discovery stage**. It is not yet a live trading controller.

## First experiment: identify the Futures Combo order schema

1. In Pionex, manually create one small Futures Combo / Pair Futures bot. Use an amount you are comfortable risking; the probe cannot create or close bots.
2. Confirm the bot is visible as running in the Pionex application.
3. Open this repository's **Actions** tab.
4. Select **Pionex Futures Combo discovery — READ ONLY**.
5. Choose **Run workflow** on `main`.
6. Open the completed run and inspect its **Pionex Futures Combo discovery (read only)** job summary.

The investigation is now **ID-first**. It starts with the known frontend order ID and works backwards before making API type assumptions:

1. Fetch the Pionex detail-page HTML containing the frontend `orderId` and `orderType=futures_combo`.
2. Fetch the public share-page HTML for the same running bot.
3. Extract and inspect referenced JavaScript bundles for the frontend's order-ID handling, bot-type discriminators, and API route/parameter strings.
4. Report matching contexts with UUIDs and likely secret-like values redacted, including the detail-fetch method, runtime dependency-provider injection, host configuration and authentication path. This is a public unauthenticated GET-only inspection; it does not read browser cookies or authenticated session state.
5. Query the authenticated generic running-order list using the repository read-only Pionex client. The client now reuses the browser-origin headers already used by the separate Grid Restarter implementation.
6. The frontend detail function is `queryGridOrderBasicByIdWithRestApi(orderId, orderType)`. For `futures_combo`, it calls `Network.get` with `AuthType.Access` at `{tradingBotApiHost}/futures_combo/{orderId}/`. The route is verified, but the concrete `tradingBotApiHost` is not yet resolved: the accessible share-page bundle installs a stub dependency provider that omits that host, while the main `www.pionex.com` detail page is returned as a Cloudflare challenge to GitHub Actions. The share-service paths `/kol-apis/fapi/v1` and `/kol-apis/tapi/v1` are not substitutes. Do not retry the blocked share endpoint, bypass the challenge, or guess a host. The existing `PIONEX_API_KEY` / `PIONEX_API_SECRET` authenticate documented API-key requests; they are not demonstrated to supply the frontend `AuthType.Access` session token. Do not attempt the detail GET until both the real runtime host and a compatible authorized credential are established.
7. Query public perpetual market data for the rolling 24-hour top gainer/loser comparison.

The rolling 24-hour return is calculated as `(close / open - 1) * 100`. Only trading USDT perpetuals are eligible for the displayed top gainer / top loser. This uses Pionex's rolling 24-hour ticker, not UTC daily candles.

The Bot Orders report includes the observed `buOrderType`, safe order metadata, top-level field names and a sanitized recursive shape of `buOrderData`. Order IDs, account/key IDs, notes, custom names, investment amounts, balances and PnL are not emitted. A small allowlist exposes non-sensitive strategy metadata such as leg symbols/sides, leverage and rebalance/threshold settings when present.

## Required repository secrets

The workflow reads the same variable names as the existing Pionex repositories:

- `PIONEX_API_KEY`
- `PIONEX_API_SECRET`

The key needs **Bot reading** permission for the Bot Orders request. The public market endpoints do not require credentials. No additional secret is introduced.

## Safety boundary

The discovery client only permits HTTP `GET`. It has no create, cancel, close, edit, transfer or other trading-mutation methods. The workflow supports manual dispatch and a narrowly scoped push trigger on `.discovery-trigger`; it has no cron schedule and does not create, change or close any bot. Do not add a trading schedule until the native Pair Futures API contract has been established and independently verified.

The current public Pionex Bot OpenAPI documents a generic Bot Orders list but enumerates `futures_grid`, `future_hedge_grid`, `spot_grid` and `smart_copy` as supported bot types. Pair Futures / Futures Combo is not currently represented in that published schema. The unfiltered list remains a secondary control. The primary investigation follows the known bot ID through the public frontend and share-page resources; the dedicated detail-route request is experimental. Neither query mutates bot state.

## If public frontend resources are insufficient

The public HTML and static bundles may not reveal authenticated XHR calls. The workflow records this limitation rather than guessing that a candidate route is valid. The next step is to obtain the main application runtime-provider configuration and an authorized access-token source without exporting raw HAR files or session cookies. The current share-page runtime stub is not the main trading application provider. Internal application endpoints are not automatically supported public APIs; establish permission and stability before using one for automation.

## Android frontend cross-check (read-only)

The official Android application bundle independently confirms the Futures Combo order-type mapping: `futures_combo` maps to `exchangeFuturesComboOrder`. It also contains dedicated converters `_convertToFuturesComboOrderInfo` and `_convertToFuturesComboPortfolioItem`. These confirm the product-specific order model; they do not establish a public API route.

The mobile `HostConfigManager` builds its runtime `HostConfig` from `shared.getSnapshot().rawConfig`, selecting `rawConfig.api[currentApiKey]` and `rawConfig.web[currentWebKey]`. Its API host map includes `tradingBotApi` and `futureApi`. The same module contains `loadFromStorage`, `readPersistedSnapshot`, `commitHostSnapshot`, `buildHostIndex`, `getSelectableLines` and `probeLine`. The persisted snapshot can be read and committed, but the code that initially supplies the raw configuration has not yet been identified.

The APK does not contain a verified static trading API hostname. A native library exposes a `setHostConfig` method name, but no JavaScript call site connecting that method to the trading host has been established. Do not treat it as the source of `tradingBotApi` without tracing the configuration payload.

The API line-probe generator checks candidate `api` and `publicApi` hosts with a GET to `/v1/timestamp/`; the web probe separately checks web/account-service availability. These are line-health checks, not Futures Combo detail requests. The bundle also exports the S3 probe path `common_s3_file/common_config.json`, but the inspected API-probe generator does not itself fetch that file, and no static origin for it has been established. A Firebase Remote Config wrapper is present, but no call site tying it to `rawConfig` was found in the inspected bytecode.

This mobile analysis does not replace the main web application's `tradingBotApiHost` provider. The frontend detail route remains `GET {tradingBotApiHost}/futures_combo/{orderId}/`, and the actual host and compatible authenticated credential remain unresolved. No request has been sent to a guessed host.

## Local verification

```sh
node --check pionex-api.mjs
node --check combo-discovery.mjs
node --check combo-discovery.test.mjs
node combo-discovery.test.mjs
```
