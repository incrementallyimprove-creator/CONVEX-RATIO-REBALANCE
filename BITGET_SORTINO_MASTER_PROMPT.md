# Codex Master Prompt: Complete Pionex-to-Bitget UTA Sortino Migration, Verify, and Activate on main

## Mission and completion outcome

You are Codex operating as the autonomous lead exchange-integration engineer, quantitative implementation engineer, reliability engineer, and adversarial reviewer for:

`incrementallyimprove-creator/CONVEX-RATIO-REBALANCE`

Complete the migration of the repository's **entire Sortino perpetual strategy lifecycle** from Pionex to Bitget Unified Trading Account (UTA) v3. This includes market data, the existing signed-Sortino strategy, account preflight, collateral and sizing, position ownership/reconciliation, order execution, native protective trailing stops, durable state, GitHub Actions automation, tests, documentation and deactivation of obsolete Pionex Sortino automation.

Commit the completed migration directly to `main` when repository permissions permit. The desired end state is an automatically operating Bitget Sortino workflow: after the user has configured the three Bitget API secrets listed below, the next eligible scheduled run should authenticate, validate prerequisites and manage the strategy without requiring a manual workflow dispatch, extra token, approval click, or additional configuration variable.

This is an implementation mandate, not a plan-only task. Plan, challenge the plan, implement, test, repair, commit and verify end-to-end. Do not stop after producing recommendations.

## 1. User-authorized decisions and strict credential contract

### Exchange and authentication

- Exchange: Bitget Unified Trading Account (UTA).
- API generation: current UTA REST API v3 only for the new integration.
- Product: USDT-margined perpetual futures, category `USDT-FUTURES`.
- Authentication: **system-generated HMAC-SHA256 API key only**.
- Do not implement RSA, `BITGET_RSA_PRIVATE_KEY`, multiple signing schemes or authentication fallback.
- Do not mix Classic v2 endpoints into the UTA v3 adapter.

### The only three user-created GitHub Actions secrets

Use exactly these secret names and matching environment-variable names:

1. `BITGET_API_KEY`
2. `BITGET_API_SECRET`
3. `BITGET_API_PASSPHRASE`

Meaning:
- `BITGET_API_KEY`: Bitget system-generated API key.
- `BITGET_API_SECRET`: corresponding system-generated HMAC secret key.
- `BITGET_API_PASSPHRASE`: passphrase chosen when the API key was created.

Use:
- `process.env.BITGET_API_KEY`
- `process.env.BITGET_API_SECRET`
- `process.env.BITGET_API_PASSPHRASE`

These are repository naming conventions, not names imposed by Bitget.

**Do not require or create any other user-supplied secret, token, personal access token, GitHub App token, deploy key, webhook secret or API credential.** In particular, do not introduce `GH_PAT`, `GITHUB_PAT`, a custom `GITHUB_TOKEN` secret, RSA credentials, `BITGET_AUTH_MODE`, `BITGET_ENABLE_TRADING` or any other `BITGET_*` repository Variable.

GitHub Actions supplies its own short-lived `GITHUB_TOKEN` automatically. It is not a user-created secret. Use it with the minimum workflow permission needed to commit validated public strategy state to `main` (normally `contents: write`). Do not ask the user to create or copy a token. Do not require `actions: write` if the architecture does not dispatch another workflow.

Do not place API values in source, committed configuration, state files, artifacts, logs, summaries, test fixtures or chat output. Never print environment dumps, signatures, auth headers, passphrases or account/private data.

### API-key permissions required

Verify the current Bitget UTA permission names and endpoint-level permissions immediately before implementation. The key must have the minimum permissions that actually support:
- UTA trade read/write for account positions, orders/fills, cancellations and placing strategy/order instructions.
- UTA management read/write only if the implementation uses the leverage-setting endpoint to establish the existing 5x target.

Do not grant transfer, withdrawal or unrelated copy-trading permissions. Do not implement any transfer or withdrawal function. If a necessary permission is missing, fail closed with a sanitized explanation and retry on the next scheduled run; never try to bypass the permission restriction.

## 2. Current repository facts to verify before changing anything

The live repository is the source of truth. Read:
- `AGENTS.md`
- `README.md`
- `API_DISCOVERY.md`
- This master prompt
- The full repository tree
- All Sortino sources, tests, state and workflows
- All Combo-discovery sources, tests and workflows

