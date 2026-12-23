# Master Prompt: Build the Bitget UTA Main Daily Sortino Workflow

## Role and mandate

Act as an autonomous senior quantitative developer, exchange-integration engineer, and reliability auditor.

Implement a reliable, Bitget-native main GitHub Actions workflow for the existing daily Sortino ranking strategy in:

`incrementallyimprove-creator/CONVEX-RATIO-REBALANCE`

This is an execution task, not a request for recommendations alone. Inspect the repository, research the current official Bitget API documentation, write a comprehensive implementation plan, challenge that plan, wait for the required review interval, implement the authorized scope, test it, commit the completed changes to `main`, and verify the committed files.

The strategy is responsible for the financial ranking and candidate-selection decisions. Exchange integration code must deliver complete and accurate data and safe infrastructure without substituting a different financial strategy.

## 1. Scope boundaries

Create a separate Bitget-native Sortino data/monitoring path and a clearly named main Bitget Sortino workflow.

Keep the existing Pionex implementation and Futures Combo discovery process intact unless a minimal, demonstrably necessary shared-code refactor is required. Any shared refactor must preserve Pionex behavior and pass its existing regression suite.

The initial Bitget workflow is a read-only market-data and signal workflow. It must not place, cancel, amend, transfer, withdraw, close or otherwise mutate anything on a Bitget account. The presence of credentials must never activate live trading.

Do not implement Bitget live order execution in this task. A later live-execution project would require separate authorization, account-state verification, ownership rules, order lifecycle safeguards, fill reconciliation and failure recovery.

## 2. Required repository reconnaissance

Before planning implementation, inspect the repository tree and the relevant source files, tests, configuration, state and workflows.

At minimum inspect:

- `README.md`
- `sortino-strategy.mjs`
- `sortino-strategy.test.mjs`
- `sortino-monitor.mjs`
- `sortino-monitor.test.mjs`
- `pionex-api.mjs`
- Existing Pionex account/deployment modules and tests
- `.github/workflows/daily-sortino-monitor.yml`
- `.github/workflows/sortino-live-deploy.yml`
- Relevant state files and existing signal snapshots
- Any existing Bitget-specific files, workflows, credentials contract or notes

Inspect actual workflow triggers rather than assuming that a README description accurately reflects the current workflow. Record any documentation/workflow discrepancy rather than silently propagating it.

### Important shared-code issue

The existing `buildDailySortinoPortfolio` implementation contains a Pionex-specific symbol suffix check for `_USDT_PERP`. Bitget uses its own native instrument identifiers (for example, symbols in the `BTCUSDT` form in current UTA examples).

Do not fabricate Pionex-style Bitget symbols. Prefer separating exchange-specific instrument eligibility from exchange-independent mathematical ranking so the pure Sortino engine can consume validated native exchange symbols. Preserve the existing Pionex eligibility behavior in its adapter and tests. Do not weaken duplicate detection, candle validation or data-integrity checks.

## 3. Official Bitget documentation research

Use the current official Bitget documentation, preferring the UTA documentation for a new integration:

- UTA introduction: https://www.bitget.com/docs/uta/Introduction
- UTA REST API: https://www.bitget.com/docs/uta/rest-api
- UTA Quick Start: https://www.bitget.com/docs/uta/quick-start
- UTA/Classic upgrade guide: https://www.bitget.com/docs/classic/uta-api-upgrade-guide
- UTA demo API documentation: https://www.bitget.com/docs/uta/demo-trading/rest-api

Bitget recommends UTA; its documentation describes Classic as in maintenance mode receiving essential updates. Prefer UTA and its current v3 interface where the necessary public market-data operations are supported.

Do not mix UTA v3 and Classic v2 endpoint conventions. Do not invent endpoints, response fields, parameter names, instrument identifiers or API capabilities.

Verify the current official documentation for:

- USDT perpetual instrument discovery and product category.
- Instrument status and eligibility metadata.
- Daily candle endpoint, interval, response shape and timestamp units.
- Candle pagination and historical coverage.
- Server-time endpoint and timestamp handling.
- Rate limits and retryable errors.
- Public versus private endpoint classification.
- API key type and signing scheme.
- Required permissions for each private endpoint considered.
- Any relevant product or jurisdiction restrictions.

The read-only market-data workflow should use public endpoints wherever possible and must not require private credentials just to calculate Sortino rankings.

## 3A. Version policy and GitHub Actions configuration

### Exchange API and runtime versions

