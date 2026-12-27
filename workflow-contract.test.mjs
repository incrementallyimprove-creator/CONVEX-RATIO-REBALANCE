import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const workflow = await readFile(new URL("./.github/workflows/bitget-sortino-main.yml", import.meta.url), "utf8");
assert.match(workflow, /cron: "2-59\/5 \* \* \* \*"/);
assert.match(workflow, /branches: \[main\]/);
assert.match(workflow, /ref: main/);
assert.match(workflow, /node-version: "26"/);
assert.match(workflow, /contents: write/);
assert.match(workflow, /BITGET_API_KEY: \$\{\{ secrets\.BITGET_API_KEY \}\}/);
assert.match(workflow, /BITGET_API_SECRET: \$\{\{ secrets\.BITGET_API_SECRET \}\}/);
assert.match(workflow, /BITGET_API_PASSPHRASE: \$\{\{ secrets\.BITGET_API_PASSPHRASE \}\}/);
assert.match(workflow, /- name: Check secrets and run trusted read-only Bitget preflight\s+if: github\.event_name == 'schedule'\s+env:/);
assert.match(workflow, /- "\.bitget-balance-request"/);
assert.match(workflow, /- "\.github\/bitget-balance-request-public\.pem"/);
assert.match(workflow, /- name: Run one-time encrypted Bitget balance check\s+if: github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'/);
assert.match(workflow, /hashFiles\('\.bitget-balance-request'\) != ''/);
assert.match(workflow, /hashFiles\('\.github\/bitget-balance-request-public\.pem'\) != ''/);
assert.match(workflow, /run: node bitget-account-balance-once\.mjs/);
assert.match(workflow, /for attempt in 1 2 3; do\s+git fetch origin main\s+git rebase origin\/main\s+if git push origin HEAD:main; then/);
assert.doesNotMatch(workflow, /PIONEX_API|BITGET_ENABLE_TRADING|place-order|cancel-order|set-leverage|place-strategy-order/);
assert.match(workflow, /Check secrets and run trusted read-only Bitget preflight/);
assert.match(workflow, /Persist public daily signal snapshot/);
assert.match(workflow, /uses: actions\/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9/);
assert.match(workflow, /path: bitget-one-time-balance-result\.enc\.json/);

console.log("Workflow contract tests passed");
