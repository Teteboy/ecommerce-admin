# Data formats

## Files

- **CSV** with a header line. Comma, semicolon or tab separated (detected from the header).
  Quoted values may contain separators and line breaks. UTF-8, with or without a byte order mark;
  Latin-1 (older Windows exports) is read too, with a warning.
- **JSON**: an array of objects, or an object holding one array of objects (for example
  `{"products": [...]}`).
- Spreadsheets (.xlsx, .ods) must be saved as CSV first. At most 20 MB and 200,000 rows per file.

Column names are matched without case, accents, spaces or punctuation, so `Prix d'achat`,
`prix_achat` and `PRIX ACHAT` are the same. Names are tried in the order listed, so the most
specific one wins (for example `Lineitem name` before `Name`). Common export layouts are
recognised as they are: Shopify (products and orders), WooCommerce, and French spreadsheets. `source.columns` in each output shows which column was
used for which field, and `ignoredColumns` lists the rest. If an important column was not found,
ask the user which column holds it, or ask them to rename it.

## Product export

| Field | Accepted column names |
|---|---|
| SKU | sku, variant_sku, reference, ref, product_code, item_code, code, code_article, article, handle |
| Name | name, product_name, title, product, nom, nom_du_produit, produit, designation, libelle |
| Price | price, variant_price, regular_price, unit_price, selling_price, sale_price, prix, prix_de_vente, prix_unitaire, pu |
| Cost | cost, cost_per_item, cost_price, unit_cost, purchase_price, buying_price, cout, prix_d_achat, prix_achat, cout_unitaire |
| Stock | stock, stock_quantity, variant_inventory_qty, inventory_quantity, quantity_on_hand, on_hand, available, quantity, qty, inventory, quantite, qte, stock_disponible |
| Alert level | low_stock_threshold, reorder_level, reorder_point, min_stock, minimum_stock, alert_level, seuil, seuil_d_alerte, stock_minimum |
| Lead time, days (restock only) | lead_time, lead_time_days, lead_days, delai, delai_livraison, delai_d_approvisionnement |
| Category | category, categories, product_category, product_type, type, category_name, categorie, famille, rayon |
| Status | status, state, active, is_active, statut, etat, actif |
| Currency | currency, devise, monnaie |

A product needs a SKU or a name. Status values `inactive`, `archived`, `draft`, `disabled`,
`false`, `0`, `no` and their French forms (`inactif`, `archivé`, `brouillon`, `non`, `désactivé`)
mean the product is not sold. Inactive products are left out of stock alerts and restocking.

## Order export

One row per order, or one row per order line (the order number repeated on each line).

| Field | Accepted column names |
|---|---|
| Order number | order_number, order_id, order, order_no, numero_de_commande, numero_commande, n_de_commande, n_commande, no_commande, commande, invoice, invoice_number, facture, numero_facture |
| Date (required) | order_date, date, created_at, created, date_paid, paid_at, date_de_commande, date_commande, date_facture |
| Status | order_status, status, fulfillment_status, statut, statut_commande, etat |
| Payment status | payment_status, financial_status, statut_paiement, etat_paiement, paiement |
| Customer | customer_email, email, billing_email, customer, customer_name, client, email_client, nom_client |
| SKU | sku, lineitem_sku, item_sku, variant_sku, product_code, reference, ref, code_article, code |
| Product | product_name, lineitem_name, item_name, product, item, name, produit, nom_du_produit, article, designation, libelle |
| Quantity | quantity, lineitem_quantity, item_quantity, qty, quantite, qte, units |
| Unit price | unit_price, lineitem_price, item_price, item_cost, price, prix_unitaire, prix, pu |
| Line total | line_total, line_amount, item_total, subtotal_line, montant_ligne, total_ligne |
| Order total | order_total, order_total_amount, total, total_amount, grand_total, amount, montant_total, total_ttc, montant |
| Currency | currency, order_currency, devise, monnaie |

An order needs a date, and either an order total or line amounts (quantity with unit price or
line total). Without an order number, each row is a separate order. In a Shopify export, the
order number is the `Name` column next to `Lineitem name`. The order value is the order total
when present, otherwise the sum of its lines. Later lines of an order may leave the status,
currency and total blank: blank means "same as the first line".

