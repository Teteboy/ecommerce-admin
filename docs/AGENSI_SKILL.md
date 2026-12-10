# Agensi skill: SCHEMACKOZO E-Commerce Manager AI

This document is for whoever builds, tests and publishes the skill. For readiness, compatibility
and the submission checklist, see `AGENSI_READINESS_REPORT.md`.

## Two editions

| Edition | Folder | What it does | Submitted to Agensi |
|---|---|---|---|
| **Standalone** (v2.0.1) | `agensi-skill/schemackozo-ecommerce-manager-ai/` | Analyses product and order exports the buyer provides. Five read-only Node.js scripts, no network | **Yes**: this is the package |
| **Connector** (v1.1.0) | `agensi-skill/connector-edition/schemackozo-ecommerce-manager-ai/` | Works with the buyer's own SCHEMACKOZO E-Commerce Manager installation through its AI API, with a key created on the dashboard's AI integration page | **No**: kept until Agensi confirms in writing that such a dependency is allowed (readiness report §B) |

Why: Agensi's rules require that buyers can use a skill with only its own files and well-known
services or software they already have. They also forbid packages that promote products sold
outside Agensi. The standalone edition needs nothing but Node.js and the buyer's exports.

## Layout

```
agensi-skill/
  schemackozo-ecommerce-manager-ai/      the submitted package (everything in here is shipped)
    SKILL.md                             agent instructions (frontmatter + body)
    README.md  LICENSE.txt  CHANGELOG.md
    references/                          capabilities, data-formats, usage-examples, security, troubleshooting
    examples/                            sample-products.csv, sample-orders.csv (fictional shop, XAF)
    scripts/                             analyze-catalogue.js, analyze-sales.js, compare-periods.js,
                                         review-orders.js, plan-restock.js
  shared/                                code blocks copied into the scripts (repository only)
    input-block.js  date-block.js  orders-block.js
  sync-shared.js                         copies the shared blocks into the scripts; --check for CI
  build.js                               builds the deterministic ZIP and validates it
  validate.js                            the 17 submission checks, run on the ZIP itself
  tests/
    skill-scripts.test.js                script behaviour and calculations
    validator.test.js                    each of the 17 checks catches a planted fault
    clean-package.test.js                each script run alone from the extracted ZIP, sandboxed
    buyer-scenarios.test.js              the 12 buyer scenarios
    connector-*.test.js                  connector edition: mock API, package checks, real API
    support/                             sandbox guard and helpers
  connector-edition/
    check.js                             the connector edition's own checker (no submission ZIP)
    schemackozo-ecommerce-manager-ai/    connector package source
```

## Shared code in the scripts

Agensi runs each script on its own, from a temporary file, and a script cannot load another file
of the package. So each script carries the code it needs (input reading, dates, order reading)
between `// ==== BEGIN SHARED … BLOCK` markers. Edit only `agensi-skill/shared/*.js`, then run:

```bash
node agensi-skill/sync-shared.js          # update the copies
node agensi-skill/sync-shared.js --check  # fail if any copy differs (the build runs this)
```

Keep each script under 20 KB of logic, which is Agensi's guideline. The validator measures it
without comments and without top-level `UPPER_CASE` lookup tables. Keep scripts ASCII-only:
write any other character as a `\u` escape.

## Build, validate, test

```bash
node agensi-skill/build.js                                   # → dist/agensi/schemackozo-ecommerce-manager-ai.zip (+ .sha256)
node agensi-skill/validate.js dist/agensi/schemackozo-ecommerce-manager-ai.zip   # the 17 checks, readable output
node --test agensi-skill/tests/skill-scripts.test.js agensi-skill/tests/validator.test.js \
            agensi-skill/tests/clean-package.test.js agensi-skill/tests/buyer-scenarios.test.js
```

The build:

- writes the ZIP with SKILL.md at its root, sorted entries, fixed timestamps and mode 0644, so the
  same sources always give the same bytes and checksum;
- validates the ZIP, and deletes it if any check fails;
- removes older ZIPs of the skill from the output folder.

The 17 checks are:

1. ZIP integrity;
2. SKILL.md at the root;
3. valid YAML frontmatter;
4. required metadata;
5. file types;
6. no binaries;
7. no secrets;
8. no `.env` files;
9. no bundled dependencies;
10. no creator-hosted dependency or outside links;
11. no mandatory registration;
12. no hidden network calls (and script hygiene);
13. no credential harvesting;
14. no prompt injection;
15. no unsupported capability claims;
16. examples match the scripts;
17. no unnecessary files.

## Releasing a new version

1. Change the package source. Run `sync-shared.js` if a shared block changed.
2. Bump `version` in SKILL.md and add a matching `## x.y.z` entry to `CHANGELOG.md`. The validator
   requires both.
3. Run the build and all tests. If an example's figures changed, update `references/usage-examples.md`:
   `clean-package.test.js` compares them with script output.
4. Upload the new ZIP from Creator Studio. Agensi reviews it as an update, and the current version
   stays live in the meantime.

## Connector edition

```bash
node agensi-skill/connector-edition/check.js --check     # its own package checks
node --test agensi-skill/tests/connector-scripts.test.js agensi-skill/tests/connector-package.test.js
SKZ_IT_ORIGIN=http://127.0.0.1:5000 SKZ_IT_EMAIL=… SKZ_IT_PASSWORD=… node --test agensi-skill/tests/connector-integration.test.js
```

CI runs all three against an API built from each commit. If Agensi approves the design, submit it
as its own listing, with a unique name, and update its links to meet Terms 6.3a. Its credential
handling (how keys are supplied, used, limited and discarded) is described in
`AGENSI_SECURITY_REVIEW.md` §3.