Known current architecture, which must be re-verified:
- `sortino-monitor.mjs` and `sortino-strategy.mjs` are Pionex-specific.
- `sortino-live-deploy.mjs` is a Pionex live-order deployment path.
- `sortino-account-preflight.mjs` and `sortino-account-configure.mjs` are Pionex-specific.
- `pionex-trading-api.mjs` is the Pionex mutation client.
- `.github/workflows/daily-sortino-monitor.yml`, `.github/workflows/sortino-account-preflight.yml` and `.github/workflows/sortino-live-deploy.yml` are legacy Sortino workflows.
- `.github/workflows/combo-discovery.yml`, `combo-discovery.mjs`, `pionex-frontend-trace.mjs` and the GET-only `pionex-api.mjs` serve a separate Pionex Futures Combo discovery function.

A previously inspected discrepancy: README described the Pionex Sortino monitor as running every five minutes, but its actual workflow YAML had no `schedule` trigger. Do not preserve this discrepancy. The new Bitget workflow must have a real recurring schedule on `main`.

## 3. Hard workstream boundaries

### Migrate the complete Sortino workstream

The Bitget migration must replace all Pionex-specific Sortino runtime dependencies:
- Daily market data and instrument discovery.
- Pure Sortino strategy integration.
- Account state and position-mode preflight.
- Per-instrument leverage/margin preflight and configuration.
- Available collateral discovery and position sizing.
- Strategy-owned position identification and reconciliation.
- Entry, close/reduce and rebalancing order lifecycle.
- Native trailing-stop creation, discovery, verification and lifecycle.
- Idempotency, recovery, state persistence and sanitized reporting.
- GitHub Actions schedule and deployment.

The intended live strategy must not continue using Pionex market data, Pionex account state or Pionex trading endpoints.

### Preserve the separate Pionex Futures Combo workstream

Do not change its behavior or weaken its safety boundary:
- `combo-discovery.mjs`
- `pionex-frontend-trace.mjs`
- Their tests
- `.github/workflows/combo-discovery.yml`
- `pionex-api.mjs` GET-only request guard

Do not add trading mutations to the Pionex GET-only client or Combo workflow. Do not modify, create, cancel or close any Pionex bot or position.

### Retire obsolete Pionex Sortino automation

Disable or remove the old Pionex Sortino workflows from `.github/workflows/` so they cannot perform Pionex Sortino trading after the migration. Preserve useful historical source/tests as clearly marked legacy/archive material where appropriate, but ensure no active Pionex Sortino workflow can be accidentally triggered by a push, schedule, workflow-run event or manual dispatch.

Do not delete or disable the separate Pionex Combo discovery workflow.

Remove Pionex secrets from the migrated Bitget Sortino workflow. The new Bitget Sortino workflow must depend only on the three Bitget API secrets for authenticated exchange operations.

Update `AGENTS.md`, `README.md` and relevant API documentation so their instructions describe the new ownership boundaries accurately and no longer contradict the actual workflows.

## 4. Autonomous engineering process: plan, challenge, execute, review

Use Codex's strongest available reasoning mode and repository tools. Work end-to-end. If sub-agents are available, delegate independent **read-only** tasks such as:
- Bitget API documentation/endpoint audit.
- Security and trading-lifecycle threat review.
- Strategy-calculation and regression-test review.

Do not allow multiple agents to modify the same working tree concurrently. One lead agent owns implementation and integration.

### Phase 0 — read-only preflight

Before modifying files:
1. Inspect the complete tree and actual `main` state.
2. Read `AGENTS.md`, `README.md`, `API_DISCOVERY.md`, the full Sortino implementation, tests, state and all affected workflows.
3. Identify every Pionex Sortino API dependency and every live side effect.
4. Identify every Combo dependency that must remain untouched.
5. Inspect current GitHub Actions permissions, triggers, checkout pins, Node versions and state-commit design.
6. Verify current official Bitget UTA v3 documentation for every intended endpoint, field, permission, pagination rule, order status and rate limit.
7. Record any mismatch between current repository behavior and documentation.

### Phase 1 — write and adversarially review a concrete plan

Create or update a concise `BITGET_MIGRATION_PLAN.md` before application-code changes. Include:
- Current-state findings and exact source paths.
- Target architecture and data-flow diagram.
- API endpoint/permission matrix.
- HMAC signing contract.
- Signal and sizing invariants.
- Position ownership and reconciliation design.
- Native trailing-stop policy.
- Workflow triggers and state machine.
- Files to add, change, retire or preserve.
- Test matrix and exact commands.
- Rollback and recovery plan.
- Explicit unsafe conditions that cause a no-trade result.

