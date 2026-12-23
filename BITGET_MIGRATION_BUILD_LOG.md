# Bitget UTA Sortino Migration Build Log

## 2026-12-23 — preflight and prompt revision

- Starting repository: `main` at `b4c2e89fee4233b23ceb0e410aec28aeb06c94a6c01adfb10823c0003e18a990`.
- Cloned the public repository into the task's `work/repo` directory for inspection. No exchange workflow was dispatched and no exchange mutation was made.
- Read the complete current repository tree, `AGENTS.md`, `README.md`, `API_DISCOVERY.md`, Sortino modules/tests/state, and all workflows. Confirmed the live Pionex Sortino workflow can be started by push, `workflow_run`, and manual dispatch, and that its script includes internal USDT transfer, leverage/margin changes and order placement. The daily monitor has no schedule.
- Recorded baseline hashes for the six Combo/GET-only files in `BITGET_MIGRATION_PLAN.md`.
- Baseline test command (all passed):

  ```powershell
  node combo-discovery.test.mjs
  node pionex-frontend-trace.test.mjs
  node sortino-strategy.test.mjs
  node sortino-monitor.test.mjs
  node sortino-account-preflight.test.mjs
  node pionex-trading-api.test.mjs
  node sortino-account-configure.test.mjs
  node sortino-live-deploy.test.mjs
  ```

- Official documentation review (2026-12-23) confirmed current UTA v3 use, endpoint permissions, market field names, 90-day fills/30-day query limits, the read-only `max-open-available` endpoint, and the five-minute Actions schedule minimum. Primary references are listed in the plan and in the revised master prompt.
- Read-only agent reviews completed: one current Bitget API contract/permission audit; one repository and trading-lifecycle audit; one master-prompt red-team review. No agent modified files.
- Iterated `BITGET_SORTINO_MASTER_PROMPT.md` before application changes to correct stale or incomplete requirements: UTA management-read permission, exact transmitted-query signing, no undocumented instrument pagination, documented futures collateral source, current trailing-stop `clientOid` support and six-hour idempotency, 90-day ownership-expiry behavior, trusted schedule event gating, and an explicit blocked/incomplete result for unsupported safety guarantees.
- Wrote `BITGET_MIGRATION_PLAN.md` before application-code changes. It contains current-state findings, target flow, official endpoint/permission matrix, risk invariants, file map, test matrix, rollback plan, no-trade conditions and initial requirements traceability.

## 2026-12-23 — public implementation and safety gate

- Changed `sortino-strategy.mjs` and its tests to accept native Bitget USDT symbols. Added a public-only HMAC REST client with an explicit read allowlist, exact serialized-byte signing, exact three-secret loading, server-time synchronization, request timeouts, and sanitized failures. The allowlist includes the documented read-only `max-open-available` POST and excludes all exchange mutation routes.
- Added full one-response instrument validation; 1H candle parsing; UTC daily-close reconstruction from each completed day’s 23:00 UTC candle; pure public signal monitoring and atomic public-state writes; read-only account/settings/position/open-order/strategy-order checks; and an event decision gate that always keeps `mutationAllowed=false` until the trailing-stop contract is resolved.
- Added unit tests for authentication, secret mapping, HMAC/query/body exactness, server-time expiry, endpoint blocking, market instruments, 192-hour UTC history, signal caching, account response shapes and pagination, event gating, and workflow configuration. Retired all Pionex Sortino workflows, private trading modules/tests, and legacy state markers. The preserved Pionex Combo workflow, GET-only API, discovery and frontend-trace files were not edited.
- Current official strategy catalog: `https://www.bitget.com/docs/catalog/trading/strategy-trading` confirms `trailing_stop` support and the current `clientOid` pattern but its rendered schema omits trailing-stop-specific parameters. Current changelog: `https://www.bitget.com/docs/uta/changelog/2026-08` lists `trailingStopParams`. Older detail page: `https://www.bitget.com/legacy-docs/uta/strategy/Place-Strategy-Order` supplies field descriptions but conflicts with current catalog `clientOid` support and does not explicitly establish reduce-only behavior for trailing stops. The live mutation route therefore remains absent and R22–R26 remain blocked.
- A public-only endpoint smoke check found 922 eligible online USDT perpetual instruments. One BTCUSDT request returned 192 contiguous 1H rows from `2026-12-15T00:00:00Z` through `2026-12-22T23:00:00Z`, producing eight UTC daily closes. The same check observed `1D` timestamps at `16:00Z`; because the current market catalog does not document the 1D timezone, the strategy now reconstructs UTC closes from 1H data. No credentials were used, and no private account data or mutation endpoint was accessed.
- Full public-only monitor smoke completed for as-of `2026-12-23T00:00:00.000Z`: 922 eligible instruments, 911 ranked instruments after excluding undefined/incomplete histories, valid long/short candidates, and `liveTradingEnabled=false`. The report was written only under `work/` and was not committed. No credentials or private account data were used.
- Rechecked GitHub Action tags immediately before workflow changes with `git ls-remote`: `actions/checkout@v7.0.1` resolves to `3d3c42e5aac5ba805825da76410c181273ba90b1`; `actions/setup-node@v7.2.0` resolves to `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce`.
- `git hash-object` confirmed all six preserved Combo/GET-only Git blobs still match the recorded baseline: `combo-discovery.mjs` `f1aafebfc1b244b9b2dcb54604816d67c0043d17a3385ef3e7f6ff0d19dcda8f`; `combo-discovery.test.mjs` `b3483e0125a5a039c62796c01fbd76c7f287bb4565a4dd6acee623a5ce5566a6`; `pionex-frontend-trace.mjs` `9daafcd8fe44fa4ac2d6c8ebf9040f7efe43daf884b6854bcbb95020b7c9e52c`; `pionex-frontend-trace.test.mjs` `969c4b5920811e9b9987c9d6e787ed650eb3477f55dd8888cbc7eb7d5c112a6f`; `pionex-api.mjs` `b15fe7ffc5fbe19ca8c8a36a47c7d1cb37e25993ba2b8af8a97ba9c8824c7e4e`; Combo workflow `38112fca41ebb4c1b518d4e1544fb4cde5cb52cd77edc21ebf00c31d039c667a`.
- Node 26.15.1 was provisioned under the task’s `work/npm-cache`; no repository dependency was added.

