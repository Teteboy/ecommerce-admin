# Capabilities

Every capability works on files the user provides. Nothing here connects to a store or changes
one. All scripts need Node.js 18 or later, use only Node's built-in modules, read only the files
named on their command line, and print one JSON object.

Common output fields:

| Field | Meaning |
|---|---|
| `ok` | `true` when the report was produced; `false` with `error.code` and `error.message` otherwise |
| `source` | the file read, its format, row count and which column was used for which field (`columns`) |
| `rejectedRows` | rows that could not be read: `count`, the first 25 `examples` (line and reason) |
| `assumptions` | choices that shape the result: tell the user the ones that matter |
| `warnings` | things the user should check |
| `source.issues` | (order files) counts of data issues, explained in `data-formats.md` |

Options shared by the order scripts: `--decimals 0|1|2|3` (default 2), `--currency CODE`,
`--decimal-mark ,` or `.` (default auto), `--date-format DMY|MDY`, `--as-of YYYY-MM-DD`,
`--include-cancelled`, `--dedupe-lines`.

## analyze-catalogue.js: catalogue and stock check

Needs a **product export**.

```
node analyze-catalogue.js products.csv [--low-stock 5] [--min-margin 10] [--decimals 2]
     [--currency XAF] [--decimal-mark ,|.] [--top 20]
```

| Output | What it answers |
|---|---|
| `summary` | products, active and inactive, categories, how many are out of stock or low, problems by severity |
| `outOfStock` | active products with 0 in stock |
| `lowStock` | active products at or below their alert level (`low_stock_threshold`, else `--low-stock`), most urgent first |
| `stockValue` | per currency: units in stock, value at selling price and at cost, units without a price or cost |
| `margins` | average margin and the lowest margins, when costs are given |
| `productsPerCategory` | product count per category |
| `problems`, `problemCounts` | catalogue errors and warnings by product and line: see `data-formats.md` |

## analyze-sales.js: sales report for one period

Needs an **order export**. Product rankings and units need one row per order line.

```
node analyze-sales.js orders.csv [--last 30 | --from YYYY-MM-DD --to YYYY-MM-DD]
     [--group day|week|month] [--top 10] [shared options]
```

| Output (`period`) | What it answers |
|---|---|
| `totals` | per currency: orders, revenue, average order value, units |
| `customers` | distinct customers who ordered in the period |
| `topProductsByRevenue`, `topProductsByUnits` | best sellers, with units, revenue and the number of orders |
| `revenueOverTime` | revenue per day, ISO week (Monday start) or month |
| `ordersInPeriod` | all orders dated in the period, including those not counted as revenue |

Without `--from`/`--to`/`--last`, the period is the whole file.

## compare-periods.js: two periods side by side

Needs an **order export**.

```
node compare-periods.js orders.csv --period YYYY-MM-DD:YYYY-MM-DD
     [--against previous | YYYY-MM-DD:YYYY-MM-DD] [--top 10] [shared options]
node compare-periods.js orders.csv --last 30        # against the 30 days before
```

| Output | What it answers |
|---|---|
| `period`, `against` | dates, number of days, and totals per currency, including revenue per day |
| `change` | change in revenue, revenue per day, orders, average order value and units, in value and percent |
| `products.rose`, `products.fell` | products whose revenue rose or fell most |
| `products.newlySold`, `products.notSoldAnymore` | products sold in only one of the two periods |

For "this month vs last month" mid-month, compare `--period <1st of this month>:<today>` with
`--against <1st of last month>:<last day of last month>` and point to the per-day figures. Or
compare the same number of days of last month, if the user prefers.

## review-orders.js: open orders and order data quality

Needs an **order export** with a status column.

```
node review-orders.js orders.csv [--older-than 3] [--from YYYY-MM-DD --to YYYY-MM-DD] [--top 20] [shared options]
```

| Output | What it answers |
|---|---|
| `openOrders` | pending and processing orders: count, value per currency, oldest first, with their age in days |
| `waitingTooLong` | open orders older than `--older-than` days (default 3) |
| `period.byStatus`, `period.byPaymentStatus` | order counts per status and per payment status |
| `dataQuality` | rejected rows, duplicated rows and lines, conflicting rows, totals that differ from lines, orders without a customer or with no value, unrecognised statuses |

Payment statuses are reported as exported. This skill never changes them.

## plan-restock.js: what to reorder and how much

Needs a **product export** (stock) **and an order export** (sales).

```
node plan-restock.js --products products.csv --sales orders.csv [--days 30] [--lead-days 7]
     [--cover-days 30] [--low-stock 5] [--top 50] [shared options]
```

For each active product:

- `unitsPerDay`: units sold over the last `--days` days, divided by `--days`;
- `daysOfStockLeft`: days until stock reaches 0 at that pace;
- `status`: `OUT_OF_STOCK`, `RUNS_OUT_BEFORE_DELIVERY`, `BELOW_ALERT_LEVEL`, `REORDER_SOON`,
  `OK` or `NO_RECENT_SALES`, most urgent first;
- `suggestedOrderQuantity`: enough for the delivery time plus `--cover-days` of sales, and at
  least the alert level + 1, minus current stock;
- `estimatedCost`: when a cost is given.

`summary` counts products per status and adds up the estimated cost. A lead time
(`lead_time_days`) or alert level in the product file overrides the option for that product.
`salesNotInCatalogue` lists products that sold but are missing from the product file. These are
suggestions: no purchase order is placed.

## What this skill does not do

| Request | Answer |
|---|---|
| Change stock, prices or product details | Not possible: offer a list of proposed changes to apply in their system |
| Create, cancel or change orders or order statuses | Not possible: offer the list of orders concerned |
| Accept payments, refund, change payment status | Not possible |
| Create users, manage passwords or API keys | Not possible, and no credentials are needed |
| Connect to a website, shop system or database | Not possible: ask for an export instead |
| Convert or add up different currencies | Not done: totals stay per currency |
| Forecast seasonality or promotions; tax or accounting advice | Not done: mention as a limitation |
