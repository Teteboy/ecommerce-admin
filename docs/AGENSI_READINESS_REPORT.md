# Agensi readiness report: SCHEMACKOZO E-Commerce Manager AI

- **Prepared:** 2026-12-10. Merged into `master` through PR #12 (readiness) and PR #13 (skill
  2.0.1). CI is green on `master` at `c70926f9` (GitHub Actions run 48529399405: backend,
  dashboard, skill, docker, secrets and GitGuardian all passed).
- **Creator:** SCHEMACKOZO.
- **Project owner (declared):** TAMA EUGENE LEGRAND, CEO.
- **Package:** `dist/agensi/schemackozo-ecommerce-manager-ai.zip`, version 2.0.1, 16 files,
  69,089 bytes. SHA-256 `3287414636cd7cde320bde2cb366a2d0dabef752079aa6375d5683b772b0b185`, identical in CI and in a local build from `master`.
  - The CI artifact `agensi-skill-package` downloads as a 68,595-byte ZIP. That is GitHub's
    wrapper around the package and its `.sha256` file; the package inside is the 69,089-byte file
    above.
  - Check the file you upload with `sha256sum -c schemackozo-ecommerce-manager-ai.zip.sha256`.

## Status

| Part | Status | Why |
|---|---|---|
| **Standalone edition (v2.0.1): the package to submit** | **READY WITH CONDITIONS** | Its functionality matches its claims, it passes all validation and tests, and it complies with Agensi's published rules without needing an exception. CI is green. Remaining conditions are owner actions: confirm the authorship warranty, set up payouts, and check the name on the form (checklist §F) |
| **Connector edition (customer-owned installation)** | **BLOCKED** | Agensi's published rules do not settle whether a skill may depend on software the buyer installs from the creator, and the package would trip a scan pattern Agensi describes. Kept out of the ZIP until Agensi confirms in writing (§B) |
| Self-hosted application, sold separately | NOT READY for commercial distribution | Not part of the Agensi listing. Ownership: the owner states the Hongfa branding was test content only (D1 resolved). Its licence and third-party notices are still open, for Stage 8 (`OWNERSHIP_AND_LICENSING.md`) |

Conditions for marking the standalone edition **READY**:

| Requirement | State |
|---|---|
| Functionality matches the listing claims | ✓ The listing draft (§D) claims only what the five scripts do, and every example figure is checked against script output by `clean-package.test.js` |
| The package passes all local validation | ✓ 17 of 17 checks, and each check is itself tested (`validator.test.js`) |
| CI is green | ✓ All six checks pass on `master` at `c70926f9` (run 48529399405), and on PRs #12 and #13 |
| Security checks pass | ✓ Locally, against our reading of Agensi's 8-point scan (`AGENSI_SECURITY_REVIEW.md`). The real scan runs on upload |
| Ownership has no unresolved commercialisation blocker | ✓ For the skill: it is new content with no Hongfa code and no third-party material. You still need to confirm you can give the Terms 6.3 warranty for AI-assisted content |
| Delivery architecture complies with published rules | ✓ No network, no creator-run service, no account, no access code; text-only scripts that run alone. No exception needed |

## A. Agensi compatibility

The official pages were read on 2026-12-10:

- What you can sell
- Creator FAQ
- Packaging
- How agents load skills
- Tools in skills
- Submit on the website
- Security
- Terms of Service (effective 2 March 2026; last updated 3 December 2026, rechecked on 2026-12-10)