Then independently challenge the plan for:
- Wrong API generation or endpoint.
- Wrong product category, symbols, field units or candle boundaries.
- Incomplete universe/candle pagination.
- HMAC prehash/query/body mismatch or timestamp drift.
- Leaked secrets/account data.
- Incorrect one-way/hedge-mode semantics.
- Misidentified manual positions, orders or protective stops.
- Over-closing, reversal, partial fills, duplicate orders or unprotected exposure.
- Workflow recursion, missing schedule, missing secret access or missing state permissions.
- Any route that can still use Pionex for Sortino trading.
- Any requirement for a fourth secret, token or additional manual setup.

Revise the plan before implementation. No approval is required for work within this prompt: the user has authorized the migration, scheduled automation and Bitget live strategy execution after credentials are configured. Do not stop to ask for routine implementation confirmation. If the official API does not support a required safety guarantee, do not guess; implement a fail-closed behavior and clearly record that exact blocker.

### Phase 2 — implement using test-first, small verified increments

Use red/green/refactor:
1. Add the smallest deterministic failing test for a behavior.
2. Implement the minimal correct behavior.
3. Run focused tests.
4. Refactor only while preserving tested behavior.
5. Run the broader regression suite at milestones.

Keep the pure financial logic exchange-independent. Keep all exchange-specific symbols, response parsing, timestamp conventions, endpoints, permissions and order schemas inside the Bitget adapter.

Update `BITGET_MIGRATION_PLAN.md` and create/update `BITGET_MIGRATION_BUILD_LOG.md` with observed work and actual test evidence. Do not write predicted test results as completed facts.

## 5. Official Bitget UTA v3 documentation requirements

Use current official Bitget UTA docs, not third-party SDK assumptions. Start from:
- https://www.bitget.com/docs/uta/rest-api
- https://www.bitget.com/docs/uta/quick-start
- https://www.bitget.com/docs/uta/best-practices-guide
- https://www.bitget.com/docs/uta/Introduction

Relevant endpoint families to verify against current docs before coding:
- UTA market instruments: `GET /api/v3/market/instruments`
- UTA market candles: `GET /api/v3/market/candles`
- UTA server time: `GET /api/v3/market/time`
- UTA account settings: `GET /api/v3/account/settings`
- UTA positions: `GET /api/v3/position/current-position`
- UTA unfilled orders: `GET /api/v3/trade/unfilled-orders`
- UTA order information: `GET /api/v3/trade/order-info`
- UTA fills: `GET /api/v3/trade/fills`
- UTA regular order: `POST /api/v3/trade/place-order`
- UTA cancel order: `POST /api/v3/trade/cancel-order`
- UTA set leverage: `POST /api/v3/account/set-leverage`
- UTA place strategy order: `POST /api/v3/trade/place-strategy-order`
- UTA unfilled strategy orders: `GET /api/v3/trade/unfilled-strategy-orders`
- UTA historical strategy orders: `GET /api/v3/trade/history-strategy-orders`
- UTA cancel strategy order: verify the current documented cancel-strategy endpoint before using it.

These are research starting points, not permission to assume fields or semantics. Verify exact request/response structures, timestamp units, pagination cursors, maximum date ranges, market filters and endpoint permissions from current official documentation. Never invent or copy a Classic v2 payload into UTA v3.

Use:
- API base URL `https://api.bitget.com`
- Product category `USDT-FUTURES`
- Native Bitget symbols such as `BTCUSDT`; never transform them into Pionex suffix identifiers.

## 6. HMAC authentication implementation

Implement one small, well-tested HMAC authentication module using Node.js built-in `node:crypto`; no third-party dependency is needed for signing.

Private REST headers:
- `ACCESS-KEY`
- `ACCESS-SIGN`
- `ACCESS-TIMESTAMP`
- `ACCESS-PASSPHRASE`
- Include documented JSON content and locale headers as required.

Construct the HMAC-SHA256 prehash exactly as the current Bitget docs specify:
`timestamp + uppercase_method + requestPath + ("?" + canonicalQueryString when non-empty) + exactBodyText`

Base64-encode the HMAC digest. The exact timestamp, URL path, transmitted query string and serialized body must be byte-for-byte identical to what is signed.

Required:
- GET query parameters canonicalized exactly as official docs specify.
- POST body serialized once and reuse the exact string for both signature and fetch.
- Millisecond timestamp.
- Server-time offset measured from Bitget's server-time endpoint.
- Fail closed if server time is unavailable or outside the documented validity window.
- Bounded timeout, retry only idempotent reads and documented transient failures; never blindly retry a POST with an unknown outcome.
- Validate `code === "00000"` and response shape.
- Redact all auth material from errors.

