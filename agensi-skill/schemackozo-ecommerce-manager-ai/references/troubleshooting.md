# Troubleshooting

When a script cannot produce a report, it prints `{"ok": false, "error": {"code": …,
"message": …}}` and exits with code 2. Nothing was analysed, so do not give figures. Explain the
problem and the fix.

| Code | Cause | What to do |
|---|---|---|
| NO_INPUT | no file given (restock needs `--products` and `--sales`) | Run again with the file path(s) |
| FILE_NOT_FOUND, NOT_A_FILE | wrong path, or a folder | Check the path the user gave |
| EMPTY_FILE, NO_ROWS | the file is empty or has only a header | Ask for a complete export |
| FILE_TOO_LARGE, TOO_MANY_ROWS | over 20 MB or 200,000 rows | Ask for a shorter export, for example one month or one quarter at a time |
| NOT_TEXT | a spreadsheet (.xlsx), a ZIP or another binary file | Ask the user to save it as CSV (File → Save as → CSV UTF-8) |
| BAD_CSV | no header line, or a quote that is never closed | Ask for a fresh export; check the first line holds column names |
| BAD_JSON | not valid JSON, or not a list of records | Ask for a CSV export instead, or a JSON array |
| NO_PRODUCT_COLUMNS | no SKU or name column (restock: no stock column either) | Show `details.columns`; ask which column holds what, or to rename it (see `data-formats.md`) |
| NO_DATE_COLUMN | no order date column | Same: ask which column holds the order date |
| NO_AMOUNT_COLUMNS | no order total and no quantity + price columns | Ask for an export with totals or order lines |
| NO_STATUS_COLUMN | review-orders.js needs order statuses | Ask for an export with the status column |
| AMBIGUOUS_DATES | dates like 03/04/2026 could be day-first or month-first | Ask the user, then pass `--date-format DMY` or `MDY` |
| MIXED_DATE_FORMATS | some dates are day-first and others month-first | Ask the user to check the export; dates cannot be trusted as they are |
| NO_VALID_ROWS | every row was rejected | Show `details.rejectedRows.examples`; usually a wrong date or number format |
| UNKNOWN_OPTION, MISSING_VALUE, BAD_OPTION | an option was mistyped | Fix the command (see `capabilities.md`); dates are always YYYY-MM-DD |
| INTERNAL_ERROR | an unexpected fault in the script | Say the analysis failed and nothing was changed; do not compute the figures another way without saying so |

## Results that look wrong

- **Totals much too high or too low:** check `warnings` for ambiguous numbers. A French export
  with `12,50` prices may need `--decimal-mark ,`. Also check `--decimals`: XAF and XOF have none.
- **Revenue differs from the shop's own report:** say which orders were left out (cancelled and
  refunded by default) and that the order totals are used as exported. The shop's report may
  exclude tax or shipping.
- **A product is missing from a ranking:** it may be inactive, have no sales in the period, or
  have a SKU written differently in the two files (see `salesNotInCatalogue`).
- **"Last 30 days" ends before today:** without `--as-of`, the scripts end periods on the latest
  date in the file. Pass today's date with `--as-of`, and tell the user the file may be old.
- **Duplicate lines:** `source.issues.duplicateLines` counts exact copies. Ask whether the export
  repeated them; if so, rerun with `--dedupe-lines`.