- Use Bitget Unified Trading Account (UTA) REST API v3 for the new integration. Do not mix Classic v2 endpoints into the adapter.
- Keep the API base URL, UTA API generation, and USDT futures product category as reviewed constants in the Bitget adapter (for example, `https://api.bitget.com`, UTA v3, and `USDT-FUTURES`). Do not make endpoint routing or the product universe freely changeable by GitHub Variables.
- Use Node.js 26 LTS for the new Bitget workflow. As of December 23, 2026, Node 26 is Active LTS. Use the supported 26.x release line and adopt security/patch updates after the full test suite passes. Do not change the existing Pionex workflows' Node version as part of this task.
- The repository currently has no root `package.json`; do not introduce a package manager or dependencies merely to add version metadata. Prefer the existing native Node.js `.mjs` approach.
- Use semantic versioning for the Bitget adapter as a release identity: begin at `0.1.0` while the integration is under validation; advance patch for compatible fixes, minor for backwards-compatible capabilities, and major for breaking adapter contract changes. Tag a stable `1.0.0` only after the integration has passed the acceptance and operational verification criteria.
- Keep the financial strategy version separate from the adapter version and snapshot schema. Preserve the existing `signalVersion: 1` meaning; increment it only for a breaking snapshot-schema change. Record a stable strategy identifier such as `daily-sortino-signed-7d-v1`; do not change it unless the financial methodology changes under separate review.

### GitHub Actions dependency versions

As of December 23, 2026, the verified stable release references to consider are `actions/checkout v7.0.1` and `actions/setup-node v7.2.0`. Recheck the official action repositories immediately before implementation because releases can change.

Pin each action to its verified full 40-character commit SHA, not a mutable major tag. Retain the human-readable release tag as a YAML comment. Verify that every SHA belongs to the official action repository. Keep checkout's SHA-256 Git object-format compatibility and explicit `ref: main`.

### GitHub Actions secrets and variables — only Bitget API credentials

The initial market-data-only stage uses public Bitget endpoints and requires no API credentials. When the authorized private Bitget API integration is ready, the only user-created GitHub Actions secrets for Bitget must be these three:

- `BITGET_API_KEY`
- `BITGET_API_SECRET`
- `BITGET_API_PASSPHRASE`

Do not require, create or document any other user-supplied token secret, GitHub personal access token, `GH_PAT`, `GITHUB_PAT`, custom `GITHUB_TOKEN`, or RSA private-key secret.

GitHub Actions provides its own short-lived `GITHUB_TOKEN` automatically for workflow operations. It is platform-generated, not a user-created repository secret, and the user must not be asked to add or maintain it. Declare only the minimal workflow permissions needed for state persistence. Do not create a repository-level variable for it.

No repository-level Bitget Variables are required. Keep API base URL, UTA API generation/version, product category, settlement coin, retry policy and financial methodology as reviewed code constants. Do not introduce a `BITGET_ENABLE_TRADING` variable or any runtime switch that can activate account mutation.

Keep existing `PIONEX_API_KEY` and `PIONEX_API_SECRET` exclusively in the existing Pionex deployment workflow. Never pass Pionex credentials to the Bitget job.

## 4. Bitget authentication — HMAC-SHA256 only

**Decision: use Bitget's system-generated HMAC API key for this repository. Do not implement RSA authentication or support multiple signing modes.**

Bitget supports RSA signing as well, but this project will deliberately use HMAC-SHA256 because it is directly documented in the UTA Quick Start, uses Node.js built-in cryptography, and has a simpler implementation, test, rotation and maintenance path. RSA would introduce a separate private-key generation, storage and parsing path without removing the need for the API key and passphrase. Reconsider RSA only if Bitget changes its support for HMAC or a separately reviewed security requirement justifies the additional operational complexity.

Use exactly these three repository GitHub Actions secrets and matching environment-variable names:

- `BITGET_API_KEY` — Bitget API key.
- `BITGET_API_SECRET` — system-generated Bitget secret key used for HMAC-SHA256 signing.
- `BITGET_API_PASSPHRASE` — user-selected passphrase associated with the API key.

Matching Node.js accesses:

- `process.env.BITGET_API_KEY`
- `process.env.BITGET_API_SECRET`
- `process.env.BITGET_API_PASSPHRASE`

These names are the repository's internal conventions; Bitget does not prescribe GitHub secret names.

