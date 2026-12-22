# Agent instructions

This repository is a production-sensitive Pionex project with two isolated workstreams: read-only Futures Combo discovery and a read-only daily Sortino strategy monitor.

## Read first

1. Read `README.md` and `API_DISCOVERY.md`.
2. Inspect all source, tests and Actions workflows on `main` before changing behavior.
3. Check current official Pionex OpenAPI and documentation; the Futures API is Beta.

## Workstream boundaries

- Keep `pionex-api.mjs` GET-only. It is the discovery/market-data client and must reject every non-GET method.
- Keep `combo-discovery.mjs`, `pionex-frontend-trace.mjs` and `.github/workflows/combo-discovery.yml` read-only. Never add trading mutations to them.
- The daily Sortino monitor is a separate public-market-data-only workflow. It must not read account data or mutate orders.
- Do not use Futures Grid, Cross Margin Futures Grid, Spot Grid, Futures Combo or another bot type as a substitute for the direct perpetual strategy.
- Do not close, alter, cancel or otherwise affect any existing bot or manual position.
- Do not enable live trading until native trailing-stop detection/association, strategy position ownership, account mode, order filters, balances, leverage and fill reconciliation are verified and tested.
- A fixed TP/SL trigger must never be treated as a trailing stop.
- Do not guess undocumented endpoint paths, payload properties, bot-type strings or rebalance semantics.

## Strategy specification

- Evaluate all currently trading USDT perpetuals; do not impose arbitrary asset-category or volume cutoffs.
- Use Pionex completed UTC daily candles, not rolling 24-hour tickers.
- Calculate seven close-to-close daily returns from eight consecutive completed daily closes.
- Sortino = mean daily return / RMS of negative daily returns, MAR=0.
- Long the highest signed Sortino and short the lowest signed Sortino.
- Calculate sample volatility from the same seven returns and normalize inverse-volatility weights across the two legs.
- Exclude only documented ineligible instruments, incomplete/invalid candle windows, or undefined metrics. Abort the cycle on request failures, malformed responses or duplicate symbols.
- Five-minute monitor runs must deduplicate by completed UTC daily boundary. Persist only the processed UTC date; do not store account balances, position sizes, PnL or private identifiers in this public repository.
- GitHub Actions cron is best-effort; do not promise exact execution at 00:00 UTC.

## Security and reliability

- Use only exact existing secret names when a future authorized workflow requires them: `PIONEX_API_KEY` and `PIONEX_API_SECRET`.
- Never emit API keys, signatures, cookies, tokens, user IDs, key IDs, order IDs, custom notes, private bot names, balances, investment amounts or PnL into logs, summaries or artifacts.
- Fail closed on unknown response shapes, incomplete pagination, duplicate pagination tokens, missing required market metadata or invalid prices.
- Do not upload unredacted HAR/network captures.
- Keep parsing, signal calculations and report shaping pure and unit-testable.
- Never dispatch a workflow that mutates Pionex to test a change.

## Change discipline

- Run all existing tests plus `node sortino-strategy.test.mjs` and `node sortino-monitor.test.mjs`.
- Run syntax checks for every changed JavaScript module.
- Inspect the final diff and workflow permissions before committing.
- Preserve the existing Combo discovery behavior and GET-only guard.
- Report exact commit SHAs and tests actually run. Do not claim live execution or live API validation from mocked tests.

## GitHub Actions Git object-format requirement

This repository uses SHA-256 Git object IDs. Every workflow that checks out source must run this before `actions/checkout`:

```sh
git config --global init.defaultObjectFormat sha256
```

Keep `ref: main` explicit in workflow checkouts.