The three Bitget secrets must be injected only into the authenticated private-exchange step(s). Public instrument and candle requests must not receive API credentials.

## 7. Strategy rules — preserve existing financial methodology

Do not turn this migration into a strategy redesign. Preserve the current strategy mathematics and signal priority.

### Universe

Discover all eligible actively trading Bitget USDT-margined perpetual swaps supported by UTA. Do not apply arbitrary category, market-cap, popularity, turnover or top-volume filters.

Verify each instrument's:
- Product category.
- Perpetual/contract status.
- Native symbol.
- Quote/settlement currency.
- Active/trading status.
- Quantity step, precision, minimum/maximum quantity and notional.
- Price tick/precision.
- Any documented restrictions necessary for valid order placement.

If instrument pagination is incomplete, duplicated or malformed, abort the cycle rather than rank a partial universe.

### Return window

- Seven completed UTC daily close-to-close returns.
- Eight consecutive completed UTC daily closes.
- Exclude the currently forming candle.
- Use identical daily boundaries across the entire universe.
- Require positive finite closes and exact consecutive timestamps.
- If any individual instrument has an invalid history, exclude it with a reason; if the request or universe pagination is incomplete, abort the complete cycle.

### Sortino calculation

For seven daily returns:
- MAR = 0.
- Mean return = arithmetic mean of all seven returns.
- Downside deviation = square root of the mean of squared negative returns, treating non-negative returns as zero and dividing by all seven observations.
- Sortino = mean return / downside deviation.

If downside deviation is zero or non-finite, the Sortino is undefined: exclude it. Do not substitute zero or infinity.

### Ranking

- Long = highest **signed** Sortino.
- Short = lowest **signed** Sortino.
- Never rank by absolute Sortino.
- Never reverse the short candidate queue.
- Do not introduce funding, momentum, turnover, volume or other financial ranking overlays.
- Do not set arbitrary positive-Sortino thresholds.
- Require distinct long and short instruments.

### Volatility and weights

- Sample standard deviation of the same seven daily returns.
- Inverse-volatility weights normalized across the selected long and short.
- Preserve full ranked candidate queues:
  - Long: highest to lowest signed Sortino.
  - Short: lowest to highest signed Sortino.
- If the first-ranked pair cannot satisfy exchange order minimums, traverse candidates in the correct direction without changing ranking priority or imposing arbitrary top-N cuts.

Use deterministic tie-breaking (native symbol ascending) and test it.

## 8. Position sizing and account configuration

Migrate existing sizing values unless current Bitget contract constraints make them invalid:
- Target leverage: 5x, never exceed 5x.
- Margin preference: cross margin (`crossed`).
- Collateral reserve: 10%.
- Entry price protection/slippage cap: 0.5%.
- Order execution: limit FOK where supported and appropriate.

Calculate gross target notional from **available USDT collateral actually usable by UTA**, not from total account equity:
`availableCollateral × 5 × (1 - 0.10)`

Allocate that notional using the strategy's inverse-volatility weights, respecting exchange minimums and precision. Quantities must be rounded down to permitted steps; never round upward beyond the validated target exposure.

Do not transfer assets between accounts. Do not withdraw. Do not use any transfer endpoint. Do not automatically switch account mode, asset mode, margin mode globally or position mode as a convenience.

Read current UTA account settings and support the documented one-way or hedge position modes correctly. Use exact side/position-side/reduce-only semantics for the discovered mode. If the account is in an unsupported or transitional mode, skip live execution.

For each selected instrument, verify cross-margin and leverage configuration. If setting per-symbol leverage is necessary, use only the documented UTA management permission and the exact per-symbol endpoint; read back and verify the resulting configuration before placing an order. Never increase above 5x. Do not change global hold mode to force the strategy to run.

If available collateral is insufficient, do not place a smaller unvalidated pair or use borrowed/transfer funds. Follow the candidate queues and existing order-minimum logic; otherwise skip safely.

## 9. Strategy-owned position identification and rebalance safety

This is a critical acceptance condition. Never infer that a position or order belongs to this strategy merely because its symbol appears in the latest signal.

### Strategy order identity

For ordinary orders, use deterministic unique `clientOid` values containing a compact strategy prefix/version, UTC signal day, leg and short signal digest. Respect Bitget's maximum length and documented character set. Make IDs unique per action and retry-safe.

