# Changelog

## 2.0.0 — 2026-12-10

First published version.

- Five read-only analysis scripts:
  - `analyze-catalogue.js`: stock alerts, stock value, margins and catalogue errors;
  - `analyze-sales.js`: revenue, average order value, best sellers and revenue over time;
  - `compare-periods.js`: two periods, with product-level gains and falls;
  - `review-orders.js`: open orders, orders waiting too long, status mix and data quality;
  - `plan-restock.js`: days of stock left and suggested reorder quantities.
- CSV (comma, semicolon or tab) and JSON exports, with column names in English or French.
  Thousands separators, decimal commas and currency text are handled, and ambiguous numbers and
  dates are flagged rather than guessed.
- Money is added up in whole minor units; currencies are never mixed.
- Duplicated rows and lines, conflicting rows and totals that differ from their lines are
  reported rather than hidden.
- No network access, no environment variables, no file writes and no changes to any store.

Earlier 1.x builds were internal and never published.
