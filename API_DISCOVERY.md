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

## Retired Pionex Sortino market-data contract

The legacy Sortino code used the following pre-migration contract. Its monitor and live-deployment workflows have been retired in favor of the Bitget UTA implementation below.

The official Futures Market API documents:

- `GET /api/v1/market/klines`
- `symbol` required
- `interval=1D`
- `endTime` in milliseconds; the monitor sets it to one millisecond before the UTC daily boundary so the in-progress candle is not included
- `limit=8` to obtain eight completed daily candles and derive seven close-to-close returns
- Kline rows include `time`, `open`, `close`, `high`, `low` and `volume`; returned rows are sorted newest first

Pionex daily candles were UTC-aligned. The retired monitor processed one completed UTC boundary and stored a public day marker.

## Trailing-stop execution blocker

The published Pionex Futures OpenAPI documents `POST /uapi/v1/trade/order` and `POST /uapi/v1/trade/trigger` for standard futures orders and trigger/TP-SL behavior. The inspected public specification does not document a native trailing-stop order type or a verified read operation that returns native trailing-stop state associated with a position. Product documentation confirms that the Pionex interface offers trailing stops, but interface availability is not an API contract.

Do not infer that a fixed trigger is a trailing stop. Live rebalance must remain disabled until a supported API can identify active trailing stops and associate them with the exact position. Position ownership and account-mode semantics must also be verified before closing anything.

## Bitget UTA v3 public and read-only contracts

The Bitget Sortino replacement uses only the UTA v3 API at `https://api.bitget.com`, category `USDT-FUTURES`, and native symbols such as `BTCUSDT`.

### Public market data

The current official [Market Data catalog](https://www.bitget.com/docs/catalog/market/market-data) documents:

- `GET /api/v3/market/instruments` with `category=USDT-FUTURES`. The current request has no pagination parameter; validate the single complete response and reject duplicate symbols. Relevant fields include `quoteCoin`, `type`, `status`, `quantityMultiplier`, `quantityPrecision`, `priceMultiplier`, `pricePrecision`, `minOrderQty`, `minOrderAmount`, and `maxOrderQty`.
- Eligible instruments use quote coin `USDT`, perpetual `type`, and online status. The signal implementation retains every eligible instrument.
- `GET /api/v3/market/candles` supports `interval=1H`, `startTime`, `endTime`, and a maximum `limit` of 1,000. The documented row is `[timestamp, open, high, low, close, baseVolume, quoteTurnover]` and timestamps are Unix milliseconds.
- A read-only live check on 2026-12-23 observed Bitget `1D` candle timestamps at 16:00 UTC. Since the current catalog does not document the `1D` timezone, the strategy requests 192 consecutive `1H` candles and reconstructs UTC daily closes from the 23:00 UTC hourly rows. The live BTCUSDT check returned 192 hourly rows for eight complete UTC days; this is public-market-data evidence, not private or mutation validation.
- `GET /api/v3/market/time` returns `data.serverTime` in Unix milliseconds. Private requests require a recent successful synchronization.

### Authentication and account reads

The current [UTA REST API guide](https://www.bitget.com/docs/uta/rest-api) specifies HMAC-SHA256 with Base64 output. The implementation signs the exact serialized request query/body and uses only `BITGET_API_KEY`, `BITGET_API_SECRET`, and `BITGET_API_PASSPHRASE`.

Documented read operations include:

- `GET /api/v3/account/settings` — UTA management read; returns account mode, hold mode, and symbol configuration. The response includes a private UID and must stay in memory.
- `GET /api/v3/position/current-position?category=USDT-FUTURES` — UTA trade read; positions are under `data.list`.
- `GET /api/v3/trade/unfilled-orders?category=USDT-FUTURES&limit=100` — UTA trade read; paginate with the returned cursor and reject a repeated or incomplete cursor chain.
- `GET /api/v3/trade/unfilled-strategy-orders?category=USDT-FUTURES` — UTA trade read; used only for a read-only status check.
- `POST /api/v3/account/max-open-available` — documented as a read-only UTA trade read operation. For futures, the available amount is denominated in quote coin (USDT); it is not called by the blocked monitor because no live sizing path is enabled.

The account-assets endpoint is not used as a futures-USDT collateral source: its `assets[].available` field is documented for spot availability, and `effEquity` is USD cross-margin effective equity. No account setting is changed, no leverage is set, and no transfer, borrow, withdrawal, place, cancel, or close operation is in the runtime allowlist.

### Native trailing-stop release blocker

The [current strategy-trading catalog](https://www.bitget.com/docs/catalog/trading/strategy-trading) lists `trailing_stop` for USDT-FUTURES, describes common order-side rules, and currently documents `clientOid` support for all strategy types. However, its rendered current catalog omits the detailed `trailingStopParams` field contract and does not specify which reduce-only protections apply to a trailing stop.

The [August 2026 changelog](https://www.bitget.com/docs/uta/changelog/2026-08) lists `trailingStopParams` and its fields: `activationPrice`, `activationType`, `trailType`, `trailVariance`, `preOrderType`, and `preOrderPrice`. The older [legacy place-strategy-order page](https://www.bitget.com/legacy-docs/uta/strategy/Place-Strategy-Order) describes those fields and the ratio range, but conflicts with the current catalog on `clientOid` support. It also says trailing starts when market reaches the activation price without defining the side-relative boundary for protecting an already filled long or short, and the reduce-only field is documented for other strategy types rather than explicitly for trailing stops.

Because order submission could create unprotected or position-reversing exposure, no entry, close, cancel, leverage change, or trailing-stop mutation is implemented. `BITGET_TRAILING_STOP_CONTRACT_UNVERIFIED` remains a hard release blocker. The scheduled workflow performs public signal work and, when all three Bitget secrets exist, a sanitized read-only account preflight only. Pending acknowledgements are not treated as active protection.

Recheck these contracts against the linked official pages before changing the blocker. Third-party SDKs and UI behavior are not sufficient evidence for exchange mutation semantics.
