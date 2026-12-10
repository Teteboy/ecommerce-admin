# Example: sales questions

The figures below are illustrative. In a real session every number comes from the API.

---

**User:** How did November go compared with October?

The store time zone is Africa/Douala (from `GET /status`).

**Agent's call:** `GET /analytics/revenue?startDate=2026-11-01&endDate=2026-11-30`. The previous
period is the 30 days just before, 2–31 October.

**Agent:**

> November 2026 (1–30 Nov, store time):
>
> - Revenue 4 860 000 XAF, **+12.4 %** compared with 2–31 Oct (4 324 000 XAF)
> - 312 paid orders, +8.0 %
> - Average order 15 577 XAF, +4.1 %
>
> Two orders in EUR are not included in these totals (shown separately, never converted). The
> comparison period is the 30 days just before, so it starts on 2 October rather than 1 October.

The agent explains the comparison window because the API compares with a period of equal length.
For an exact calendar month, the agent could call the API twice, once per month, and compare the
two answers itself.

---

**User:** What sold best?

**Agent's call:** `GET /analytics/top-products?startDate=2026-11-01&endDate=2026-11-30&limit=5`

**Agent:**

> Best sellers by revenue in November:
>
> 1. Premium Rice 5 kg: 610 units, 2 745 000 XAF
> 2. Palm oil 1 L: 402 units, 723 600 XAF
> 3. …
>
> Do you want this as a CSV file (product-performance report)?

---

**User:** And last week compared to the week before?

The previous week had no sales (the store opened recently).

**Agent:**

> Last week (30 Nov – 6 Dec): 1 250 000 XAF from 84 orders. The week before had no sales, so
> there is no meaningful percentage change.

---

## Points to notice

- The agent names the dates, the time zone and the currency every time.
- It does not add amounts in different currencies; it mentions what was excluded.
- A `null` percentage is explained in words, never shown as 0 % or ∞.
- It offers the full report instead of pasting long tables.