Do not create a fourth credential. Do not implement `BITGET_RSA_PRIVATE_KEY`, RSA key generation, RSA key parsing or automatic HMAC/RSA fallback. Do not ask the user to paste credentials into chat or commit them to the repository.

For authenticated REST requests, Bitget UTA requires:

- `ACCESS-KEY`
- `ACCESS-SIGN`
- `ACCESS-TIMESTAMP`
- `ACCESS-PASSPHRASE`

Generate `ACCESS-SIGN` as Base64-encoded HMAC-SHA256 of the UTF-8 request prehash:

`timestamp + uppercase_method + requestPath + ("?" + queryString if non-empty) + body`

Use the millisecond timestamp sent in `ACCESS-TIMESTAMP`. The request path, query string and exact serialized request body used in signing must match the request actually transmitted. Follow Bitget's documented query-string ordering/canonicalization rules.

Bitget documents a 30-second validity window for request timestamps. Synchronize local time against Bitget server time, maintain a measured offset if needed, and fail closed if time cannot be trusted.

Use `Content-Type: application/json` for JSON POST requests and the documented locale header where required or useful.

Public endpoints do not require authentication. Do not inject API credentials into public calls. Do not access private endpoints in the read-only market-data workflow.

Never print credentials, signatures, auth headers, passphrases or account data in logs, job summaries, artifacts or error messages.

## 5. Permissions, identity verification and account eligibility

Map each private endpoint to the precise current UTA permission it requires. Bitget documents distinct UTA trade read-only/read-write and UTA management read-only/read-write permission groups. Do not assume one generic "read" permission enables all account, trade and management endpoints.

The initial read-only Sortino workflow should not need any private API key.

If a future, separately authorized feature needs private access:

- Use only the read permissions required for the exact account endpoints.
- Use trade read/write only if order placement or cancellation is separately authorized.
- Use management write only if an actual account-setting change is separately authorized and required.
- Do not grant transfer or withdrawal permission.

Bitget's UTA demo-trading documentation states that KYC is needed. Do not assume Bitget avoids identity verification or account eligibility rules. Before any future authenticated trading project, verify the account's current identity-verification status, jurisdictional eligibility and derivatives-product availability in the actual account. Never attempt to bypass verification or product restrictions.

Bitget strongly recommends IP-binding API keys. Use stable trusted runner egress IPs where practical. Do not assume standard GitHub-hosted runner egress IPs are fixed or suitable for a narrow allowlist.

Bitget states that the passphrase cannot be retrieved if lost; the API key must be recreated. Keep all selected credentials in GitHub Actions secrets or equivalent secure environment variables only.

## 6. Financial ranking rules — preserve exactly

Use the existing repository's strategy definitions. Do not silently optimize, replace or reinterpret the financial methodology.

### Observation window

- Seven completed UTC daily close-to-close returns.
- Eight consecutive completed UTC daily closes are required.
- Exclude the currently forming daily candle.
- The last close in the calculation must be the close immediately preceding the current UTC daily boundary.
- The calculation must use the exact same UTC candle boundaries across all instruments.

### Sortino calculation

For each eligible Bitget perpetual:

1. Calculate the seven daily close-to-close returns.
2. Minimum acceptable return (MAR) = zero.
3. Mean return = arithmetic mean of the seven daily returns.
4. Downside deviation = root mean square of the negative daily returns, treating non-negative returns as zero. Divide by the total number of seven observations, not only the number of negative observations.
5. Sortino = mean daily return / downside deviation.

If downside deviation is zero or non-finite, the Sortino is undefined and that instrument must be excluded with a clear reason. Do not replace undefined metrics with zero or infinity.

### Ranking

- Long = instrument with the highest signed Sortino.
- Short = instrument with the lowest signed Sortino.
- This is signed ranking, not absolute-Sortino ranking.
- Do not turn the highest positive Sortino into a short because of its absolute magnitude.
- Do not impose an arbitrary minimum positive Sortino threshold.
- Do not add a funding, momentum, turnover, volume or asset-category ranking overlay.
- Do not restrict the universe to a predetermined top-N set.

### Volatility and weights

- Calculate sample standard deviation from the same seven daily returns.
- Calculate inverse-volatility weights for the selected long and short.
- Normalize the two weights to sum to one.
- This is a relative signal weight only; it is not an account-equity allocation, leverage instruction or order quantity.

The ranking must contain distinct long and short instruments. If fewer than two valid instruments remain, fail the cycle rather than invent a position.

## 7. Bitget universe and historical data

