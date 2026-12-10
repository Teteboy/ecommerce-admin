# Ownership and licensing report

Prepared on 2026-12-10 for the Agensi readiness review. This is a factual record of what the
repository shows. It is not legal advice, and it does not transfer or assign any right.

## 1. Ownership declaration

**Declared owner:** TAMA EUGENE LEGRAND, CEO of SCHEMACKOZO. He declared this as the project
owner in the instructions for this review (2026-12-10).

**Owner's statement on Hongfa (2026-12-10):** the "Hongfa Admin" / Hongfa Factory Germany GmbH
branding in the original code "was written there just for testing purpose". The application was
not built for, commissioned by or delivered to that company.

This report records both the declaration and the statement as the owner made them. The repository
contains no document from Hongfa Factory Germany GmbH, for or against.

## 2. Evidence in the repository

| Item | What it shows |
|---|---|
| First commit `ae50140e`, 2025-11-13, author "Teteboy" | The whole original application, branded **"Hongfa Admin" / "Hongfa E-Commerce Admin Dashboard" for Hongfa Factory Germany GmbH** |
| Commit `10c23d2f`, 2025-12-19, author "Tama Eugene Legrand" | README update |
| Commits from 2026-12-09 on | Stages 1 to 7b and this review. Commits are authored "Claude" (early stages) or "Teteboy" / "Tama Eugene Legrand" (squash merges). The work was produced with an AI assistant at the owner's direction |
| Original licence fields | Backend `package.json`: `"license": "ISC"`, while the original README said "proprietary software" (contradictory; recorded as REPO-07 in `REPOSITORY_AUDIT.md`) |
| Current licence fields | Backend `package.json`: `"author": "SCHEMACKOZO"`, `"license": "UNLICENSED"`; README: "© SCHEMACKOZO. Licensing terms for distribution are being finalised" |
| Hongfa references kept for history | `docs/REPOSITORY_AUDIT.md`, `docs/EXISTING_FEATURES.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/SECURITY_AUDIT.md`. No Hongfa branding remains in the application or in the skill |
| Removed assets | The original login photo, of unknown origin, was removed during the redesign. The SCHEMACKOZO logo was supplied by the owner |

The historical attribution has been kept on purpose. Removing it would hide where the code came
from; it would not change who owns it.

## 3. What this means for each product

### The Agensi skill, standalone edition (v2.0.1): what is submitted

- Its contents were **written new, from scratch, for this edition** on 2026-12-10 (version 2.0.0,
  then 2.0.1 the same day): SKILL.md, the five scripts, the references, the fictional sample
  data, the README, the changelog and the licence.
- It contains **no code, text or data from the original Hongfa application**, and it does not
  need the application to work.
- It bundles **no third-party code**. The scripts use only Node.js built-in modules.
- Its `LICENSE.txt` covers only the skill package. It says explicitly that it grants no right to,
  or ownership of, any application.

**No Hongfa-related blocker applies to this package.** One item remains for the owner to confirm:
by listing, the creator warrants to Agensi (Terms of Service last updated 3 December 2026) that they are the original author or hold all
necessary distribution rights (Agensi Terms 6.3). The package was produced with an AI assistant
at the owner's direction. The owner should be satisfied that this meets the warranty in their
jurisdiction. This report does not decide that question.

### The connector edition (not submitted)

It depends on the SCHEMACKOZO E-Commerce Manager application. Following the owner's statement
(§1), the only open question for it is the Agensi policy question in the readiness report.

### The self-hosted application (Product A)

**Hongfa question, resolved by owner statement (decision D1 in `IMPLEMENTATION_PLAN.md`):** the
owner states that the Hongfa branding was test content only, and that Hongfa never had rights in
the code. With that statement, no third-party ownership claim is known.

As good practice, keep a dated, signed note of this statement with the company records. It
records the facts in case anyone ever asks, and it does not create or transfer any right.

Two items remain open before the application is sold. They are commercial packaging, not
ownership questions:

- the application's licence (§5, item 3);
- the third-party notices (§5, item 4).

## 4. Third-party components

All production dependencies have permissive licences. These were counted from the installed
`package.json` files of the production dependency trees on 2026-12-10.

| Package tree | Licences (number of packages) |
|---|---|
| backend | MIT 138, ISC 5, BSD-3-Clause 2, BSD-2-Clause 1, Apache-2.0 1 |
| admin-dashboard | MIT 68, OFL-1.1 2, Apache-2.0 2, ISC 1, BSD-3-Clause 1, BSD-2-Clause 1 |

The packages that are not MIT are:

- **backend:**
  - BSD: `buffer-equal-constant-time`, `dotenv`, `qs`;
  - Apache-2.0: `ecdsa-sig-formatter`;
  - ISC: `inherits`, `pg-int8`, `semver`, `setprototypeof`, `split2`.
- **dashboard:**
  - OFL-1.1: `@fontsource/ibm-plex-sans` and `@fontsource/ibm-plex-mono`, the self-hosted IBM
    Plex fonts;
  - Apache-2.0: `@mdi/font` (Material Design Icons) and `typescript` (build only);
  - BSD: `entities`, `source-map-js`;
  - ISC: `picocolors`.

Obligations:

- **The skill:** none. No third-party material is included.
- **The application (Product A), when distributed:**
  - MIT, BSD, ISC and Apache-2.0 require their copyright and licence notices to be included.
    Apache-2.0 also requires its NOTICE file, where one exists.
  - OFL-1.1 allows the fonts to be bundled, but not sold on their own.
  - A `THIRD_PARTY_NOTICES` file must be generated and shipped with the images and the source
    package. This is planned for Stage 8 (commercial packaging).

Docker base images are fetched by the buyer when building: `node:22-alpine`,
`nginxinc/nginx-unprivileged`, `postgres:16-alpine`, `caddy`. They are not redistributed by
SCHEMACKOZO, but their licences should be listed in the same notices file.

## 5. Actions required before commercial distribution

| # | Action | Needed for | Owner |
|---|---|---|---|
| 1 | Confirm you are satisfied that you can give the Agensi authorship and rights warranty (Terms 6.3) for the AI-assisted skill content | Skill listing | Tama Eugene Legrand |
| 2 | ~~Written evidence of rights in the original code~~ Resolved by the owner's statement that the Hongfa branding was test content. Optional: keep a dated, signed note with company records | — | Tama Eugene Legrand |
| 3 | Choose the application's licence (proprietary EULA or other) and replace `UNLICENSED` / "being finalised" | Application | Tama Eugene Legrand |
| 4 | Generate and ship `THIRD_PARTY_NOTICES` | Application | Stage 8 |
| 5 | Check that the name "SCHEMACKOZO E-Commerce Manager AI" is free on Agensi; the listing form refuses duplicates | Skill listing | Tama Eugene Legrand |
