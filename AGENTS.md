# Agent instructions

## Read and preserve repository boundaries

1. Read `README.md`, `API_DISCOVERY.md`, and `BITGET_SORTINO_MASTER_PROMPT.md` before changing behavior.
2. Keep the Pionex Futures Combo workstream read-only and unchanged. `pionex-api.mjs` must reject every non-GET method. Preserve `combo-discovery.mjs`, `pionex-frontend-trace.mjs`, their tests, and `.github/workflows/combo-discovery.yml`.
3. Bitget Sortino uses UTA v3 and native symbols such as `BTCUSDT`; do not copy Classic v2 or legacy Pionex trading behavior.

## Current live-operation boundary

- The Bitget workflow may calculate public signals and perform scoped, sanitized read-only account checks.
- There is no Bitget order-mutation route while the official current catalog leaves trailing-stop parameters and close/reduce behavior incomplete or conflicting with legacy pages.
- Do not add a placement, cancellation, leverage-change, account-mode, transfer, borrowing, withdrawal, or close-position call unless current official docs resolve the documented blocker and the user-authorized prompt’s safety requirements are met.
- Never treat strategy-order acknowledgement as proof of a fill or a pending stop as proof of active protection.
- Never infer position ownership from a symbol. Unknown or manual exposure must remain untouched.
- Only a trusted scheduled GitHub Actions event could ever authorize live mutation. Push and manual dispatch stay read-only; do not accept a CLI/input/variable override.

## Strategy rules

- Evaluate all online Bitget `USDT-FUTURES` perpetual instruments with quote coin USDT. Do not introduce popularity, turnover, category, or arbitrary top-N filters.
- Use eight completed UTC daily closes for seven close-to-close returns.
- Sortino is arithmetic mean return divided by RMS of negative returns with MAR 0 and all seven observations in the divisor. Exclude zero downside.
- Rank signed Sortino: long the highest and short the lowest. Use sample standard deviation from the same seven returns and normalized inverse-volatility weights.
- Fail the full cycle on malformed or duplicate instrument data or failed candle requests. Exclude only individual invalid/incomplete histories with an explicit reason.
- Persist only public signal information and non-sensitive UTC status. Never write private positions, balances, quantities, PnL, IDs, fills, credentials, or account configuration to public state or logs.

## Credentials and network safety

- The Bitget client may read only `BITGET_API_KEY`, `BITGET_API_SECRET`, and `BITGET_API_PASSPHRASE`. Never define aliases or extra Bitget secrets.
- Keep Pionex credentials only for the existing Combo discovery workflow; never pass them to Bitget.
- The Bitget endpoint allowlist must remain read-only until the trailing-stop release blocker is resolved. In particular, do not add `place-order`, cancellation, set-leverage, or strategy-order mutations to the auth client.
- Sign exactly the request path, query string, body bytes, and timestamp sent on the wire. Redact network/API response bodies and all authentication data.
- Retry safe GET reads only. Do not retry a POST with an uncertain outcome.

## Change and test discipline

- Inspect the entire diff and verify the live mutation allowlist before commit.
- Run every `*.test.mjs` file, syntax-check every changed `.mjs`, validate YAML with a real parser or actionlint, and run `git diff --check`.
- Do not exercise real Bitget mutations during build verification.
- Recheck official Bitget API documentation and current pinned GitHub Action SHAs before changing endpoint or workflow contracts.
- Keep the repository’s SHA-256 Git object format configuration before Actions checkout.
- Report exact commit SHAs and test commands actually run. Do not claim live execution or live API validation from mocked tests.