## 2026-12-23 — final verification

- The final workflow review found that the private-preflight environment was attached to push and manual diagnostic runs even though the application skipped private calls for those events. Added `if: github.event_name == 'schedule'` to the secret-bearing step, added a workflow-contract assertion for that condition, and revised the master prompt, plan, and README to require schedule-only secret exposure. The Node application still enforces the event gate independently.
- Ran every `*.test.mjs` file with Node 26.15.1 using `npx --yes --cache ..\npm-cache node@26 <test-file>`; all 10 tests passed: Bitget auth, market data, monitor, account preflight, private event gate, workflow contract, strategy, and both preserved Combo regressions.
- Ran `node --check` with Node 26.15.1 against every `*.mjs` file; all syntax checks passed.
- Parsed `.github/workflows/bitget-sortino-main.yml` and `.github/workflows/tests.yml` using PyYAML 6.0.3; both parsed successfully.
- Ran `git diff --check`; it passed. Git emitted only expected LF-to-CRLF working-tree notices for three text files.
- Recomputed all six preserved Combo/GET-only Git blob hashes and confirmed they match the baseline values recorded above.
- The unauthenticated full-universe public smoke recorded earlier passed with 922 eligible instruments, 911 ranked instruments and `liveTradingEnabled=false`. The report stayed outside the repository. No private API call or exchange mutation was made.
- The first Bitget Actions run passed tests, syntax checks, and public signal generation but failed when publishing its snapshot because `main` advanced while the full scan ran. Its job log showed Git's `fetch first` rejection. Added a bounded fetch/rebase/push retry and a workflow contract assertion; focused Node 26 and YAML checks passed.
- The follow-up Bitget Actions run `51246487433` completed successfully: tests, syntax, the full public signal, and the public snapshot push all passed. Its private-preflight step was skipped for the push event. The snapshot was committed as `29171db40cc165bcad9138f3fb6e9dc63560d09011d6a9dd0d988c800344f762` and fetched from `origin/main`. Repository tests run `51246487508` also passed.
- The implementation remains blocked for live trading by `BITGET_TRAILING_STOP_CONTRACT_UNVERIFIED`; no order mutation route exists in the Bitget client. The GitHub owner connection advanced `main` to `f973b9c776f45c830aed9c3c13e4e7a69ce1b7d14844bc81ca7db0c2d6494949`; `git fetch origin main` returned the same commit, and its tree SHA `c3c2819605f4cbee117c2b94f7aebbd3747cd1412739a3fdd389b932aad0dc96` exactly matched the reviewed local tree.

## Implementation iterations

The recorded checks above describe completed runs; the trailing-stop API contract and post-push verification remain open items.\n
