# CONVEX-RATIO-REBALANCE

This repository contains two separate workstreams:

1. **Pionex Futures Combo discovery** — read-only research and API discovery. It does not create, change, cancel or close bots.
2. **Daily Sortino perpetual strategy** — currently implemented with legacy Pionex-specific market-data and account/trading modules. The intended migration target is Bitget Unified Trading Account (UTA) v3, as specified in [BITGET_SORTINO_MASTER_PROMPT.md](./BITGET_SORTINO_MASTER_PROMPT.md).

**Migration status:** the Bitget master prompt is prepared, but the Bitget runtime migration is not yet implemented or verified. Do not treat this documentation or prompt as evidence of a completed exchange migration. The existing Pionex Sortino workflows and code remain present until Codex completes the migration and retires the obsolete Sortino automation.

## Existing Pionex Sortino implementation — pre-migration baseline

The current Sortino code contains:
- A daily market-data monitor using Pionex USDT perpetual instruments and completed UTC daily candles.
- A pure ranking calculation for seven completed daily close-to-close returns from eight consecutive closes.
- A Pionex account preflight and account-configuration path.
- A Pionex live deployment path and a separate live-deployment workflow.

The existing financial ranking rules to preserve during migration are:
- Universe: all eligible actively trading USDT perpetuals; no arbitrary asset-category or top-volume cutoff.
- Seven completed UTC daily close-to-close returns, derived from eight consecutive completed daily closes.
- Sortino: arithmetic mean daily return divided by downside deviation, MAR = 0; downside deviation is the RMS of negative returns, treating non-negative observations as zero and dividing by all seven observations.
- Long: highest **signed** Sortino. Short: lowest **signed** Sortino. Never rank by absolute Sortino.
- Volatility: sample standard deviation from the same seven daily returns.
- Sizing: inverse-volatility weights normalized across the selected long and short.
- Invalid individual histories are excluded with reasons; incomplete universe requests, malformed responses, duplicated symbols or incomplete pagination must fail the cycle rather than silently produce a biased ranking.

The legacy Pionex deployment currently contains exchange-specific sizing/configuration assumptions (including 5x leverage, cross margin, a 10% collateral reserve, and a 0.5% entry price protection/slippage cap). The migration prompt requires Codex to verify and preserve these only where the corresponding Bitget UTA contract and account constraints support them. The old Pionex asset-transfer path must not be copied to Bitget.

## Pionex Futures Combo discovery

The Combo investigation is deliberately separate and must remain read-only:
- Workflow: `.github/workflows/combo-discovery.yml`.
- Source: `combo-discovery.mjs`, `pionex-frontend-trace.mjs`, and the GET-only `pionex-api.mjs`.
- It must not create, change, cancel or close any bot or position.
- Do not add trading mutations to the Pionex GET-only client or Combo workflow.

The frontend detail function previously identified is `queryGridOrderBasicByIdWithRestApi(orderId, orderType)`. For `futures_combo`, it calls `Network.get` at `{tradingBotApiHost}/futures_combo/{orderId}/`. The runtime host and compatible authorized credential must not be guessed. Do not bypass Cloudflare or present undocumented internal endpoints as public APIs.

## Bitget Sortino migration decision

The intended replacement is:
- Exchange: Bitget Unified Trading Account (UTA).
- REST API: UTA v3 only; do not mix Classic v2 conventions.
- Product: USDT-margined perpetual futures (`USDT-FUTURES`).
- Authentication: system-generated HMAC-SHA256 API key only. Do not implement RSA or multiple authentication methods.
- Runtime: Node.js 26 LTS for the new Bitget workflow, after checking currently supported action/runtime versions immediately before implementation.
- Adapter version: `0.1.0` during validation; only declare `1.0.0` after acceptance tests pass.
- Strategy identity: `daily-sortino-signed-7d-v1`.
- Keep adapter, strategy, trailing-policy and signal-schema versions independent.

### The only three user-created Bitget Actions secrets

Bitget's official UTA Quick Start names the system-generated HMAC credentials `APIKey`, `Secretkey` and `Passphrase`. Create exactly these three GitHub **Repository secrets** (not Actions Variables):

| Exact GitHub Actions Secret name | Copy this Bitget API Key Management value | Node.js environment variable |
|---|---|---|
| `BITGET_API_KEY` | `APIKey` | `process.env.BITGET_API_KEY` |
| `BITGET_API_SECRET` | `Secretkey` | `process.env.BITGET_API_SECRET` |
| `BITGET_API_PASSPHRASE` | `Passphrase` | `process.env.BITGET_API_PASSPHRASE` |

These uppercase names are this repository's environment-variable convention; they are not names prescribed by Bitget.

#### What the two Bitget creation-form boxes mean

Choose **System-generated API key** in Bitget's API Key Management form:

1. **First text box — API name / Notes:** enter a descriptive label such as `Convex Ratio Rebalance`. This is only an account-side label. It is not the generated APIKey and must not be copied into any GitHub secret.
2. **Second text box — API passphrase:** create a password for this API key. This is the `Passphrase` value and maps only to `BITGET_API_PASSPHRASE`. It is not the generated Secretkey and is not your Bitget account password.
3. After creation and Bitget's security verification, copy the generated `APIKey` into `BITGET_API_KEY` and the generated `Secretkey` into `BITGET_API_SECRET`. Store the generated Secretkey securely when it is displayed.

