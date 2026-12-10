# SCHEMACKOZO E-Commerce Manager AI

An agent skill by SCHEMACKOZO that turns your shop's product and order exports into clear
answers: what is running out, what to reorder and how much, what sold, how this month compares
with last month, which orders are waiting, and what is wrong in your catalogue.

## What you need

- An AI agent that can run Node.js 18 or later (most coding and desktop agents can).
- Your own exports, as CSV or JSON: a product list (with stock) and/or an order list. Any shop
  system, point of sale or spreadsheet works. Column names in English or French are recognised.

You need no account, API key, subscription or other software. The skill reads only the files you
give it, never connects to a website, and never changes anything in your shop.

## What you can ask

- "Show me all products that are running out of stock."
- "Help me identify products that need restocking, and how many to order."
- "Analyze my sales for the last 30 days."
- "Which products generated the highest revenue in November?"
- "Compare this month's sales with last month."
- "Give me a summary of pending orders."
- "Find inconsistencies in my product catalogue."
- "Generate a business performance report."

Every figure is computed from your file by the scripts in `scripts/`. The agent states the period,
the assumptions and any data problems it found. Recommendations are labelled as such.

## Try it

`examples/sample-products.csv` and `examples/sample-orders.csv` describe a fictional shop selling
in XAF. Some mistakes are planted in them on purpose so the checks have something to find: a
duplicate SKU, a price below cost, a negative stock, an invalid price and a duplicated order line.
Ask your agent to analyse them before using your own data.

## Contents

| Path | Purpose |
|---|---|
| `SKILL.md` | Instructions for the agent |
| `scripts/` | Five read-only analysis scripts (Node.js, no dependencies) |
| `references/` | Capabilities, data formats, examples, security, troubleshooting |
| `examples/` | Sample product and order exports (fictional data) |
| `CHANGELOG.md` | Version history |
| `LICENSE.txt` | Terms of use |

## Limits

- The skill analyses exports; it does not update stock, orders, payments or products.
- Figures are as recent as your export.
- Restock suggestions use recent average sales and do not model seasonality, promotions or
  supplier minimums.
- Currencies are reported separately, never converted.
- Not accounting or tax advice.
