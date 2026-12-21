# Agent instructions

This repository is a production-sensitive Pionex project. Its first deliverable is deliberately read-only API discovery. The goal is to identify the native Pionex Futures Combo / Pair Futures interface before implementing any account automation.

## Read first

1. Read `README.md` and `API_DISCOVERY.md`.
2. Inspect all current source, tests and Actions workflows on `main` before changing behavior.
3. Check current official Pionex OpenAPI and AI Kit documentation rather than assuming old endpoint names are current.

## Mandatory constraints

- Use only the exact existing repository secrets `PIONEX_API_KEY` and `PIONEX_API_SECRET`.
- The discovery client must remain GET-only. Do not add any trading mutation to the discovery workflow.
- Do not use Futures Grid, Cross Margin Futures Grid, Spot Grid, generic Futures orders or another bot type as a substitute for Futures Combo.
- Do not invent undocumented endpoint paths, payload properties, bot-type strings or rebalance semantics.
- Do not emit API keys, signatures, cookies, tokens, user IDs, key IDs, order IDs, custom notes, private bot names, balances, investment amounts or PnL into logs, summaries or artifacts.
- Do not upload unredacted HAR/network captures. They can contain credentials and session cookies.
- The live trading schedule requested by the user is not authorized for deployment until native Pair Futures list/detail/create/close semantics have been established, independently validated, and protected by tests.
- Do not dispatch a workflow that mutates Pionex to test a change.

## Change discipline

- Keep API parsing and report shaping pure and unit-testable.
- Fail closed on unknown response shapes, incomplete pagination, duplicate pagination tokens, missing required market metadata or invalid ticker prices.
- Preserve unfiltered Bot Orders discovery so a new/undocumented type is not filtered out by a stale server-side type allowlist.
- Use Pionex rolling 24-hour ticker (`close / open - 1`) for the requested ranking. Do not replace it with UTC daily candles.
- Every exchange request in the discovery client must be GET. Keep the explicit method guard and tests that prove mutation methods are rejected.
- Run all local syntax checks and `node combo-discovery.test.mjs` before committing.
- Inspect the final diff and verify the workflow has only `workflow_dispatch`, read-only permissions, the exact two secret references and no bot mutation endpoints.
- Report the exact commit and tests run. Do not claim a dummy-bot schema is verified until the user has created the bot and the resulting exchange response has been inspected.


## GitHub Actions Git object-format requirement

This repository's Git remote uses SHA-256 object IDs. Every workflow that checks out repository source must configure the runner before `actions/checkout`:

```sh
git config --global init.defaultObjectFormat sha256
```

Keep the explicit `ref: main` checkout setting in the repository workflows. Removing the SHA-256 initialization caused the runner to fail with `mismatched algorithms: client sha1; server sha256`. Treat this as a repository compatibility requirement, not optional workflow decoration.
