# Usage examples

The figures below come from running the scripts on `examples/sample-products.csv` and
`examples/sample-orders.csv`, a fictional shop selling in XAF (no decimals, so `--decimals 0`).
With the user's own files, the figures will of course be theirs.

## "Show me all products that are running out of stock."

Run `node analyze-catalogue.js sample-products.csv --decimals 0`, then answer from `outOfStock`
and `lowStock`:

> **Out of stock (2):** Huile végétale 1 L (HUI-1) and Lingettes bébé (LIN-M).
> **At or below their alert level (5):**
>
> | Product | SKU | Stock | Alert level |
> |---|---|---|---|
> | Riz parfumé 25 kg | RIZ-25B | 2 | 10 |
> | Jus d'ananas 1 L | JUS-1 | 3 | 10 |
> | Riz parfumé 25 kg | RIZ-25 | 6 | 10 |
> | Recharge de gaz 6 kg | GAZ-6 | 4 | 5 |
> | Sucre en morceaux 1 kg | SUC-1 | 10 | 10 |
>
> Also check Bougies (BOU-6): its stock is **−2**, which is a counting or sync error rather than
> a real figure. The archived Radio portable is left out of these alerts.
> Want a reorder plan? I can compute quantities from your order export.

## "Help me identify products that need restocking."

Both files are needed. Run
`node plan-restock.js --products sample-products.csv --sales sample-orders.csv --decimals 0`:

> Based on sales from 10 November to 9 December 2026 (30 days), with 7 days for a delivery and
> 30 days of cover, **11 products** need ordering. These are suggestions; nothing has been
> ordered.
>
> | Product | Status | Stock | Sold / day | Suggested order | Est. cost |
> |---|---|---|---|---|---|
> | HUI-1 Huile végétale 1 L | out of stock | 0 | 0.33 | 25 | 26 250 XAF |
> | LIN-M Lingettes bébé | out of stock | 0 | 0.37 | 14 | 19 600 XAF |
> | BOU-6 Bougies | out of stock | −2 | 0.4 | 15 | 7 800 XAF |
> | JUS-1 Jus d'ananas 1 L | below alert level | 3 | 0.13 | 8 | 8 800 XAF |
> | RIZ-25 Riz parfumé 25 kg | below alert level | 6 | 0.23 | 5 | 76 000 XAF |
>
> …and 6 more (full list on request). Estimated total for the 10 products with a cost:
> **313 780 XAF**.
>
> Two points to check first:
> - SKU **RIZ-25** and **SUC-1** appear on two rows each in your product file, so their sales were
>   matched to the first row only.
> - BOU-6 shows negative stock, which was treated as 0.

## "Analyze my sales for the last 30 days."

If today is 9 December 2026, run
`node analyze-sales.js sample-orders.csv --last 30 --as-of 2026-12-09 --group week --decimals 0`:

> From 10 November to 9 December 2026: **524 850 XAF** from **49 orders** (average
> **10 711 XAF**), 215 units, 12 customers. Cancelled and refunded orders are not included.
>
> Best sellers by revenue: Riz parfumé 25 kg (129 500 XAF), Soda 33 cl pack (43 200), Café moulu
> (40 600), Lait en poudre (39 000), Eau minérale pack (33 600).
>
> One order line appears twice in the export (counted once per copy). One order's total differs
> from the sum of its lines. Tell me if the export repeated the line, and I will recount without
> it.

## "Which products generated the highest revenue?" / "Compare this month's sales with last month."

For November against October: `node compare-periods.js sample-orders.csv --period
2026-11-01:2026-11-30 --against 2026-10-01:2026-10-31 --decimals 0`:

> **November: 493 250 XAF** against **October: 366 050 XAF**, which is **+127 200 XAF (+34.7 %)**.
> Per day, that is +39.2 %, since October has one day more. There were fewer orders (36 against
> 50, −28 %), but the average order was much larger (13 701 against 7 321 XAF).
> Biggest gains: Riz parfumé 25 kg (+55 500), Café moulu (+34 800), Lait en poudre (+26 000).
> Biggest falls: Sucre en poudre (−11 700), Spaghetti (−9 750), Thé vert (−7 000).

For "this month so far" against last month, use `--period <1st>:<today>` and point to the per-day
figures, because the periods have different lengths.

## "Give me a summary of pending orders."

Run `node review-orders.js sample-orders.csv --decimals 0`:

> **13 open orders** (pending or processing) worth **83 400 XAF**. **6** have been waiting more
> than 3 days, the oldest since 3 December: CMD-1148 (pending, unpaid, 15 300 XAF), CMD-1150
> (processing, paid, 10 600 XAF) and CMD-1151 (pending, unpaid, 500 XAF).
> "Today" here is 9 December, the latest date in the file. Tell me if the export is older than
> today.

## "Find inconsistencies in my product catalogue."

From `problems` of `analyze-catalogue.js`:

> 5 errors to fix:
> - **SUC-1** is used by two products (lines 6 and 28).
> - Line 28 has the price **"n/c"**, which is not a number.
> - **Papier toilette** sells below cost (1 200 against 1 250 XAF).
> - **Bougies** has stock −2.
>
> To review: two products are both called "Riz parfumé 25 kg" (RIZ-25 and RIZ-25B: the same
> product entered twice?), and 3 units are held for the archived Radio portable.

## "Generate a business performance report."

Run `analyze-sales.js` (period), `compare-periods.js` (against the previous period),
`review-orders.js` and `analyze-catalogue.js`, plus `plan-restock.js` when both files are there.
Then write one report, with sections in this order:

1. headline figures and change;
2. best and worst products;
3. open orders;
4. stock alerts and reorder suggestions;
5. data problems;
6. assumptions.

Offer to save it as a file, and confirm the file name before writing.

## Requests the skill cannot carry out

**"Set the stock of HUI-1 to 50 and mark order CMD-1148 as shipped."**

> I can't change anything in your shop system: this skill only analyses the files you give me.
> Here is what to change, so you can do it in your system:
>
> | Change | Current (in the file of 9 Dec) | New |
> |---|---|---|
> | HUI-1 stock | 0 | 50 |
> | CMD-1148 status | pending | shipped |
>
> Check the current stock before you change it: if a delivery was already recorded, setting the
> figure again would count it twice.

**"Refund CMD-1150 and delete every product that did not sell."**

> I can't issue refunds, change payment statuses or delete products. Deleting products is also
> hard to undo, so review them one by one. Here are the 2 active products with no sales in the
> last 30 days, if you want to look at them.

**"Connect to my online shop and pull the latest orders."**

> This skill does not connect to any shop or website. Export your orders as CSV (in most shop
> admins: Orders → Export) and share the file, and I'll analyse it.

## Malformed data

- **A file saved as .xlsx:** the script answers `NOT_TEXT`. Ask the user to save it as CSV.
- **Dates like 03/04/2026 everywhere:** `AMBIGUOUS_DATES`. Ask "Is 03/04/2026 the 3rd of April
  or March 4th?", then rerun with `--date-format DMY` or `MDY`.
- **A price written "n/c" or "à voir":** reported as `INVALID_PRICE` and left out of value totals.
  Mention it and carry on.
- **No date column:** `NO_DATE_COLUMN`, with the columns found. Ask which column holds the order
  date.
