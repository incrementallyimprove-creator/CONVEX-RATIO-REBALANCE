# Pair Futures API discovery notes

## Confirmed public market-data contracts

The official `pionex-official/pionex-open-api` `openapi_futures.yaml` documents:

- `GET /api/v1/common/symbols` with `type=PERP` and `status=TRADING`. Perpetual symbol metadata includes `symbol`, `contractType`, `baseCurrency`, `quoteCurrency` and `status`.
- `GET /api/v1/market/tickers` with `type=PERP`. It is explicitly described as 24-hour rolling-window price-change statistics; each ticker includes `symbol`, `open`, `close`, `high`, `low`, `volume`, `amount`, `count` and `time`.

The ranking used by this project is the ticker rolling return:

`return24hPct = (Number(close) / Number(open) - 1) * 100`

The discovery summary ranks only currently trading USDT perpetuals. It does not use 1D candles or UTC day boundaries.

**Live response note (2026-12-21):** the authenticated workflow successfully read 538 symbol rows and 537 ticker rows, but observed symbol objects did not include the OpenAPI-described `contractType` field. They did include `type`, `quoteCurrency` and `status`. Eligibility therefore accepts `type=PERP` (the value corresponding to the request filter) or `contractType=PERPETUAL` (the published schema form), while still requiring `status=TRADING` and `quoteCurrency=USDT`. A regression test covers this observed live shape.

## Confirmed generic Bot Orders contract

The official `pionex-official/pionex-open-api` `openapi_bot.yaml` documents:

- `GET /api/v1/bot/orders`
- `status=running|finished`
- optional `pageToken`
- `data.results` and nullable `data.nextPageToken`
- `buOrderType`, `buOrderId`, `base`, `quote`, `status`, `createTime`, `closeTime` and dynamic `buOrderData`.

The published schema describes `futures_grid`, `future_hedge_grid`, `spot_grid` and `smart_copy`; it does not define Pair Futures / Futures Combo in its current bot-type enumeration or provide Combo detail/create/close endpoint schemas.

The probe deliberately omits `buOrderTypes` so the exchange can return any type it makes available even if it is newer than the published enumeration. It records only the order type, a constrained set of safe metadata and a sanitized recursive shape. It never writes to the exchange.

## Credential and signing convention

The sibling `incrementallyimprove-creator/pionex-grid-restarter` reads these exact environment variables:

- `PIONEX_API_KEY`
- `PIONEX_API_SECRET`

Its signed GET convention is HMAC-SHA256 hex over `GET + path + sorted query string including timestamp`, sent using `PIONEX-KEY` and `PIONEX-SIGNATURE`. This discovery client reuses that read-only signing convention and does not add other credentials.

## Current unresolved questions

The dummy bot experiment must determine:

1. Whether `/api/v1/bot/orders?status=running` returns a Futures Combo bot.
2. Its exact `buOrderType` value.
3. Whether `buOrderData` exposes the legs, side, leverage, allocation, rebalance period and threshold mode.
4. Whether a separate, documented API exists for Combo detail, create and close.
5. If the application uses undocumented internal endpoints, whether Pionex explicitly permits their use for external automation and supplies a stable contract.

No unsupported endpoint is guessed in this repository. A successful discovery report is not evidence that the full management API is available.


## Live account discovery — 2026-12-21

The indirect-commit-triggered read-only run [#3](https://github.com/incrementallyimprove-creator/CONVEX-RATIO-REBALANCE/actions/runs/50859872336) completed successfully.

- The unfiltered authenticated running-order list returned exactly one order.
- Its `buOrderType` was `futures_grid`, status `open`, base `ETH.PERP`, quote `BTC`.
- Its `buOrderData` contained grid-style fields such as `gridType`, `gapGridData`, `bottom`, `gridProfit`, and `leverage`; the visible schema did not contain explicit Combo / pair-leg / rebalance-interval fields.
- This identifies the order exposed by Bot Orders. It does **not** conclusively prove whether it is the user's manually created Futures Combo dummy; the user must confirm whether the displayed ETH.PERP/BTC pair matches that dummy. Do not treat this one order as proof that the Combo product is represented by the Futures Grid API.
- Rolling 24-hour market ranking succeeded with 482 eligible trading USDT perpetuals, 481 matching tickers and one eligible symbol without a valid matching ticker. At the run's observation time, the top gainer was `XDP_USDT_PERP` (+19.67509025%) and the worst loser was `INIT_USDT_PERP` (-51.11782477%). These are a timestamped snapshot, not durable strategy assumptions.

The Bot Orders discovery and market-data ranking were read-only. No bot was created, modified, cancelled or closed.

## Daily Sortino monitor market-data contract

The official Futures Market API documents:

- `GET /api/v1/market/klines`
- `symbol` required
- `interval=1D`
- `endTime` in milliseconds; the monitor sets it to one millisecond before the UTC daily boundary so the in-progress candle is not included
- `limit=8` to obtain eight completed daily candles and derive seven close-to-close returns
- Kline rows include `time`, `open`, `close`, `high`, `low` and `volume`; returned rows are sorted newest first

Daily candles are UTC-aligned. The five-minute monitor processes the latest completed UTC boundary once and records only that boundary in the public repository. GitHub Actions scheduling is best-effort.

## Trailing-stop execution blocker

The published Futures OpenAPI documents `POST /uapi/v1/trade/order` and `POST /uapi/v1/trade/trigger` for standard futures orders and trigger/TP-SL behavior. The inspected public specification does not document a native trailing-stop order type or a verified read operation that returns native trailing-stop state associated with a position. Product documentation confirms that the Pionex interface offers trailing stops, but interface availability is not an API contract.

Do not infer that a fixed trigger is a trailing stop. Live rebalance must remain disabled until a supported API can identify active trailing stops and associate them with the exact position. Position ownership and account-mode semantics must also be verified before closing anything.