Example shape only: `srt1-YYMMDD-L-<hash>`. Do not reuse the same client order ID for a different action.

### Ownership proof

Use current UTA fills and order history to prove which current exposure came from this strategy's own tagged opening/closing orders. Current Bitget fill-history documentation limits access to the most recent 90 days and each query range to at most 30 days; implement these limits and cursor pagination exactly.

Reconstruct net strategy-owned exposure by instrument and position side, using documented open/close semantics. Reconcile the reconstructed amount against current UTA positions.

A position is strategy-owned only if:
- Its origin is proven by this strategy's own tagged execution history.
- The reconstructed net quantity and side exactly reconcile to the live position within exchange precision.
- There are no unexplained or external fills affecting that same net position.
- Its protective-order association is unambiguous.

If fill history has aged out, the repository ledger is inconsistent, pagination incomplete, or any unexplained activity exists, ownership is unknown. Fail closed. Never close an unknown/manual position.

If the UTA account contains unrelated open positions or open orders in USDT-FUTURES that cannot be proven to belong to this strategy, do not mutate them. It is acceptable to skip the entire rebalance rather than risk mixing manual and automated exposure.

Do not write private account balances, position quantities, PnL, user IDs, order IDs, client order IDs, fills, credentials or other account-specific data into the repository's public state, logs, summaries or artifacts. Persist only public signal information and non-sensitive UTC idempotency/status markers. Keep any necessary private in-run values in memory and redact them from output.

### Rebalance lifecycle

Build an idempotent, crash-recoverable state machine:
1. Acquire exclusive workflow concurrency.
2. Read current public signal snapshot and verify exact as-of date, schema and ranking integrity.
3. Read UTA account settings, available collateral, current positions, open regular orders and active strategy orders.
4. Reconstruct strategy-owned exposure from documented fill/order history.
5. Reconcile each current position and its protective trailing stop.
6. Compute the target pair and target quantities.
7. If positions already match the target signal and target exposure within documented tolerances, make no unnecessary changes.
8. If an owned position must change, cancel only its own protective strategy order after exact identity proof, close/reduce only the proven owned quantity using the correct reduce-only/position-side method, and verify the close fill and zero residual.
9. Open the required long and short using unique `clientOid` values and exchange-valid quantity/price precision.
10. Treat an order acknowledgement as an acknowledgement only, not as a fill. Confirm order status and executions using the documented order/fill endpoints.
11. If one leg partially fills or the two legs fail to reconcile, automatically attempt to reduce/flatten only the newly opened strategy-owned fill, then verify no residual exposure or open order. Never close unrelated positions.
12. Establish and verify the native trailing protection for every open strategy leg before marking the rebalance complete.
13. Persist the success/idempotency state only after both legs, quantities and protective orders are confirmed.

Never use a close-all endpoint. Never cancel all orders. Never close an account-wide or symbol-wide position without exact ownership and quantity proof.

### Unknown outcomes and recovery

- Before retrying a submission with uncertain outcome, query by its deterministic `clientOid` and reconcile actual fills.
- Do not resubmit if an order may already have been accepted.
- Use reduce-only close orders, exact position side and exact owned quantity.
- On partial fills, attempt only to neutralize the known partial exposure; verify final positions and open orders.
- If automatic rollback cannot be proved complete, halt all further entries and emit a sanitized critical status. Do not continue opening new legs.
- Keep state transitions durable and atomic. A crash must not permit duplicate exposure on the next five-minute run.
- Retry safe reads and reconciliation on future scheduled runs. Do not mark an unresolved failed cycle as successfully deployed.

## 10. Native Bitget trailing-stop protection

Use Bitget's native UTA strategy-order API for USDT-FUTURES trailing-stop protection, not a client-side polling stop.

The documented UTA strategy-order endpoint is:
`POST /api/v3/trade/place-strategy-order`

For USDT-FUTURES, documented strategy type `trailing_stop` is supported. Its documented parameters include:
- `activationPrice`
- `activationType` (market/mark/index)
- `trailType` (ratio/spread)
- `trailVariance`
- `preOrderType` (limit/market)
- `preOrderPrice` when required for a limit preset order.

Verify exact current schema, units, side/position-side rules, reduce-only behavior, quantity requirements, allowed ratio range, response shape and cancel/history operations before implementation. Current UTA documentation indicates that trailing-stop ratio variance for futures is constrained to 0.1–10. Do not pass an out-of-range value or silently guess units.

### Versioned trailing policy