Discover all eligible actively trading USDT-margined perpetual swaps supported by the chosen UTA API product.

Do not arbitrarily restrict by asset category, market capitalization, volume or an arbitrary instrument count.

For every instrument, verify:

- UTA product category corresponding to USDT futures.
- Correct perpetual contract type.
- Native Bitget symbol/instrument identifier.
- Quote/settlement currency.
- Active/trading status.
- Exchange contract metadata needed for eligibility.
- Daily candle interval and timestamp units.
- Eight exact, consecutive completed UTC daily closes.
- Positive finite closing prices.
- Duplicate timestamps and conflicting duplicate records.
- Pagination completeness and endpoint-specific request limits.

Do not assume Pionex identifiers such as `BTC_USDT_PERP` are Bitget identifiers. Preserve Bitget's native identifiers in reports and state.

Do not assume the candle response has the same object shape as the Pionex response. Parse the actual documented Bitget UTA response and normalize it into the generic strategy input format without altering the values or timestamp semantics.

A failed request, malformed response or incomplete universe must not silently produce a biased or partial ranking. Invalid individual candle histories may be excluded with explicit reasons only when the overall universe discovery and request cycle itself completed successfully. If the instrument-universe request or pagination is incomplete, abort the entire cycle.

## 8. Signal output and durable state

Reuse existing output field conventions where useful, retaining their meanings:

- `asOfUtc`
- `symbolRequestsCompleted`
- `eligibleUniverseCount`
- `rankedCount`
- `long`
- `short`
- `longCandidates`
- `shortCandidates`
- `ranking`
- `excluded`

Keep the following state paths compatible where practical:

- `state/last-sortino-utc-day.txt`
- `state/last-sortino-signal.json`

Do not allow exchange-specific field requirements to silently change the meaning of common fields. Add explicit metadata such as `exchange: "BITGET"`, API product/version, instrument category and data-source timestamps where useful.

The complete ranked candidate list should remain available for inspection. If candidate queues are persisted:

- `longCandidates` must be ordered from highest to lowest signed Sortino.
- `shortCandidates` must be ordered from lowest to highest signed Sortino.

Do not reverse a candidate queue in a way that changes the financial selection priority.

Sanitize output. Do not emit private account data or credentials.

## 9. Reliability and idempotency

The main workflow must:

- Identify the latest completed UTC daily close.
- Process each UTC daily date no more than once.
- Persist the processed UTC date only after the cycle has successfully produced and validated a complete signal snapshot.
- Recover safely from interrupted runs.
- Prevent concurrent workflow runs from corrupting state.
- Use bounded retries and exponential backoff for documented transient/network/rate-limit failures.
- Respect endpoint-specific rate limits.
- Fail closed on authentication errors, incomplete universe discovery, bad timestamps, malformed responses and data corruption.
- Avoid duplicate decisions.
- Never confuse a successful read-only ranking with successful trade execution.

Use a durable state-write pattern so a failed run cannot mark an unprocessed day as complete.

## 10. Main workflow requirements

Create a clearly named Bitget main daily Sortino workflow under `.github/workflows/`, following repository conventions.

The workflow must:

- Use manual dispatch and only appropriate existing event-driven triggers.
- Run the relevant tests before calculating rankings.
- Invoke the Bitget-specific market-data adapter and generic Sortino engine.
- Persist the processed UTC daily marker and signal snapshot only after validation.
- Publish a sanitized GitHub Actions summary.
- Use explicit minimal permissions.
- Use a concurrency group that prevents overlapping state writes.
- Set `cancel-in-progress: false` for stateful processing unless there is a tested alternative.
- Configure SHA-256 Git object format before checkout.
- Keep `ref: main` explicit in checkout configuration.
- Pin GitHub Actions to immutable commit SHAs consistent with repository conventions.
- Never echo secret values or print environment dumps.

**Scheduling restriction:** Do not add or enable a recurring cron schedule. Preserve the repository's existing disabled-schedule decision. Do not change existing Pionex schedules, workflow triggers or automation without a direct necessity and explicit authorization.

Do not modify the existing Futures Combo discovery workflow.

## 11. Testing requirements

Add deterministic Bitget-specific tests, without requiring live secrets.

At minimum test:

