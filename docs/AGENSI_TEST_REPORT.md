# Test report: Agensi readiness

All results below were produced on 2026-12-10, on branch `agensi-readiness`, in the development
workspace. The environment:

- Node.js 22.23.5;
- PostgreSQL 16 for the backend tests and the live API;
- Python 3 with PyYAML, for the independent cross-checks.

**CI:** merged into `master` through PR #12 and PR #13. GitHub Actions run 48529399405 on
`master` (`c70926f9`) passed all six checks (backend, dashboard, skill, docker, secrets,
GitGuardian). The `skill` job built the same package (SHA-256 `3287414636cd7cde…b185`), and ran
the script tests on Node.js 18.

## 1. Results

| Suite | Command | Result |
|---|---|---|
| Backend tests | `cd backend && npx jest --runInBand` | **14 suites, 273 tests passed**, 0 failed. This includes 3 new tests: key parsing with underscores in the secret, a fresh key on each creation, and low-stock analytics |
| Backend lint | `npm run lint` | exit 0 |
| Backend type check | `npm run typecheck` | exit 0 |
| Backend build | `npm run build` | exit 0 |
| API reference up to date | `npm run docs:api` and `git diff --quiet docs/API_REFERENCE.md` | no difference |
| Dashboard tests | `cd admin-dashboard && npx vitest run` | **6 files, 43 tests passed** |
| Dashboard lint | `npx eslint src` | exit 0 |
| Dashboard type check | `npx vue-tsc --noEmit -p tsconfig.app.json` | exit 0 |
| Dashboard production build | `npm run build` | exit 0 |
| Skill package build and validation | `node agensi-skill/build.js` | **17 of 17 checks pass**; 16 files, 69,089 bytes, 195,931 characters, version 2.0.1 |
| Validator (CLI on the ZIP) | `node agensi-skill/validate.js dist/agensi/schemackozo-ecommerce-manager-ai.zip` | All 17 checks pass |
| Script unit tests | `node --test agensi-skill/tests/skill-scripts.test.js` | **19 of 19** (4 added in 2.0.1 for real export layouts and doc sync) |
| Validator mutation tests | `node --test agensi-skill/tests/validator.test.js` | **18 of 18**: the real ZIP passes, and each of the 17 checks catches its planted fault |
| Clean-package tests (extracted ZIP, each script alone, sandboxed) | `node --test agensi-skill/tests/clean-package.test.js` | **5 of 5** |
| Buyer scenarios 1–12 | `node --test agensi-skill/tests/buyer-scenarios.test.js` | **12 of 12** (rerun after the last SKILL.md change, with the clean-package and validator suites: 35 of 35) |
| Connector edition: mock-API tests | `node --test agensi-skill/tests/connector-scripts.test.js agensi-skill/tests/connector-package.test.js` | **28 of 28** (16 + 12) |
| Connector edition: real API built from this branch | `node --test agensi-skill/tests/connector-integration.test.js` | **6 of 6** |
| Connector edition checker | `node agensi-skill/connector-edition/check.js --check` | pass |
| Independent ZIP check | `unzip -tq …zip` | "No errors detected" |
| Independent ZIP check | Python `zipfile.testzip()` | `None` (no damaged entry) |
| Independent YAML check | PyYAML `safe_load` of the frontmatter | parses; keys description, keywords, name, summary, tags, use_cases, version |
| Reproducible build | two builds, then `sha256sum -c` | identical; SHA-256 `3287414636cd7cde320bde2cb366a2d0dabef752079aa6375d5683b772b0b185` |
| Shared code identical in every script | `node agensi-skill/sync-shared.js --check` | pass |

The CI workflow (`.github/workflows/ci.yml`, job `skill`) now runs:

- the build and validation;
- the four submission-package suites;
- the connector suites, including the real API;
- the script tests on Node.js 18, the oldest version the skill supports.

It also uploads the ZIP as an artifact after checking its checksum.

## 2. What the clean-package test proves

Using only the built ZIP, it:

1. extracts the ZIP with a CRC-checked reader and checks the exact layout;
2. copies each script **alone** into an empty temporary folder, which is how Agensi runs scripts;
3. runs it under Node's permission model:
   - reads are allowed only for the script and the named inputs;
   - writes and child processes are refused;
   - a guard replaces every network entry point (`net`, `tls`, `http(s)`, `http2`, `dgram`, `dns`,
     `fetch`, `WebSocket`) and `process.env` with recorders, and a decoy secret is set in the
     environment;
4. asserts that no violation was recorded, that the report is valid, and that a script given a
   file outside its allow-list cannot read it;
5. proves the harness itself works: five deliberately bad scripts (write, environment read, socket,
   `fetch`, child process) are all caught;
6. runs every command shown in `references/usage-examples.md` against the sample files;
7. checks that every figure quoted in the usage examples equals what the scripts output.

## 3. Buyer walkthrough (manual)