Statuses are grouped as follows (English and French forms):

| Group | Values |
|---|---|
| pending | pending, new, on hold, awaiting payment, en attente, nouveau |
| processing | processing, confirmed, preparing, unfulfilled, partially fulfilled, en cours, confirmé, en préparation |
| shipped | shipped, dispatched, out for delivery, expédié, en livraison |
| delivered | delivered, completed, complete, fulfilled, livré, terminé |
| cancelled | cancelled, canceled, failed, void, annulé, échoué |
| refunded | refunded, returned, remboursé, retourné |

Open orders are `pending` and `processing`. An order whose **payment status** is refunded or
voided is treated as `refunded`, whatever its order status. `cancelled` and `refunded` orders are
not counted as revenue or sales unless `--include-cancelled` is given. Other values are kept as written and
listed as unrecognised: ask the user what they mean.

## Numbers

Accepted: `1500`, `1 500`, `1,500.50`, `1.500,50`, `12,5`, `FCFA 2 000`, `2000 XAF`, and
negatives written `-30` or `(30)`. Empty values, `-` and `n/a` count as missing.

`1,500` and `1.500` can be read two ways. By default, `,` followed by exactly three digits is read
as a thousands separator, and `.` as a decimal mark. The output warns when this happened. If the
file uses a comma as its decimal mark (common in French exports), pass `--decimal-mark ,`.

Money is added up in whole minor units (for example cents), so totals are exact for the chosen
`--decimals`.

## Dates

`2026-11-30`, `2026/11/30` and `2026-11-30T14:05:00` work as they are. For `30/11/2026` and
`11/30/2026`, day-first or month-first order is detected when a day above 12 appears. Otherwise
the script stops with `AMBIGUOUS_DATES`: ask the user, then pass `--date-format DMY` or `MDY`.
Times of day and time zones are ignored; the date is used as written.

## Catalogue problem codes (analyze-catalogue.js)

| Code | Severity | Meaning |
|---|---|---|
| DUPLICATE_SKU | error | the same SKU is on several rows |
| MISSING_NAME | error | the product has no name |
| INVALID_PRICE, MISSING_PRICE, NEGATIVE_PRICE | error | the price is not a number, is empty, or is below 0 |
| PRICE_BELOW_COST | error | selling price lower than cost |
| NEGATIVE_STOCK | error | stock below 0, usually a counting or sync error |
| INVALID_STOCK | error | stock is not a number |
| NEGATIVE_COST | error | cost below 0 |
| ZERO_PRICE | warning | an active product priced at 0 |
| LOW_MARGIN | warning | margin below `--min-margin` percent (default 10) |
| MISSING_SKU, MISSING_STOCK, FRACTIONAL_STOCK | warning | no SKU; no stock figure; stock with decimals |
| INVALID_COST, INVALID_ALERT_LEVEL | warning | value is not a number |
| EXTRA_CELLS | warning | the row has more cells than the header: probably an unquoted separator |
| DUPLICATE_NAME | info | several products share a name: check whether they are the same product |
| MISSING_CATEGORY | info | the product has no category |
| INACTIVE_WITH_STOCK | info | stock is held for a product marked inactive or archived |

## Order data issues (`source.issues` and `dataQuality`)

| Issue | Meaning | What to tell the user |
|---|---|---|
| duplicateOrders | in a one-row-per-order file, an order number appears again | Only the first row was counted; check the export |
| conflicts | rows of one order disagree on date, status, currency or total | The first row's values were used |
| duplicateLines | a line is an exact copy of another line of the same order | It was counted. If the export repeated it, rerun with `--dedupe-lines` |
| duplicateLinesDropped | copies removed because `--dedupe-lines` was given | Say how many lines were removed |
| totalMismatch | the order total differs from the sum of its lines | Often shipping, tax or a discount; the order total was used |
| ambiguous | values like `1,500` that can be read two ways | See Numbers above |
| noOrderNumberColumn | no order number column | Each row was treated as one order |
| severalCurrencies | more than one currency in the file | Totals are given per currency |
