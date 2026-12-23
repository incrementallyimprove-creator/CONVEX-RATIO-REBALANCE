# CONVEX-RATIO-REBALANCE

This repository contains two independent workstreams:

1. **Pionex Futures Combo discovery** — read-only research using the GET-only Pionex client. It cannot create, change, cancel, or close bots.
2. **Bitget UTA Sortino monitoring** — public UTA v3 market data, a public daily signal snapshot, and a scoped read-only private preflight when the three canonical Bitget secrets are present.

## Migration status

The public Bitget signal and read-only account preflight are implemented and tested. **Live Bitget orders and position changes are disabled.** The current UTA strategy catalog confirms `trailing_stop` support and the August 2026 changelog lists its parameter names, while the catalog omits the detailed trailing parameter schema. The older detailed UTA page conflicts with current catalog behavior for strategy `clientOid` and does not establish a safe trailing-stop close/reduce contract for this strategy. The workflow reports this as `BITGET_TRAILING_STOP_CONTRACT_UNVERIFIED` and has no order mutation route.

The migration remains incomplete until current official Bitget documentation establishes the required trailing-stop fields, activation boundary, close side, one-way/hedge behavior, reduce-only protection, active-stop association, and recovery behavior. Do not enable trading based on secret presence alone.

## Strategy rules

- Discover all online Bitget `USDT-FUTURES` perpetual instruments quoted in USDT. Do not filter by popularity, category, volume, or an arbitrary top-N cutoff.
- Reconstruct eight completed UTC daily closes from contiguous Bitget 1H candles, taking each day’s close from its 23:00 UTC row; calculate seven close-to-close returns. Bitget 1D bars were observed at 16:00 UTC, so the monitor does not use them.
- Sortino is mean daily return divided by the RMS of negative returns, MAR 0, with all seven observations in the divisor. Zero downside is undefined and excluded.
- Long the highest **signed** Sortino and short the lowest **signed** Sortino.
- Calculate sample volatility from the same seven returns and normalize inverse-volatility weights across the pair.
- Keep full ordered candidate queues and public instrument filters in the daily snapshot.
- Fail the complete cycle on malformed or duplicate instrument data or failed candle requests. Exclude an individual instrument only for an invalid or incomplete history or undefined metrics.

## Workflow behavior

`.github/workflows/bitget-sortino-main.yml` runs every five minutes with a two-minute UTC offset, on a narrowly filtered push to `main`, and on manual diagnostic dispatch. GitHub scheduling is best-effort and may be delayed or dropped.

- Push and manual dispatch run diagnostics without authenticated exchange requests and do not receive Bitget secret values.
- Scheduled runs calculate or reuse the current UTC public signal. The schedule-gated preflight receives the three secrets and performs only read-only account settings, positions, open orders, and strategy-order checks when all are present.
- If any secret is missing, the scheduled preflight skips all private API calls. There is no manual activation step.
- Every event is unable to place, cancel, amend, or close an order because the code has no Bitget mutation endpoint allowlist while the trailing-stop contract remains unresolved.
- Only public signals and UTC status may be committed to `state/`. No private position, balance, quantity, PnL, fill, account configuration, or exchange identifier is persisted.

The Bitget client reads exactly these repository secrets: `BITGET_API_KEY`, `BITGET_API_SECRET`, and `BITGET_API_PASSPHRASE`. The Pionex Combo workflow keeps its separate Pionex credentials. Never reuse or mix the credential sets.

## Pionex Futures Combo boundary

The Combo investigation remains unchanged and read-only:
- Workflow: `.github/workflows/combo-discovery.yml`.
- Sources: `combo-discovery.mjs`, `pionex-frontend-trace.mjs`, and GET-only `pionex-api.mjs`.
- No unsupported private endpoint or mutation is added to the Combo workstream.

See [API_DISCOVERY.md](./API_DISCOVERY.md) for the observed Pionex findings and Bitget source contracts. See [BITGET_SORTINO_MASTER_PROMPT.md](./BITGET_SORTINO_MASTER_PROMPT.md) for the complete implementation and safety specification, [BITGET_MIGRATION_PLAN.md](./BITGET_MIGRATION_PLAN.md) for the reviewed plan, and [BITGET_MIGRATION_BUILD_LOG.md](./BITGET_MIGRATION_BUILD_LOG.md) for verification evidence and remaining blockers.

## Local checks

Run all repository tests with:

```powershell
Get-ChildItem -Name *.test.mjs | ForEach-Object { node $_; if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE } }
```

The new Bitget workflow uses Node.js 26. It performs no real Bitget account mutations in any environment.
