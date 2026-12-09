# Agensi skill: SCHEMACKOZO E-Commerce Manager AI

The skill package lets a customer's AI agent work with their own store through the AI API (Stage 3),
using the key they create on the dashboard's AI integration page (Stage 4). It is sold and
distributed through [Agensi](https://agensi.io). This document is for whoever builds and publishes
it.

## Layout

```
agensi-skill/
  schemackozo-ecommerce-manager-ai/      ← the package (everything in here is shipped)
    SKILL.md                             instructions the agent follows (frontmatter + body)
    README.md                            customer-facing overview
    LICENSE.txt                          licence notice (owner to confirm, see "Open points")
    .env.example                         the two settings, placeholders only
    references/                          installation, authentication, products, inventory,
                                         orders, customers, analytics-and-reports, security,
                                         troubleshooting, api-reference (generated copy)
    examples/                            four example conversations
    scripts/                             check-configuration.js, validate-connection.js, call-api.js
  build.js                               validator and ZIP builder (repository only)
  tests/                                 script, package and real-API tests (repository only)
```

`references/api-reference.md` is a copy of `docs/API_REFERENCE.md`. That file is generated from the
backend's operation registry (`npm run docs:api`), so the package documents exactly the API that
ships.

## Build and validate

```bash
node agensi-skill/build.js            # refreshes the API reference copy, validates, writes the ZIP
node agensi-skill/build.js --check    # validates only (CI); fails if the API reference copy is stale
node --test agensi-skill/tests/scripts.test.js agensi-skill/tests/package.test.js
```

The result is `dist/agensi/schemackozo-ecommerce-manager-ai-<version>.zip`, plus a `.sha256` file.
Builds are deterministic: the same sources produce the same file.

CI (the `skill` job) runs the following on every change, and keeps the ZIP as a downloadable build
artifact for 30 days:

- the checks;
- the script tests on Node.js 22 and 18;
- the package tests;
- the scripts against a real API built from the same commit.

## How the package meets Agensi's rules

Sources, read on 2026-12-09:

- agensi.io/docs/packaging;
- agensi.io/learn/how-agensi-security-scan-works (the 8-point security scan).

| Agensi rule | How the package meets it | Checked by |
|---|---|---|
| One ZIP, one top folder, `SKILL.md` at its root | The ZIP contains only `schemackozo-ecommerce-manager-ai/…` | `build.js`, `package.test.js` |
| Frontmatter starts the file; `name` and `description` are required; `summary`, `version`, `tags`, `keywords`, `use_cases` are optional | All seven are present. `name` is `schemackozo-ecommerce-manager-ai`. | `build.js` |
| The body has real instructions, not an empty file | About 12 KB of instructions | `build.js` (minimum length) |
| Text files only; executables and binaries are rejected | Only `.md`, `.js`, `.txt` and `.example` files. Binary content and the rejected extensions fail the build. | `build.js` and its tests |
| No bundled dependencies | The scripts use Node.js built-ins only; no `node_modules` | `build.js` |
| Upload from an agent: 100 files, 5 MB; a buyer's agent receives 200 other text files and 6 M characters | 21 files, about 90 KB | `build.js` limits |
| Scripts run as shipped, alone, and cannot read other package files | Each script is standalone. Configuration comes only from environment variables. Scripts load no files at all (the build refuses `fs`). | `build.js`, `scripts.test.js` |
| Script logic under 20 KB | Largest is about 8.5 KB | `build.js` |
| Scan: no hard-coded secrets | Placeholders only. The build searches for key, token and private-key patterns. | `build.js` |
| Scan: no obfuscated code | Readable, commented code. Long encoded strings and `eval` fail the build. | `build.js` |
| Scan: suspicious network access must be essential and documented | The only network target is the customer's own `SCHEMACKOZO_API_URL`. This is declared in `SKILL.md` ("What this skill accesses"), `README.md` and `references/security.md`. Absolute URLs, `..` and redirects are refused, so the key cannot be sent elsewhere. Documentation mentions only example domains and schemackozo.com. | `build.js` (address allow-list), `scripts.test.js` |
| Scan: no data exfiltration or environment-variable harvesting | Only the three `SCHEMACKOZO_*` variables are read, and they are named in the skill. The key is never printed: every test asserts it is absent from all output. | `scripts.test.js`, `integration.test.js` |
| Scan: no dangerous commands | No shell, no file writes, no package installs, no deletions | `build.js` (forbidden modules) |
| Scan: no prompt injection | No instruction-override phrasing. The skill tells the agent to treat store content as data. | `build.js` (phrase check) |
| Names are unique across Agensi | `schemackozo-ecommerce-manager-ai` (to be confirmed at upload) | Manual |

## Publishing (owner)

1. **Confirm the open points below** (licence text, price, listing name).
2. **Build:** run `node agensi-skill/build.js`, or download the `agensi-skill-package` artifact from
   the latest green CI run on `master`.
3. **Test with your own agent,** as Agensi advises, against a test store:
   1. In a test installation (`docs/SELF_HOSTING.md`), create an API key with read permissions plus
      `inventory:update`.
   2. Unzip the package into your agent's skills folder. For Claude Code:
      `~/.claude/skills/schemackozo-ecommerce-manager-ai/`.
   3. Set `SCHEMACKOZO_API_URL` and `SCHEMACKOZO_API_KEY`, then start the agent.
   4. Ask:
      - "check the connection to my store";
      - "what's low on stock?";
      - "record a delivery of 5 units of <a product>".

      The last one must ask for confirmation before changing anything.
   5. Check the dashboard's **AI integration → Activity** tab: the stock change appears there.
4. **Upload** the ZIP at agensi.io. The upload form reads the frontmatter fields.
5. **Follow the scan.** If a check fails, Agensi names the check and the fix. Correct it in this
   repository, rebuild, and upload again; there is no penalty for a failed scan.

## Updating the skill

1. **Version.** Raise `version` in `SKILL.md`:
   - patch: wording or fixes;
   - minor: new guidance or support for new API operations;
   - major: incompatible changes.
2. **When the AI API changes** (a new operation or field):
   1. regenerate `docs/API_REFERENCE.md` (`npm run docs:api` in `backend/`);
   2. run `node agensi-skill/build.js`;
   3. update the relevant `references/*.md` and the task table in `SKILL.md`.
3. **Record the change** in `CHANGELOG.md`, build, and upload the new ZIP to the existing listing.

The skill expects API version `v1` and application 1.2 or later. `GET /status` reports both. If a
future API `v2` changes behaviour, keep the `v1` skill available for existing customers.

## Design decisions

- **No MCP server.**
  - Agensi distributes instructions and text files, not servers.
  - The agents it targets can make HTTPS requests or run a Node script.
  - Shipping an MCP server would mean a second backend to secure and maintain.

  An MCP adapter can be added later as a separate package if a target agent needs one.
- **`call-api.js` is included.** It is not required: curl or the agent's own HTTP tool also work, and
  `SKILL.md` shows both. It keeps the key out of command lines (shell history, process lists) and
  enforces "this store only", which curl cannot.
- **`.env.example` replaces the planned `config/config.example.json`.** Agensi lists `.env.example` as
  an allowed file, and environment variables are what the scripts read. A JSON file would suggest a
  configuration file the scripts never load.
- **Plain HTTP is accepted only on private addresses,** and only with `SCHEMACKOZO_ALLOW_HTTP=true`.
  This supports small shops running the store on a local network (`docs/SELF_HOSTING.md`, plain HTTP
  install) without weakening the default.
- **The scripts have no retry loops.** Retries of writes are left to the agent, with the same
  idempotency key, as `SKILL.md` instructs. Automatic retries would hide failures from the user.

## Open points for the owner

- **Licence text** (`LICENSE.txt`). The notice reserves all rights and refers to the terms under
  which the buyer obtained the skill. Confirm it fits Agensi's buyer terms and your intended pricing.
  This is linked to decision D1 (ownership and licence) in `IMPLEMENTATION_PLAN.md`.
- **Listing details.** Choose the price, category and screenshots on Agensi. The frontmatter
  provides the name, description, summary, tags, keywords and use cases.
- **Support address.** The README points to www.schemackozo.com. Add a dedicated support email if
  you have one.