The field mapping is therefore: first box = label only; second box = user-created passphrase; generated APIKey and Secretkey = the other two credentials. Bitget states that the passphrase cannot be changed or recovered; if it is lost, create a replacement API key and update the corresponding GitHub secrets. Manage permissions and key deletion separately in API Key Management.

Never paste APIKey, Secretkey or Passphrase into ChatGPT, an issue, a commit, a screenshot or a log. Enter the three values directly into GitHub Repository secrets.

The authenticated Bitget GitHub Actions step must map them exactly as follows:

```yaml
env:
  BITGET_API_KEY: ${{ secrets.BITGET_API_KEY }}
  BITGET_API_SECRET: ${{ secrets.BITGET_API_SECRET }}
  BITGET_API_PASSPHRASE: ${{ secrets.BITGET_API_PASSPHRASE }}
```

The Node.js client must read those same three names with `process.env`. Do not substitute `BITGET_SECRET_KEY`, `BITGET_SECRETKEY`, `BITGET_PASSPHRASE`, `BITGET_API_PASSWORD` or any alias. Do not create RSA credentials, an extra API token, a PAT or additional Bitget Variables.

GitHub automatically supplies its own short-lived `GITHUB_TOKEN` to Actions workflows; it is not a secret you need to create. It must not be passed to the Bitget API client. The initial public market-data stage does not need Bitget credentials; the authenticated stage uses the three secrets above.

### Automatic workflow behavior

The intended Bitget main workflow must:
- Live on the default `main` branch.
- Have a real five-minute recurring schedule offset away from the top of the hour, plus a manual diagnostic/recovery-observation trigger.
- Permit live Bitget order/position mutations only on scheduled events. Code-push and manual-dispatch runs remain read-only; the next scheduled run automatically activates once the three secrets exist.
- Check all three Bitget secrets on every run without logging their values.
- Continue public market-data monitoring when secrets are missing, while skipping all private account/trading calls.
- Start authenticated reconciliation automatically on the next scheduled run after the secrets are present; adding/editing a secret does not itself trigger GitHub Actions.
- Use daily UTC idempotency, concurrency protection and recoverable order state.
- Never require a manual workflow dispatch after the secrets have been configured.
- Fail closed on missing permissions, ineligible accounts, ambiguous positions, unknown orders, incomplete data or unverified protective stops.

GitHub schedule events run on the default branch and may be delayed or dropped during high load. GitHub's documented minimum schedule interval is five minutes. Scheduled workflows in public repositories can be automatically disabled after 60 days without repository activity; this platform behavior must not be described as a guaranteed real-time scheduler.

### Position ownership and protective orders

The Bitget migration must implement:
- Ownership proof from strategy-tagged fills/order history reconciled against actual open positions.
- No changes to manual, unrelated or ambiguous positions/orders.
- Exact reduce-only/position-side handling for the account's verified one-way or hedge mode.
- Idempotent order submissions and actual fill confirmation; an order acknowledgement is not proof of a fill.
- Native Bitget UTA trailing-stop strategy orders for USDT-FUTURES, with full documented field/permission checks and verified association to each strategy-owned position.
- Automatic rollback/flattening only of confirmed new strategy-owned fills if one leg or protective order fails.
- No close-all, cancel-all, asset transfer or withdrawal operations.

Current Bitget documentation states that UTA supports `type=trailing_stop` on USDT-FUTURES through `POST /api/v3/trade/place-strategy-order`. The implementation must verify the live documented schema, variance range, position-side behavior, stop discovery and cancellation endpoints before use. Do not guess missing parameters.

## Credentials, permissions and privacy

Bitget API-key permissions must be limited to the exact UTA trading and management capabilities proven necessary by the endpoints used. Do not grant transfer or withdrawal permissions.

Verify account identity/region eligibility and USDT-FUTURES availability. Never attempt to bypass verification or product restrictions.

Do not emit API keys, signatures, passphrases, cookies, user/key/order IDs, fills, balances, private account data, investment amounts or PnL in public repository state, logs, summaries or artifacts.

## Migration implementation plan

The authoritative execution specification is [BITGET_SORTINO_MASTER_PROMPT.md](./BITGET_SORTINO_MASTER_PROMPT.md). It requires Codex to:
1. Inspect the complete repository and current official Bitget UTA v3 documentation.
2. Write and adversarially review a file-level migration plan before code changes.
3. Build the Bitget adapter, auth signer, market-data pipeline, account preflight, position ownership/reconciliation, execution lifecycle and native trailing-stop safeguards.
4. Retire active Pionex Sortino workflows while preserving the read-only Futures Combo workstream.
5. Add a five-minute scheduled Bitget workflow that starts automatically after the three secrets exist.
6. Run deterministic tests, full existing regression tests, YAML validation, syntax checks and an independent final diff/security review.
7. Commit to `main`, re-fetch committed files and report actual evidence.

Codex must not submit live orders or mutate a Bitget account to test the migration. The first production rebalance occurs only through the committed scheduled workflow after runtime preflight succeeds.

## Existing repository checks

The pre-migration Pionex/Combo checks include:

```sh
node combo-discovery.test.mjs
node pionex-frontend-trace.test.mjs
node sortino-strategy.test.mjs
node sortino-monitor.test.mjs
node --check pionex-api.mjs
node --check combo-discovery.mjs
node --check pionex-frontend-trace.mjs
node --check sortino-strategy.mjs
node --check sortino-monitor.mjs
```

All repository workflows that check out source must configure SHA-256 Git object format before checkout:

```sh
git config --global init.defaultObjectFormat sha256
```

Keep `ref: main` explicit in workflow checkouts.