| Agensi rule (paraphrased) | Source | How the package meets it |
|---|---|---|
| Delivery is through MCP only. Nothing installed on the buyer's machine (no plugins, hooks, slash commands, MCP settings) | What you can sell; Creator FAQ | Only SKILL.md and text files. No plugin manifest, hook or installer |
| A skill cannot depend on a server, app or account the creator runs. Buyers must manage with the skill's files, any Agensi tools, and well-known services or software they already use | What you can sell | Needs only Node.js (well-known software) and the buyer's own export files |
| No separate sign-up or access code | What you can sell | None. Checked by validator check 11 |
| SKILL.md with frontmatter; `name` and `description` required; `summary`, `version`, `tags`, `keywords`, `use_cases` read by the form | Packaging | All present. Parsed by the validator and by PyYAML |
| Text files only; images and PDFs are not readable by agents; no executables or binaries; no `node_modules`, site-packages or virtual environments | Packaging; Security | `.md`, `.js`, `.csv`, `.txt` only (checks 5, 6, 9) |
| 50 MB and 1,000 files on the website; 100 files and 5 MB from an agent; buyers' agents receive SKILL.md plus up to 200 text files within 6,000,000 characters | Packaging | 16 files, 69 KB, about 190,000 characters. The stricter agent-upload limits are enforced |
| Scripts: logic under 20 KB as a guideline; each runs alone from a temporary file and cannot read other package files; run exactly as shipped | Packaging; How agents load skills | All five scripts are under 20 KB of logic. Each is self-contained (shared code is duplicated and kept identical by `sync-shared.js`), and each was tested running alone from an empty folder |
| Security scan: structure, file types, dangerous commands, secrets, environment-variable harvesting, network access, obfuscation, prompt injection | Security | Expected to pass each point (`AGENSI_SECURITY_REVIEW.md`) |
| No links in listing text or package to the creator's site, repositories, downloads or outside checkouts; no promotion of related products sold outside Agensi; no own refund terms, licence keys or unlock codes | Terms 6.3a; Protect your work; Submit on the website | No URL except `example.com` sample e-mails, and no mention of the self-hosted application (check 10). The licence defers to the marketplace terms and has no refund terms of its own |
| The listing must state at least 3 things the skill does; "What it does" has 3–6 items starting with a verb; name up to 60 characters, unique, not file-name style; summary up to 300 characters | Terms 6.2; Submit on the website | `use_cases` has 6 items starting with a verb. Name is 33 characters. Summary is 237 characters (§D) |
| Paid skills at least $1; subscriptions at least $5/month; payout method required | Submit on the website; Terms 6.1 | $10 one-time is allowed. $5/month is the minimum subscription (§E) |
| Creator warrants authorship or distribution rights, no infringement, no malicious code, and an accurate listing | Terms 6.3 | See `OWNERSHIP_AND_LICENSING.md`. Owner confirmation required |
| Buyers can claim a refund within 30 days if the skill does not do what its page promises | Terms 5.5 | The listing draft promises only what is tested |

## B. The customer-owned installation (connector edition): investigation

The connector edition (`agensi-skill/connector-edition/`, version 1.1.0) needs the buyer to run
SCHEMACKOZO E-Commerce Manager themselves. It reads `SCHEMACKOZO_API_URL` and
`SCHEMACKOZO_API_KEY` from the agent's environment, and makes authenticated HTTPS requests to that
address. Here is what the published rules say about each question:

| Question | What the documentation says | Conclusion |
|---|---|---|
| Does the buyer's own deployment count as an acceptable external dependency? | Allowed dependencies are "well-known services and software they already use" (examples: GitHub, Slack, Notion, Python). Skills that only work through a server, app or account *you run* are not allowed. "Needs access to" is only for well-known services | **Unclear, leaning no.** SCHEMACKOZO does not run the buyer's server, but the application is not well-known software the buyer "already uses". The buyer would have to obtain it from SCHEMACKOZO first |
| Are customer-provided endpoints and credentials permitted? | The tools page covers only services that Agensi tools replace, and is silent on anything else. Packaging allows `.env.example` files | **Not settled** |
| Can scripts make authenticated HTTPS requests to such endpoints? | The scan's network audit: "Network access is not inherently bad, but it should be transparent". Nothing on authenticated calls to buyer-supplied addresses | **Not settled** |
| Is the required network access compatible with the scanner? | The scan's environment-variable check flags reading sensitive variables near network calls. Its own example is a skill that reads a secret key and then makes an HTTP request | **Probably flagged.** This is exactly the connector's design. A failed check means the listing goes live only if a reviewer approves it |
| Can the skill operate without that connection? | — | The connector edition cannot; the standalone edition does |
| Does mentioning the application in the package break Terms 6.3a (no promotion of related products sold outside Agensi)? | 6.3a forbids it | **Likely, if the application is sold.** It would need Agensi's agreement in any case |

**Decision:**

- The submitted package is the standalone edition only. It is complete and useful on its own, and
  it does not mention, link to or depend on the application.
- The connector edition stays in the repository with its tests, which run in CI against a real
  API built from each commit. It can be submitted later as a separate listing, with its own unique
  name, if Agensi approves it in writing.

