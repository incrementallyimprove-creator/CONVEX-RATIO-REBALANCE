# Bitget UTA Sortino Migration Plan

Plan status: implementation complete for public signals and read-only preflight; live trading blocked by the documented trailing-stop contract gap. Last updated: 2026-12-23.

## Current state and evidence

- Repository: `incrementallyimprove-creator/CONVEX-RATIO-REBALANCE`, branch `main`, starting commit `b4c2e89fee4233b23ceb0e410aec28aeb06c94a6c01adfb10823c0003e18a990`.
- `sortino-strategy.mjs` implements the intended seven-return signed Sortino ranking, sample volatility and inverse-volatility weights, but accepts Pionex suffix symbols.
- `sortino-monitor.mjs` reads Pionex public instruments and candles. `.github/workflows/daily-sortino-monitor.yml` has push/dispatch triggers but no schedule.
- `sortino-live-deploy.mjs` can internally transfer funds, configure leverage/margin, submit and cancel Pionex orders. It rejects positions instead of proving ownership and has no native protective trailing-stop lifecycle.
- `.github/workflows/sortino-live-deploy.yml` can run from push, workflow completion and manual dispatch. This is an active unsafe Pionex Sortino path and is the first retirement target.
- `sortino-account-preflight.mjs`, `sortino-account-configure.mjs`, `pionex-trading-api.mjs`, and their tests implement legacy Pionex private operations. They must not be used by the Bitget path.
- `AGENTS.md` still requires Pionex-only, read-only Sortino behavior and Pionex secrets. Replace only its Sortino instructions with the Bitget safeguards; preserve all Pionex Combo and Git object-format instructions.
- `README.md` already identifies Bitget as the target and says the migration is pending. `API_DISCOVERY.md` documents the separate Combo discovery and a Pionex trailing-stop blocker; retain those findings and add current Bitget contracts.
- The public `state/last-sortino-signal.json` is a large candidate snapshot. `state/last-sortino-utc-day.txt` and `state/last-sortino-live-attempt.txt` are legacy public markers. New state must contain public signal data and UTC status only.
- Baseline command: `node combo-discovery.test.mjs`, `node pionex-frontend-trace.test.mjs`, `node sortino-strategy.test.mjs`, `node sortino-monitor.test.mjs`, `node sortino-account-preflight.test.mjs`, `node pionex-trading-api.test.mjs`, `node sortino-account-configure.test.mjs`, `node sortino-live-deploy.test.mjs`. All passed before edits.
- Baseline Combo hashes were recorded for `combo-discovery.mjs`, `combo-discovery.test.mjs`, `pionex-frontend-trace.mjs`, `pionex-frontend-trace.test.mjs`, `pionex-api.mjs`, and `.github/workflows/combo-discovery.yml`; compare them after migration.

## Implementation status after official-source review

- The current strategy catalog confirms UTA `trailing_stop` support and generic side/position-side rules, but the rendered current catalog omits detailed trailing parameter fields and does not specify whether one-way trailing exits are reduce-only. The August 2026 changelog lists `trailingStopParams`; the older detail page conflicts with current catalog `clientOid` behavior. The exact unresolved references and reason are recorded in `API_DISCOVERY.md` and the build log.
- The public signal pipeline, HMAC read client, scheduled account read-only preflight, event decision gate, tests, and workflow can be completed without guessing those semantics.
- No Bitget order mutation method is in the client allowlist. The scheduled job cannot place, cancel, amend, set leverage, transfer, borrow, or close positions. Therefore the production rebalance portion and this exchange migration are **Blocked/incomplete** until the current official contract resolves the documented gap.

## Prompt review changes to make before runtime implementation