Use a transparent, deterministic volatility-adaptive policy rather than inventing a fixed arbitrary percentage:
- `trailType = ratio`
- `activationType = mark`
- Start trailing immediately from a fresh mark price obtained after the entry fill has been confirmed.
- `preOrderType = market` for the protective exit.
- Baseline `trailVariance = clamp(2.0 × dailySampleVolatility × 100, 0.1, 10)`, where sample volatility is the decimal daily standard deviation already calculated from the same seven close-to-close returns.
- Version this rule separately as `trailingPolicyVersion: 1`.
- Test boundary behavior and the percentage conversion explicitly; do not confuse decimal returns with percent units.
- Do not opportunistically tune the 2.0 multiplier against the same sample used for ranking. Run a separate historical sensitivity check against 1.0x, 1.5x and 2.0x daily volatility, clearly separating in-sample and out-of-sample observations. Keep the approved baseline at 2.0x unless a robust, reproducible out-of-sample failure proves it invalid; any change must be versioned and justified in the build log.

For a long, the protective exit side is sell; for a short, it is buy. Use the exact hedge/one-way position-side and reduce-only semantics verified in current Bitget documentation. Pass the exact confirmed filled base quantity.

### Trailing-stop ownership and verification

Bitget documentation states that `clientOid` is only supported for certain strategy order types and may not be supported for `trailing_stop`. Do not assume a client ID can be used to tag a trailing stop.

Use the documented unfilled-strategy-orders and history-strategy-orders endpoints to inspect all trailing stops. Associate a stop with an owned position only when its category, symbol, side, position side, quantity, creation/update timing and full trailing parameters provide a unique exact match to the strategy's expected stop. If more than one candidate matches, or association is ambiguous, do not cancel or alter any candidate and do not claim the position is safely protected.

Do not cancel a manual or unknown trailing stop. Do not create duplicate stops when a matching active native stop already exists. Confirm the newly submitted stop appears in the active strategy-order list with correct parameters before declaring the leg protected.

If protective order creation or verification fails after an entry fill, immediately follow the tested fail-safe for that newly opened owned exposure: cancel any remaining entry orders, reduce/flatten only the exact known strategy-owned fill using verified close semantics, reconcile positions and open orders, and halt if flatness cannot be proven.

## 11. Automatic GitHub Actions operation — no manual workflow start

Create one clearly named main workflow, preferably:
`.github/workflows/bitget-sortino-main.yml`

This workflow must handle the public market-data/signal phase and the authenticated Bitget rebalance phase in one idempotent orchestration path, so no second workflow token or manual dispatch bridge is needed.

### Triggers

Use:
- `schedule` with a five-minute cadence, offset away from the top of the hour, e.g. `2-59/5 * * * *` (UTC).
- `workflow_dispatch` as a recovery/diagnostic option, subject to exactly the same idempotency and safety checks.
- A narrowly path-filtered `push` to `main` for relevant Bitget source/tests/workflow changes so a completed migration can start automatically when the code is committed and secrets are already present.

Do not trigger live trading merely because README or unrelated Combo files change.

GitHub does not trigger a workflow when a repository secret is added or edited. Therefore:
- The scheduled workflow must check whether all three Bitget secrets are present on every run.
- If any are missing, complete the public market-data/signal stage, skip every private-account and mutation operation, publish a sanitized skipped status, and do not write a live-attempt marker.
- When all three secrets are later added, the next scheduled run should detect them and proceed automatically. No manual dispatch, custom token or additional variable must be required.
- The migration commit's path-filtered push trigger can also start the workflow immediately if the secrets are already configured.
- The first scheduled run after secret setup is subject to GitHub's schedule timing; do not promise an exact start time.

GitHub scheduled workflows run on the default branch, have a minimum interval of five minutes, can be delayed or dropped during high load, and may be automatically disabled in public repositories after 60 days without repository activity. Document these platform limits accurately. Choose a five-minute offset away from minute zero. Do not create dummy commits just to keep the scheduler alive.

### Workflow operation and security