**Questions to send to Agensi (info@agensi.io).** A ready-to-send draft:

> Subject: Pre-submission question: skill that calls the buyer's own self-hosted application
>
> Hello, I am preparing a paid skill. It connects the buyer's agent to their own installation of
> our self-hosted e-commerce application. The buyer installs and runs the application on their
> own server; we host nothing and never see their data. The skill's Node.js scripts would read
> the buyer's API address and an API key (created by the buyer in their own installation) from
> the agent's environment. They would send HTTPS requests only to that address, never print the
> key, and change data only after the user confirms. Could you confirm in writing:
>
> 1. whether a skill may require software the buyer installs and runs, when that software is
>    our own product rather than a well-known service;
> 2. whether buyer-supplied endpoints and API keys, read from environment variables, are
>    acceptable, and how the security scan treats a script that reads such a key and then calls
>    the buyer's address;
> 3. whether the skill package may name that application and say where to obtain it, given
>    Terms 6.3a;
> 4. what the listing should state under Requires, Needs access to and the compatibility note.
>
> Thank you.

## C. Audit summary

The audit covered the application, the AI API, the existing skill v1.1.0 and the CI.

| Finding | Category | Action |
|---|---|---|
| The application, AI API, scopes, idempotency, conflict checks and audit log are solid and tested | Retained | Unchanged. All 24 operations verified (`API_CAPABILITY_MATRIX.md`) |
| The v1.1 skill could do nothing without the application | Agensi compliance problem | Replaced by the standalone v2.0.0. The connector edition was moved aside |
| v1.1 read an API key from the environment and called the network | Agensi scan concern | Not in the submitted package |
| v1.1 linked to schemackozo.com, and its installation reference described the self-hosted product | Terms 6.3a problem | Removed. The validator now forbids outside links |
| v1.1 shipped `.env.example` and the API reference | Unnecessary for the standalone edition | Not in the package |
| v1.1 licence: "use with SCHEMACKOZO E-Commerce Manager installations you are entitled to use" | Licence scope | New licence covering only the skill package, with no claim over any application |
| The API-key test split the key on `_`, which fails about 1 run in 64 | CI failure (Phase 7) | Fixed with strict parsing; assertions strengthened (§G of the test report) |
| `getLowStockAnalytics` had no behaviour test | Missing test | Added |
| No standalone analysis, no sample data, no package-level validator for the 17 requirements, no sandboxed clean-package test | Missing functionality | Added |
| Creating orders, payments, refunds, changing payment status, users, API keys | Cannot honestly be advertised | Not claimed. Stated as limitations. Validator check 15 forbids such claims |

## D. Listing draft (no links anywhere)

| Field | Proposed content |
|---|---|
| Name | SCHEMACKOZO E-Commerce Manager AI |
| Summary | An e-commerce analyst for your own product and order exports: low stock, restock quantities, revenue, best sellers, period comparisons, pending orders and catalogue errors, with exact figures computed from your file and nothing invented. |
| What it does | List products that are out of stock or below their alert level · Suggest how many units of each product to reorder from recent sales · Report revenue, orders, average order value and best sellers for a period · Compare this month with last month, or any two periods · Summarise pending orders and those waiting too long · Find duplicate SKUs, invalid prices, prices below cost and negative stock |
| Who it's for | **Independent retailers:** "What should I reorder this week?" · **Online sellers:** "Compare November with October." · **Shop managers:** "Which orders have been waiting more than 3 days?" · **Small-business owners:** "Find the mistakes in my product list." |
| Description | The problem; how it works (you share exports, five read-only scripts compute the figures, the agent explains them); what it reads (CSV or JSON, English or French column names, decimal commas, FCFA amounts); why it beats prompting (exact arithmetic, nothing guessed, problems flagged); use cases; known limitations (below) |
| Compatibility note | Requires an agent that can run Node.js 18 or later. Works with exports from any shop system, point of sale or spreadsheet. |
| Permissions (auto-detected; check them) | Read files (the exports you name), run terminal commands (Node.js). Network access: none. Environment variables: none |
| Categories | E-commerce or retail first; then data analysis and small business, as available among the 32 categories |
| See it in action | The "Help me identify products that need restocking" example from `references/usage-examples.md` (over 700 characters) |
| Known limitations | Analyses exports; does not update stock, orders, payments or products. Figures are as recent as the export. Restock suggestions use recent average sales (no seasonality, promotions or supplier minimums). Currencies are not converted. Not accounting or tax advice. |
| Screenshots | Optional. If used, show a real run on the sample files |