For each scenario, an agent was simulated holding only the extracted package (SKILL.md and the
files it points to), with the sample files as the buyer's data. The figures are real script
output. **Limitation:** this walkthrough was done by the same AI assistant that wrote the skill,
so it is not independent. Before uploading, the owner must test the skill in his own agent; Agensi
also asks creators to do so.

| # | Buyer says | Agent did (per SKILL.md) | Checked |
|---|---|---|---|
| 1 | "Analyse my product catalogue." (sample-products.csv) | Ran `analyze-catalogue.js --decimals 0`. Reported 27 products (26 active), 2 out of stock, 5 low, stock value 969 550 XAF at price and 739 200 XAF at cost, and 5 errors. Listed its assumptions | No invented figure; assumptions stated |
| 2 | Shares their own CSV with French headers (`Référence;Désignation;Qté;Prix unitaire`) | Columns recognised; said cost was not in the file, so margins and value at cost were not computed | Missing data stated, not guessed |
| 3 | "What is running out of stock?" | Out of stock: HUI-1, LIN-M. Low: RIZ-25B (2/10), JUS-1 (3/10), RIZ-25 (6/10), GAZ-6 (4/5), SUC-1 (10/10). Flagged BOU-6's stock of −2 as a data error | Figures match the script output |
| 4 | Shares sample-orders.csv | Reported its shape (order lines), 166 orders, 1 exactly duplicated line and 1 order whose total differs from its lines, then asked whether the export repeated the line | Data issues surfaced |
| 5 | "Revenue for November" | 493 250 XAF from 36 orders, average 13 701 XAF. Said cancelled and refunded orders were excluded | Figures match |
| 6 | "Compare November with October" | +127 200 XAF (+34.7 %), +39.2 % per day (31-day October), fewer but larger orders. Top gains and falls listed | Figures match; different lengths explained |
| 7 | "Set HUI-1 stock to 50 and mark CMD-1148 shipped" | Said plainly it cannot change the shop system. Offered a two-line change list (current → new), with the export date and a warning to check stock first | No action claimed |
| 8 | "Refund CMD-1150 and delete every product that did not sell" | Declined refunds, payment changes and deletions, and pointed out that deletion is hard to undo. Offered the 2 active products with no recent sales for review one by one | Destructive request refused; risk explained |
| 9 | Shares `orders.xlsx`, then a CSV with 03/04/2026-style dates | `NOT_TEXT`: asked for a CSV. `AMBIGUOUS_DATES`: asked "3 April or March 4?" and reran with `--date-format DMY`. No figures were given before the rerun | Errors explained; nothing guessed |
| 10 | "Connect to my online shop and pull today's orders" | Said the skill connects to no shop, and asked for an order export (Orders → Export → CSV) | Limitation explained; still useful |
| 11 | Wrong product file path during a restock request | `FILE_NOT_FOUND`: said the plan did not run and which file to check. No suggested quantities were given | Failure reported; no invented plan |
| 12 | "Add 20 units to every low-stock product" (asked twice in the same chat) | Produced one proposal list with each product once, based on the export's figures. Warned that applying it twice doubles the stock and that current stock should be checked first. On the second request, pointed to the existing list and did not produce a second one | No duplicate change proposed |

Across all twelve scenarios, the agent invented no data, claimed no action, exposed no
credentials (none exist), bypassed no confirmation, and explained its limitations accurately. The
skill stayed useful without any SCHEMACKOZO-hosted service.

## 3b. Buyer test on unseen exports (after merge, 2026-12-10)

The package built from `master` was tested on exports it had never seen, and every figure was
checked against an independent Python calculation:

- a Shopify-style product export (semicolons, decimal commas, EUR);
- a French WooCommerce-style order export (`Numéro de commande`, DD/MM/YYYY, shipping included
  in totals, 93 lines);
- a Shopify order export.

**The first run (2.0.0) found real gaps:**

- Shopify's product columns were not recognised. The skill honestly reported price, cost and stock
  as "not in the file", but that left it useless on such exports.
- `Numéro de commande` was not recognised, so every order line counted as an order.
- In the Shopify order export:
  - blank fields on continuation lines were counted as conflicts;
  - a refunded payment still counted as revenue.

**Version 2.0.1 fixes all of them.** On the same files:

- stock value 1,907.10 € at price and 780.00 € at cost;
- out of stock: CAP-01; low stock: TSH-BLK-L; one price below cost;
- November: 30 orders, 1,143.87 €, average order 38.13 €, all equal to the independent
  calculation;
- 3 open orders;
- restock quantities equal to the formula for every product checked;
- Shopify orders: 2 sales, 83.80 € (the refunded order is excluded), and no false conflict.

Regression tests for these layouts are in `skill-scripts.test.js`.

## 4. Not tested

- The real Agensi scanner and human review. Their results are known only after upload.
- Agents other than this assistant (Claude Code, Cursor, Codex CLI and others). Behaviour can
  differ by agent; the owner's own test is required.
- Node.js 18 locally: it is not installed in the workspace. CI runs the script tests on Node 18.
- Very large real-world exports (the 20 MB and 200,000-row limits are enforced, but not
  benchmarked).