1. Use the current UTA catalog and current changelog as the primary documentation. The legacy strategy page conflicts with current `clientOid` support.
2. Correct permissions: UTA management read covers account settings/assets; UTA trade read covers positions/orders/fills and the read-only max-open-available POST; UTA management read/write is needed only for set-leverage.
3. Sign the exact query string serialized and transmitted. Do not require a separate query sort that is not an API contract.
4. Instrument discovery has no documented pagination parameter. Validate the full returned array and duplicates; do not add guessed pagination.
5. Current strategy-order documentation supports deterministic `clientOid` on every strategy type, including `trailing_stop`, with a 1–32 character format and six-hour idempotency. Keep full list/history reconciliation beyond that window.
6. Use the documented futures `max-open-available` quote-coin `available` value and validate each candidate leg against its directional max-open/order-cost fields. Do not infer collateral from a spot-only `assets[].available` field or use `effEquity` as USDT.
7. Make fill-history expiry an explicit management blocker: if the 90-day window no longer proves an open position's ownership, leave exposure untouched and halt; do not force a close/reopen or add private persistence.
8. Use only GitHub's trusted event context for authorization: a YAML schedule-only mutation step plus an application gate reading the built-in `GITHUB_EVENT_NAME`; no CLI override, input or user-defined variable can authorize trading.
9. Keep any unsupported trailing activation, `reduceOnly`, position-side or active-protection semantics as a release gate. Do not create entries unless the documented path can prove the intended immediate protection and exact association.
10. Explicitly distinguish code/test completion from live-management eligibility. If an API safety guarantee remains unsupported, the workflow may monitor publicly but must report migration incomplete and remain unable to mutate.
11. Preserve UTC daily boundaries by deriving closes from 192 contiguous Bitget 1H candles; public Bitget 1D data was observed at 16:00 UTC and the current catalog does not specify its timezone.

## Target architecture

```mermaid
flowchart TD
  S[Five-minute scheduled workflow] --> O[Trusted event-gated orchestrator]
  P[Push or manual diagnostic] --> O
  O --> M[Public UTA instruments and daily candles]
  M --> R[Pure signed Sortino and validated signal snapshot]
  O --> C{Three canonical secrets present?}
  C -->|No| Q[Sanitized public status; no private calls]
  C -->|Yes| A[Scoped private UTA client]
  A --> F[Settings, positions, orders, fills, collateral preflight]
  F --> G{Ownership, risk, account, event and stop guarantees proven?}
  G -->|No or trailing contract unresolved| H[No mutation; sanitized blocked status]
  G -->|All guarantees proven and schedule only| X[Future idempotent rebalance and native protection]
  X --> Z[Future fill, position and protection reconciliation]
  Z --> T[Persist public UTC success marker]
```

- Keep `sortino-strategy.mjs` exchange independent; change only its symbol contract and tests for native Bitget symbols.
- Add a small HMAC REST adapter, public market-data module, private account/preflight module, and a fail-closed event decision gate. Keep credentials inside the private workflow step. While the API blocker remains, do not implement mutation methods or a hidden placeholder.
- Use one active workflow `.github/workflows/bitget-sortino-main.yml`. The current workflow has no mutation step; push and dispatch run diagnostics only, and scheduled private checks are read-only.
- Reuse public daily signal snapshots by exact UTC as-of date. Do not fetch the complete universe every five-minute tick when a valid snapshot exists.
- Use a deterministic, recoverable in-memory lifecycle. Reconstruct actual exposure from Bitget orders/fills and current positions. Recompute client IDs from signal/action identity; if exchange evidence is incomplete or aged out, stop.
- Keep native Bitget symbols such as `BTCUSDT`, `category=USDT-FUTURES`, decimal quantity strings rounded down to `quantityMultiplier`, and price precision/multiplier constraints.

## API contract and permission matrix

Verified against official Bitget UTA documentation on 2026-12-23. Recheck each contract immediately before implementation and record changes in the build log.

Official sources reviewed:

- [UTA REST API and signing](https://www.bitget.com/docs/uta/rest-api)
- [UTA Quick Start and permissions](https://www.bitget.com/docs/uta/quick-start)
- [UTA best practices](https://www.bitget.com/docs/uta/best-practices-guide)
- [Current market data catalog: instruments, candles and server time](https://www.bitget.com/docs/catalog/market/market-data)
- [UTA instruments response details](https://www.bitget.com/legacy-docs/uta/public/Instruments)
- [UTA account settings](https://www.bitget.com/legacy-docs/uta/account/Get-Account-Setting)
- [UTA account assets](https://www.bitget.com/legacy-docs/uta/account/Get-Account)
- [UTA max-open-available](https://www.bitget.com/legacy-docs/uta/trade/Get-Max-Open-Available)
- [UTA positions](https://www.bitget.com/legacy-docs/uta/trade/Get-Position)
- [UTA order management catalog](https://www.bitget.com/docs/catalog/trading/order-management)
- [UTA fill-history limits and schema](https://www.bitget.com/legacy-docs/uta/trade/Get-Order-Fills)
- [Current strategy-order catalog](https://www.bitget.com/docs/catalog/trading/strategy-trading)
- [August 2026 strategy-order changelog](https://www.bitget.com/docs/uta/changelog/2026-08)
- [April 2026 strategy-order changelog](https://www.bitget.com/docs/uta/changelog/2026-04)

| Operation | Endpoint | Permission | Safety / data contract |
| --- | --- | --- | --- |
| Server time | `GET /api/v3/market/time` | Public | `serverTime` is milliseconds; use bounded offset and the documented 30-second validity window. |
| Instruments | `GET /api/v3/market/instruments?category=USDT-FUTURES` | Public | Single full response; no pagination documented. Require online perpetual USDT instruments; preserve native symbols; quantity step is `quantityMultiplier`. |
| UTC daily closes | `GET /api/v3/market/candles` | Public | Use `interval=1H`, `startTime=asOf-8d`, `endTime=asOf-1ms`, `limit=200`; validate 192 contiguous UTC-aligned rows and derive each day close from its 23:00 UTC candle. Do not use `1D`: live public data was observed at 16:00 UTC and docs do not state its timezone. |
| Account settings | `GET /api/v3/account/settings` | UTA management read | Verify hold mode and per-symbol margin/leverage. Do not change global account/hold mode. |
| Account assets | `GET /api/v3/account/assets` | UTA management read | `assets[].available` is documented as spot availability; `effEquity` is USD cross-margin effective equity. Neither is the USDT collateral source for the preserved formula. |
| Maximum available futures margin | `POST /api/v3/account/max-open-available` | UTA trade read | Read-only POST. For futures `available` is quote coin; use `USDT-FUTURES`, directional side, order type and price; validate `maxBuyOpen`/`maxSellOpen` and `buyOpenCost`/`sellOpenCost` for each leg. `autoBorrow` is not used. |
| Current positions | `GET /api/v3/position/current-position` | UTA trade read | `category=USDT-FUTURES`; without symbol returns all. Read `holdMode`, `posSide`, `marginMode`, `total`, `available`, leverage. |
| Open/history order checks | `GET /api/v3/trade/unfilled-orders`, `/history-orders`, `/order-info` | UTA trade read | Check complete categories/symbols and order status. Acknowledgement is not a fill. |
| Fills | `GET /api/v3/trade/fills` | UTA trade read | 90-day lookback; max 30 days per query; `limit<=100`, cursor pagination; use `clientOid`, `tradeSide=open|close`, `execQty` base quantity and timestamps. |
| Set leverage | `POST /api/v3/account/set-leverage` | UTA management read/write | Only per-symbol futures leverage; never above 5x; read back via account settings. No transfer or account-mode endpoint. |
| Place/cancel ordinary orders | `POST /api/v3/trade/place-order`, `POST /api/v3/trade/cancel-order` | UTA trade read/write | FOK is supported for limit orders; `qty` is base coin; client ID max 32 chars; exact one-way/hedge close semantics required. |
| Create/list/history/cancel protection | `POST /api/v3/trade/place-strategy-order`, `GET /api/v3/trade/unfilled-strategy-orders`, `GET /api/v3/trade/history-strategy-orders`, `POST /api/v3/trade/cancel-strategy-order` | Write for place/cancel, read for list/history; UTA trade | Current catalog lists `trailing_stop` and current `clientOid` support but omits the detailed trailing parameter schema; changelog names the fields; older detail conflicts on `clientOid` and does not establish a trailing reduce-only contract. Runtime allowlist excludes every mutation until resolved. |

The endpoint matrix is documentation evidence, not a list of enabled calls. The implemented Bitget runtime allowlist contains public market-data and account/order reads plus the documented read-only `max-open-available` POST only.

### HMAC signing contract

Read `BITGET_API_KEY`, `BITGET_API_SECRET`, `BITGET_API_PASSPHRASE` only, through one loader. Sign `timestamp + uppercase method + exact requestPath + optional "?" plus exact serialized query + exact serialized body` with HMAC-SHA256/Base64. Serialize query/body once and transmit the same bytes. Retry idempotent reads only; reconcile uncertain POST outcomes before any retry. Redact response/error text that could include private data.

## Signal, sizing and protection invariants

- Seven returns from eight consecutive completed UTC daily closes; arithmetic mean; downside RMS of negative returns with all seven observations in the divisor; zero downside excludes; sample volatility uses `n-1`.
- Highest signed Sortino is long, lowest signed Sortino is short; deterministic symbol tie-break; distinct legs; complete ordered candidate queues; no arbitrary volume or category cutoffs.
- Target leverage is 5x maximum, cross margin, 10% reserve and 0.5% entry price cap. Gross notional is the verified available futures USDT margin times `5 × 0.90`. Allocate inverse-volatility weights; floor quantities to allowed steps and never exceed targets.
- No account mode changes, transfers, withdrawals, borrow/auto-borrow, global setting changes, close-all or cancel-all calls.
- Treat any unexplained positions, orders or fills as a cycle-level no-trade condition. Strategy ownership requires tagged opening/closing fills to reconcile exactly to current positions; no symbol-only inference.
- Every entry and strategy stop uses deterministic unique `clientOid` values within the documented character/length limits. The six-hour idempotency claim does not replace history/list reconciliation after six hours.
- A protective stop must be uniquely associated and verified for each exact owned fill. If activation or close-side semantics cannot be proven from current docs, no new entry is allowed. If fill evidence ages beyond 90 days and ownership is lost, halt and leave exposure untouched.
- A non-schedule event can call no mutation adapter method. Signal-only success is not exchange-rebalance success.

## Workflow and state machine

1. `schedule`, `push` on narrow Bitget paths, or `workflow_dispatch` starts one serialized workflow on `main`.
2. Tests and public signal validation run without credentials. A valid same-day signal avoids another full universe/candle scan.
3. A public status can be emitted if any canonical secret is missing; private calls and live attempt markers are skipped.
4. With credentials, read-only preflight checks settings, collateral, all positions/orders/strategy orders and complete fill history. Any external/unowned activity or unknown state halts.
5. Only trusted `GITHUB_EVENT_NAME=schedule` plus all risk guards allows the mutation boundary. Public diagnostics cannot set or override the event identity.
6. Reconcile all accepted orders by deterministic client ID and real fills. No blind mutation retry after ambiguous acknowledgement. Enter/close exact owned quantities, confirm each fill, attach/confirm each native trailing stop, then persist an idempotency status.
7. Persist only public signal snapshots and non-sensitive UTC status. Never serialize private account or order quantities/identifiers.

Workflow requirements: cron `2-59/5 * * * *` UTC; `schedule`, narrowly path-filtered `push` to `main`, and `workflow_dispatch`; explicit checkout `ref: main`; SHA-256 object format configured before checkout; verified immutable action SHAs; Node 26 LTS; least privilege; one concurrency group with `cancel-in-progress: false`; the private preflight step runs only when `github.event_name == 'schedule'` and is the only step that receives the three secrets; no custom token or `BITGET_ENABLE_TRADING` variable.

## Files and workstream boundaries

| Action | Paths |
| --- | --- |
| Add | `bitget-uta-auth.mjs`, `bitget-uta-auth.test.mjs`; `bitget-market-data.mjs`, `bitget-market-data.test.mjs`; `bitget-sortino-monitor.mjs`, `bitget-sortino-monitor.test.mjs`; `bitget-sortino-account.mjs`, `bitget-sortino-account.test.mjs`; `bitget-sortino-execution.mjs`, `bitget-sortino-execution.test.mjs`; `bitget-sortino-private-preflight.mjs`, `bitget-sortino-private-preflight.test.mjs`; `workflow-contract.test.mjs`; `.github/workflows/bitget-sortino-main.yml`; `BITGET_MIGRATION_BUILD_LOG.md`. |
| Change | `BITGET_SORTINO_MASTER_PROMPT.md` (document corrections below); `AGENTS.md`; `README.md`; `API_DISCOVERY.md`; `sortino-strategy.mjs` and `.test.mjs`; shared `.github/workflows/tests.yml` as necessary for CI coverage. |
| Retire | `.github/workflows/daily-sortino-monitor.yml`, `.github/workflows/sortino-account-preflight.yml`, `.github/workflows/sortino-live-deploy.yml`; Pionex Sortino mutation client/configuration/deploy modules and tests when no active references remain; legacy attempt/day markers. |
| Preserve exactly | `combo-discovery.mjs`, `combo-discovery.test.mjs`, `pionex-frontend-trace.mjs`, `pionex-frontend-trace.test.mjs`, GET-only `pionex-api.mjs`, `.github/workflows/combo-discovery.yml`, and their behavior. |

## Test and verification matrix

- Auth contract: three exact secret mappings, missing-secret fail-closed behavior, no alias/extra token/RSA path, exact HMAC prehash and transmitted query/body bytes, 30-second drift protection, redacted errors.
- Market: full one-response instrument parse, duplicate detection, active USDT perpetual filters, 192 contiguous 1H candle parsing, UTC-day close reconstruction, seven-return calculations, invalid/incomplete request handling, full ranking/ties.
- Account: UTA settings/modes, permissions by endpoint, max-open-available USDT units, cross/5x checks, order filters/precision, one-way and hedge side/reduce-only, no transfer/withdraw route.
- Ownership/execution: 90-day/30-day fill pagination, exact tagged fill reconstruction, external activity denial, unique order/stop IDs, unknown response/timeout handling, FOK ack vs fill, partial fill/recovery, exact owned reduce-only semantics, strategy-stop fields/association/activation and no duplicate/manual stop mutations.
- Workflow/state: five-minute cron, narrow triggers, default-branch checkout, SHA pin/runtime/permissions, secret scoping, schedule-only event gate at YAML and domain layers, no public-state leaks, concurrency, crash/duplicate recovery, missing secret auto-activation on next schedule.
- Regression: all unchanged Combo tests and GET-only behavior. Compare baseline SHA-256 hashes for preserved files.
- Commands at final verification: every repository `*.test.mjs`; `node --check` for each changed `.mjs`; parse all changed YAML with an installed real parser or actionlint; `git diff --check`; inspect full diff and secret-name contract; verify committed files from `main` after commit.

## Rollback and recovery

- Keep the pre-migration commit SHA. If static tests fail or workflow config is unsafe, do not commit. If direct main push is blocked, do not force or weaken branch protections; report the exact constraint.
- Before any scheduled mutation, enforce all preflight and event guards. If any leg/stop fails after a fill, cancel only proven strategy-owned open orders and reduce only the confirmed new strategy-owned fill using verified semantics. If flatness/protection cannot be proved, halt future entries and emit sanitized critical status.
- Recovery re-reads exchange order/fill/position state and recomputes deterministic IDs. It never trusts a public marker alone to infer private state. After the 90-day history window no longer proves ownership, leave the position untouched and mark active management blocked.
- No real exchange mutation is permitted during build verification. No workflow is dispatched to exercise live orders.

## Unsafe conditions that force no-trade

Missing or mismatched credentials; failed UTA permission/account eligibility; stale server time; malformed/incomplete public data; wrong category/status/symbol; unknown account or hold mode; non-cross or leverage above the cap; insufficient margin/minimum/order capacity; any unknown/manual position/order/fill; incomplete/expired ownership evidence; ambiguous stop association; unproven trailing activation or close/reduce semantics; uncertain submission outcome; non-schedule event; failed rollback; or any secret/private-data leakage risk.

## Requirements traceability

Status reflects code, tests and documentation actually completed. `Blocked` rows name the official API gap and remain disabled; a blocked safety gate means the migration is incomplete even when public signal monitoring and CI pass. `R36` remains open until the commit is pushed and verified from `main`.

| ID | Observable requirement | Authoritative source | Planned path/evidence | Status |
| --- | --- | --- | --- | --- |
| R01 | Bitget UTA v3 only; `USDT-FUTURES` and native symbols | Official UTA instrument/order docs | Adapter constants and market/strategy tests | Done |
| R02 | Only three exact Bitget secrets and one centralized loader | User prompt; UTA Quick Start | Auth loader and workflow contract tests | Done |
| R03 | HMAC-SHA256/Base64 signs exact transmitted bytes and bounded clock | UTA REST/Quick Start | Auth signature fixtures and server-time gate | Done |
| R04 | Public requests work without credentials; private operations fail closed when any secret is missing | User prompt | Auth, monitor and private-preflight tests | Done |
| R05 | All eligible active USDT perpetual instruments are returned and validated | UTA market instruments | Full single-response parser tests; no guessed pagination | Done |
| R06 | Exactly eight completed UTC daily closes feed seven returns | Existing strategy; UTA candle docs | Candle boundary and strategy tests | Done |
| R07 | Sortino, zero downside, sample volatility, signed ranking and ties remain exact | Existing strategy/user prompt | Strategy tests | Done |
| R08 | Full candidate queues and affordable fallback preserve rank order | Existing sizing tests/user prompt | Ranking queue exists; affordable order fallback not implemented | Blocked: live sizing and order path stay disabled by R24 |
| R09 | Margin sizing uses verified futures USDT availability × 5 × 0.90 | UTA max-open-available; user prompt | Read-only POST is allowlisted; no sizing path | Blocked: live sizing disabled by R24 |
| R10 | FOK limit entry stays within 0.5% protection and exchange filters | UTA instruments/place order | Public filters are parsed; no order builder | Blocked: no order mutation path under R24 |
| R11 | No transfer, withdraw, borrow, auto-borrow or global account mode setting exists | User prompt | Endpoint allowlist excludes all mutation routes | Done |
| R12 | Account mode, symbol margin and leverage are verified; leverage never exceeds 5x | UTA settings/set leverage | Settings mode shape is checked; leverage checks absent | Blocked: no live execution preflight under R24 |
| R13 | One-way/hedge order and close semantics are correct | UTA place order/strategy order docs | Current docs reviewed; exact trailing close semantics unresolved | Blocked: current docs do not specify trailing reduce-only behavior |
| R14 | Positions, orders and fills are fully reconciled before action | UTA read endpoints/fills | Read-only positions/open orders are checked; fills not reconstructed | Blocked: no order/fill lifecycle under R24 |
| R15 | Strategy ownership is proven by tagged fills reconciled with live position | UTA fills/positions | No ownership engine implemented | Blocked: no live lifecycle under R24 |
| R16 | Unknown/manual activity is never modified | User prompt | No mutation endpoint exists; event gate remains false | Done |
| R17 | Fill history enforces 90-day age and 30-day query windows | UTA fill-history docs | Fill history is not queried | Blocked: no live lifecycle under R24 |
| R18 | Ownership expiry leaves exposure untouched and blocks management | Safety clarification | No exposure management route exists | Blocked: ownership lifecycle not implemented |
| R19 | Order `clientOid` is deterministic, valid, unique per action | UTA order docs | Current catalog contract reviewed; no orders generated | Blocked: no order mutation path under R24 |
| R20 | Unknown order outcomes are reconciled before retry | UTA order/fill read APIs | No order submission path exists | Blocked: no live lifecycle under R24 |
| R21 | Partial fill rollback touches only proven new strategy quantity | UTA order semantics | No rollback path exists | Blocked: no live lifecycle under R24 |
| R22 | Native trailing-stop type and parameters match current official contract | Current strategy docs/changelog | Current catalog/changelog/legacy discrepancy recorded | Blocked: current catalog omits detailed trailing schema |
| R23 | Trailing-stop clientOid/history association is exact and idempotent | Current strategy docs; six-hour period | Current catalog says supported; no stop lifecycle implemented | Blocked: trailing schema/association not sufficiently specified |
| R24 | Stop activation, reduceOnly and position-side semantics are proven before entries | Current strategy docs; safety gate | No mutation methods; blocked status and tests | Blocked: no side-relative activation or explicit trailing reduce-only contract |
| R25 | Existing matching strategy stop is preserved; unknown/ambiguous stop is untouched | User prompt/strategy-order reads | Read-only strategy-order fetch is validated; no association logic | Blocked: exact stop association not implemented |
| R26 | Both legs and their active protection are verified before success | User prompt | No success lifecycle exists | Blocked: native protection contract remains unresolved |
| R27 | Only schedule can call any mutation from trusted event context | User prompt/GitHub workflow context | Event decision tests; workflow has no mutation step | Done (all events are unable to mutate) |
| R28 | Push/dispatch stay read-only and receive no secrets; scheduled preflight skips private calls if any secret is missing | User prompt | Schedule-scoped secret env and workflow/event tests | Done |
| R29 | Workflow runs each five minutes on main with pinned actions and Node 26 | GitHub Actions docs/current action releases | Workflow contract test and verified action SHA refs | Done |
| R30 | State writes are serialized, non-sensitive, atomic and recoverable | User prompt/GitHub Actions | Atomic public signal write; concurrency group; bounded fetch/rebase/push retry; verified public state commit | Done for public signal state |
| R31 | Legacy Pionex Sortino workflows cannot run; old mutation path is retired | User prompt/current workflow files | Legacy workflows, modules, and markers removed | Done |
| R32 | Combo discovery and GET-only client are unchanged | User prompt/baseline hashes | Baseline hash comparison and Combo regression tests | Done |
| R33 | README, AGENTS and API discovery describe actual boundaries | User prompt | Documentation review | Done |
| R34 | Tests, syntax, YAML and diff checks are reported from actual runs | User prompt | Build log with exact commands/results | Done |
| R35 | No real Bitget mutation is used during implementation/verification | User prompt | No exchange mutation method or call; build log attestation | Done |
| R36 | Commit on main and refetch/verify commit if repository allows | User prompt/repo permissions | GitHub owner connection advanced `main` to `f973b9c776f45c830aed9c3c13e4e7a69ce1b7d14844bc81ca7db0c2d6494949`; fetched tree `c3c2819605f4cbee117c2b94f7aebbd3747cd1412739a3fdd389b932aad0dc96` matches the reviewed local tree | Done |
| R37 | Independently assess the trailing multiplier at 1.0x, 1.5x and 2.0x using a reproducible out-of-sample historical window; do not tune the baseline to the ranking sample | User prompt; public Bitget historical market data | Public price history cannot establish stop activation/fill semantics; do not present a price-only proxy as a trailing backtest | Blocked by R24 |\n