### Authentication
- HMAC prehash construction and Base64 HMAC-SHA256 output against official documented examples or independently reproducible fixtures.
- Exact API key, secret key and passphrase environment-variable mapping.
- Missing credentials fail closed for private requests.
- Correct request-path and GET query canonicalization.
- Exact body serialization used for signing and transmission.
- Millisecond timestamp format and 30-second time-window handling.
- Server-time offset handling.
- Public requests operate without credentials.
- No RSA code, RSA private-key variable, extra token secret or alternate signing fallback.

### Market data
- Instrument-universe filtering.
- Native Bitget symbol preservation.
- Product category and settlement currency filtering.
- Daily candle pagination.
- Candle normalization and timestamp units.
- Completed daily candle selection.
- Eight closes generate exactly seven returns.
- Exact Sortino math.
- Highest signed Sortino long.
- Lowest signed Sortino short.
- Inverse-volatility weights sum to one.
- Missing, duplicated, stale, malformed and non-finite candles.
- Universe pagination or request failure aborts the cycle.
- Individual invalid histories are recorded with explicit exclusion reasons.

### Workflow and state
- UTC daily-close idempotency.
- Recovery after interrupted processing.
- No completion marker written after a failed calculation.
- Concurrency and state persistence behavior.
- Sanitized summary output.
- No private account calls from the read-only market-data workflow.
- No order, transfer, withdrawal or other mutation call is reachable from the main Bitget signal workflow.

Run all relevant repository tests and syntax checks, including the existing Pionex and Futures Combo tests. Do not report only the new Bitget tests.

## 12. Antifragile implementation discipline

Prefer the smallest maintainable architecture that meets the requirements.

Avoid duplicate strategy calculations and avoid exchange-specific logic inside the pure financial ranking engine where an adapter boundary is cleaner.

For every significant safeguard:

- State the failure mode it prevents.
- Verify that it works.
- Add a deterministic test when practical.
- Remove redundant complexity that does not reduce a real risk.

Do not leave an implementation blocker unresolved when a safe automated solution exists. Do not require human intervention for ordinary automated implementation steps. Never bypass account verification, permissions or security controls.

## 13. Implementation plan and mandatory wait

Before making the first repository modification:

1. Complete repository reconnaissance.
2. Complete official Bitget documentation research.
3. Determine the correct Bitget UTA endpoints and schemas.
4. Establish the key-authentication mode and exact variable contract.
5. Write a step-by-step implementation plan listing files to add/change, tests, security boundaries and rollback strategy.
6. Independently challenge the plan for incorrect endpoints, wrong credential names, HMAC/RSA confusion, timestamp errors, pagination gaps, incomplete candles, symbol-format assumptions, state corruption and accidental live trading.
7. Revise the plan to address those risks.
8. **Then wait for at least four full minutes before making the first code or workflow modification.**

Use a real available delay mechanism. Do not simulate the delay, claim it elapsed when it did not, or substitute an immediate implementation.

During the wait, continue independent design review where possible. After the wait, begin implementation only when the plan remains coherent and the official documentation supports the required calls.

## 14. Final independent verification

After implementation:

1. Review the complete diff.
2. Run all relevant Bitget tests and the entire existing regression suite.
3. Run syntax checks on changed JavaScript files.
4. Verify the exact selected credential variables in all affected modules and workflows.
5. Verify the HMAC and RSA secret contracts are not mixed.
6. Verify public market-data calls require no credentials.
7. Verify no private account data or secrets are logged.
8. Verify the financial ranking rules independently against deterministic fixtures.
9. Verify no recurring cron schedule was added or enabled.
10. Verify no Bitget order, transfer or withdrawal mutations are reachable from the main signal workflow.
11. Verify existing Pionex and Futures Combo behavior and workflows remain intact.
12. Re-fetch the changed files from GitHub and confirm the committed contents.

Commit successful changes directly to `main`, consistent with the repository's established workflow.

If an essential requirement cannot be implemented or verified, do not claim success. Document the exact blocker and leave the system in a safe state.

## 15. Final report

Report:

- Implemented files and their purpose.
- Main Bitget workflow filename and actual triggers.
- Bitget API product/version and endpoints used.
- Selected authentication mode.
- Exact GitHub Actions secret names and matching environment-variable names for that mode.
- Confirmation that the alternate authentication mode was not mixed into the selected configuration.
- Ranking methodology.
- Universe size, eligible count and exclusions from any test/live public-data run, clearly identifying the data date and source.
- Tests executed and exact results.
- Commit SHA and repository links.
- Remaining blockers.
- Confirmation that the Bitget signal workflow is read-only and no cron schedule was enabled.