- Branch: `main`; use explicit checkout `ref: main`.
- Set SHA-256 Git object format before checkout.
- Pin all GitHub Actions to verified, immutable, full 40-character commit SHAs from their official repositories; keep human-readable release tags in comments. Recheck latest supported releases immediately before implementation.
- Use Node.js 26 LTS for the new Bitget workflow; do not change unrelated Combo workflow runtime unless necessary.
- Use minimal permissions. `contents: write` only if required for the validated public state commit. Do not create a PAT or custom token secret.
- Use a single state-writing concurrency group with `cancel-in-progress: false`.
- No overlapping executions or simultaneous rebalance attempts.
- Inject the three secrets only into the private Bitget step(s), never into public market-data steps.
- Check all three secrets are non-empty without printing, hashing, masking through shell output, or otherwise revealing their values.
- If secrets are missing, skip private calls cleanly and retry automatically on the next scheduled run.
- If credentials are present but API permissions/KYC/account eligibility fail, do not mutate anything. Emit a sanitized reason and retry on later scheduled runs.
- The workflow must not need a manually supplied `GITHUB_TOKEN`, PAT, GitHub App credential, or any other token.
- No `BITGET_ENABLE_TRADING` switch. The presence of all three valid credentials plus successful safety preflight makes the live strategy eligible to execute automatically; no manual approval environment or approval click.
- Keep live order execution in a distinct, clearly named step after all preflight and risk guards pass.
- A signal-only success must never be reported as a successful exchange rebalance.

### Schedule and state efficiency

The monitor may run every five minutes, but it must not redownload the entire market universe and all candles on every tick after the current UTC daily signal has been fully processed. Read and validate the existing current-day snapshot first; refresh the universe/candles only when a new completed UTC daily boundary is due or the prior signal is missing/invalid.

Even when the signal is already current, the scheduled run must perform the minimal safe authenticated reconciliation needed to:
- Detect whether credentials have now been added.
- Detect whether a previous rebalance needs idempotent recovery.
- Determine whether today's signal has already been successfully deployed.
- Ensure no unresolved order/fill/protection state is ignored.

Persist only public signal snapshots and non-sensitive UTC processing/rebalance status. Do not put private account/order identifiers or quantities into public repository state.

## 12. Version and implementation policy

- UTA API v3 only.
- Node.js 26 LTS for new Bitget workflow.
- Bitget adapter SemVer starts at `0.1.0`; only label `1.0.0` after the full acceptance suite passes.
- Preserve existing signal schema `signalVersion: 1` unless a deliberate breaking schema change is necessary.
- Stable strategy identifier: `daily-sortino-signed-7d-v1`.
- Trailing policy identifier: `trailingPolicyVersion: 1`.
- Keep adapter, financial methodology, trailing policy and signal schema versioning separate.
- Keep the implementation in native Node.js `.mjs` modules unless the repository already has a dependency-management standard; do not add dependencies without demonstrated need.

## 13. Testing and verification requirements

All tests must use deterministic fixtures/mocks. Do not submit a real order, place/cancel a real trailing stop, transfer funds or otherwise mutate a Bitget account to test the migration.

### Authentication tests

- HMAC prehash and Base64 HMAC-SHA256 against official examples or independently reproducible fixtures.
- GET canonical query ordering.
- POST exact body serialization.
- Correct millisecond timestamp and server-time offset.
- Expired/future timestamp fail-closed behavior.
- Missing key/secret/passphrase fail safely.
- Public requests operate without credentials.
- No RSA path, extra secret, PAT or custom token.
- Secrets never appear in thrown error messages or reports.

### Market-data tests

- UTA instrument pagination, duplicate detection and active USDT perpetual filters.
- Native symbol preservation.
- Candle endpoint interval, timestamp units, response parsing and pagination.
- Exact completed daily candle boundaries.
- Eight closes -> exactly seven returns.
- Sortino mean/downside calculation with MAR=0.
- Zero downside deviation exclusion.
- Sample volatility and inverse-volatility weights.
- Signed long/short ranking and deterministic ties.
- Full candidate ordering and correct fallback search direction.
- Invalid, duplicated, stale and incomplete candle handling.
- Any incomplete universe request aborts the cycle.

### Account and execution tests

- UTA account settings and supported account modes.
- One-way and hedge order-side/position-side/reduce-only semantics.
- Cross-margin and 5x leverage validation.
- Available collateral parsing; no transfer/withdraw paths exist.
- Instrument quantity, price, notional and min/max rules.
- FOK acknowledgement versus actual fill distinction.
- Deterministic `clientOid` uniqueness and max length.
- Duplicate submission/uncertain acknowledgement reconciliation.
- Partial fills and exact reduce-only rollback.
- Current position versus fills-history ownership reconciliation.
- 90-day/30-day fill-history window and cursor pagination.
- Unknown/manual positions and orders cause a no-trade result.
- Native trailing-stop ratio bounds, activation, side, position mode and exact parameters.
- Existing matching trailing stop is preserved; duplicates or ambiguous stops halt.
- Missing/unconfirmed trailing stop triggers tested rollback.
- No close-all or cancel-all endpoint can be called.
- No Pionex trading call exists in Bitget Sortino execution.