## E. Pricing

- **$10 one-time:** allowed (minimum $1).
- **Credits:** buyers can pay for one-time skills with Agensi credits (Terms 4.1, 4.2, 5.1);
  skills under $5 can only be bought with credits. **Subscriptions cannot be bought with
  credits**, only by card.
- **$5/month subscription:** allowed, since it is exactly the minimum.
  - While a subscription is active, the skill must keep working as described, and every update is
    included (Terms 5.5).
  - Subscriptions cannot be bought with credits (Terms 4.2).
  - If yearly billing is offered, the skill must stay available for the full year (Terms 6.4).
- **Revenue share:** you receive 70% of the net sale price, excluding VAT (Terms 6.4 and 7.1).
  - Agensi keeps 30%, and affiliate commission comes out of Agensi's share.
  - Agensi may change the split with 30 days' notice.
  - Refunds under the 30-day guarantee (for subscriptions, 30 days from the payment concerned;
    Terms 5.5) and chargebacks reverse your share.
  - You earn nothing from Agensi tool charges; this skill uses none.

## F. Submission checklist

| # | Item | Who | State |
|---|---|---|---|
| 1 | Commit, push and merge (PRs #12, #13) | Owner | Done |
| 2 | CI green, including the `skill` job and its Node 18 run | CI | Done |
| 3 | Download the CI artifact or rebuild with `node agensi-skill/build.js`; check the SHA-256 matches the `.sha256` file | Owner | After 2 |
| 4 | Test the skill in an agent with `examples/` and real-world exports | Agent session | Done on 2026-12-10 (test report §3b); a test on one of your own store exports is still recommended |
| 5 | Confirm the authorship and rights warranty (Terms 6.3) for AI-assisted content | Owner | To do |
| 6 | Agensi account with Creator Mode; payout method connected. Stripe Connect, or Zoneless (USDC) if Stripe does not support Cameroon | Owner | To do |
| 7 | Check that the name is free (the form refuses duplicates and file-name style names) | Owner | To do |
| 8 | Upload `schemackozo-ecommerce-manager-ai.zip` itself, not a ZIP containing it | Owner | — |
| 9 | Fill the listing from §D, with no links in any buyer-facing field; check the auto-detected permissions | Owner | — |
| 10 | Set the price ($10 one-time) | Owner | — |
| 11 | Submit. Review takes from a few hours up to 48 hours. If a scan check fails, read the reported check, fix it, rebuild and resubmit | Owner | — |
| 12 | Optional: send the §B questions to Agensi about the connector edition | Owner | — |

## G. Outstanding issues

| Issue | Needs | Blocks |
|---|---|---|
| Test in your own agent | You | Submission (Agensi asks for it) |
| Terms 6.3 warranty for AI-assisted skill content | Your confirmation; legal advice if in doubt | Submission |
| Payout method (Stripe or Zoneless) | You | Paid listing |
| Name availability on Agensi | You, on the form | Submission |
| Connector edition policy questions (§B) | Written answer from Agensi | Connector listing only |
| The application's licence and `THIRD_PARTY_NOTICES` (Hongfa: resolved by your statement that it was test branding) | Stage 8 | Selling the application |
| Real Agensi scan and human review result | Upload | Going live |
| Earlier open items: rotate the database password exposed in the original history; mark the GitGuardian alerts as false positives | You | Not the listing |

## H. Documents

- `docs/API_CAPABILITY_MATRIX.md`: every operation, its permission, its tests, and each edition.
- `docs/AGENSI_SECURITY_REVIEW.md`: threat model, controls, scan expectations, connector
  credentials.
- `docs/OWNERSHIP_AND_LICENSING.md`: ownership evidence, licences and required actions.
- `docs/AGENSI_TEST_REPORT.md`: exact commands and results; the buyer walkthrough.
- `docs/AGENSI_SKILL.md`: how the editions, build, validator and tests fit together.
- `agensi-skill/`:
  - `schemackozo-ecommerce-manager-ai/` (package source);
  - `build.js`, `validate.js`, `sync-shared.js`, `shared/`;
  - `tests/`;
  - `connector-edition/`.