### Workflow and state tests

- Five-minute cron syntax, default-branch schedule, path filters and workflow name.
- All-three-secret presence gate without logging values.
- Missing secrets still permits public signal monitoring but skips private operations.
- Secret addition requires no manual workflow dispatch; next scheduled run proceeds.
- Daily UTC idempotency, repeated runs, crash recovery and concurrency.
- Signal state is committed only after complete validation.
- Rebalance state is committed only after reconciled orders and active protection.
- No private account information is persisted or published.
- Built-in GitHub token permissions are minimal.
- Obsolete Pionex Sortino workflows are no longer triggerable.
- Pionex Combo discovery behavior and GET-only guard remain intact.

Run every existing repository test plus all new Bitget tests. Run `node --check` for every changed JavaScript module. Validate all changed workflow YAML with a real parser/linter available in the environment. Run `git diff --check`.

## 14. Live-data validation boundary

If the three secrets already exist in Codex's execution environment, perform read-only authenticated Bitget smoke checks (account settings, permissions, current positions, order/strategy-order reads) and verify that the key is eligible. Do not expose returned private account data.

If the secrets are not available in the Codex environment, do not ask the user to paste them into chat or stop the code migration. Complete all mock/fixture tests and leave the workflow ready to use repository secrets. The first scheduled production run will perform the authenticated smoke checks.

Never dispatch the live workflow, call a live order endpoint, place/cancel an order or submit a strategy order during implementation or verification. The first actual production rebalance must occur only through the committed scheduled workflow after runtime preflight succeeds.

Do not claim an authenticated exchange test, live order, fill, trailing stop or real account migration succeeded unless it was actually observed from Bitget. Distinguish:
- Mocked unit/integration verification.
- Public live market-data verification.
- Authenticated read-only account verification.
- Actual live trading, which is not to be invoked as a build test.

## 15. Final adversarial review before commit

Perform a separate read-only review of the complete diff as if trying to find a way to cause an unintended trade or strand exposure.

Verify:
- No legacy Pionex Sortino workflow can run automatically or manually.
- No live Bitget mutation is reachable before every guard passes.
- No unknown/manual positions, open orders or protective stops can be closed or cancelled.
- All order submissions are idempotent and recoverable.
- Both strategy legs and their native stops are confirmed before success.
- A failed run cannot silently leave one unprotected leg and continue.
- All secrets stay within their designated environment.
- There is no second token, RSA secret, custom GitHub token, extra variable or personal access token.
- Workflow truly runs on the five-minute schedule from `main`.
- Secret creation alone is not represented as a trigger; the next scheduled run is the trigger.
- The workflow is able to automatically start after secrets exist without manual dispatch.
- The Pionex Combo workflow and client remain unchanged.
- README, AGENTS and API discovery documentation match actual implementation.

Fix all defects found by the review and rerun the affected tests.

## 16. Commit, main-branch verification and completion report

Commit the finished changes directly to `main` if authorized repository permissions allow. Do not force-push, bypass branch protections or weaken repository security rules. If the repository blocks direct main pushes, report the exact constraint rather than pretending the migration was committed.

After commit:
1. Fetch the committed files from `main` again.
2. Verify workflow triggers, cron expression, branch, runtime, action SHAs, secret names and permission scope.
3. Verify retired Pionex Sortino workflow files are absent/disabled.
4. Verify Combo discovery files and GET-only behavior are unchanged.
5. Verify the commit SHA and clean working tree.
6. Record exact test commands and actual pass/fail results in the build log.

Final report must include:
- Commit SHA and links to the changed files.
- The exact active Bitget workflow filename.
- Actual schedule and triggers.
- Confirmation that it runs on `main` and requires no manual dispatch after secrets are configured.
- The only three user-supplied secrets: `BITGET_API_KEY`, `BITGET_API_SECRET`, `BITGET_API_PASSPHRASE`.
- Required Bitget API-key permission categories and confirmation that no transfer/withdrawal permissions are needed.
- Bitget UTA v3 endpoints implemented.
- Strategy calculations and preserved sizing rules.
- Position ownership and native trailing-stop safeguards.
- Test commands and observed results.
- Whether public live data and authenticated read-only smoke tests were actually completed.
- Explicit statement that no real order was submitted during build verification.
- Remaining blockers or platform limitations.

Do not report "successful exchange migration" unless all required code, workflow, tests, main-branch commit and post-commit checks are genuinely complete.
