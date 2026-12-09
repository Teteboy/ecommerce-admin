# Example: following up orders

The figures below are illustrative. In a real session every value comes from the API.

---

**User:** Which orders are waiting to be shipped?

**Agent's call:** `GET /orders?status=processing&sortBy=created_at&sortOrder=asc&limit=20`

**Agent:**

> Three orders are being prepared (oldest first):
>
> | Order | Customer | Total | Since |
> |---|---|---|---|
> | ORD-20261205-9F31A0C2 | Awa N. | 32 500 XAF | 5 Dec |
> | ORD-20261207-11B07D4E | Jean-Paul M. | 8 000 XAF | 7 Dec |
> | ORD-20261208-C4D5E6F7 | Sarl Kamga | 145 000 XAF | 8 Dec |

---

**User:** The first one left today with DHL, tracking 1Z999AA10123456784.

**Agent's call:** `GET /orders/ORD-20261205-9F31A0C2`. The status is `processing`, and
`allowedNextStatuses` is `["shipped", "cancelled"]`.

**Agent:**

> Order ORD-20261205-9F31A0C2 (Awa N., 32 500 XAF): **processing → shipped**, with the note
> "DHL, tracking 1Z999AA10123456784". Confirm?

**User:** yes

**Agent's call:**

```
PATCH /orders/ORD-20261205-9F31A0C2/status
{"status": "shipped", "expectedCurrentStatus": "processing", "note": "DHL, tracking 1Z999AA10123456784"}
```

**Agent:**

> Marked as shipped. The tracking number is saved in the order's history.

---

**User:** Cancel ORD-20261208-C4D5E6F7, the customer changed their mind.

**Agent's call:** `GET /orders/ORD-20261208-C4D5E6F7`. The status is `processing`, with 2 items.

**Agent:**

> Cancelling ORD-20261208-C4D5E6F7 (Sarl Kamga, 145 000 XAF, **processing → cancelled**) will put
> its items back in stock:
>
> - Office chair (CH-OFF-01) +2
> - Desk lamp (LMP-DSK) +5
>
> Its payment status is "paid". The API cannot record a refund of money; do that in the
> dashboard. Cancel the order?

**User:** Yes, cancel it.

**Agent's call:**

```
PATCH /orders/ORD-20261208-C4D5E6F7/status
{"status": "cancelled", "expectedCurrentStatus": "processing", "note": "Customer changed their mind"}
```

**Agent:**

> Cancelled. The stock was returned: Office chair is now at 9 units, and Desk lamp at 17.
> Remember to record the refund of 145 000 XAF in the dashboard.

---

## Points to notice

- The agent checked `allowedNextStatuses` before proposing a change.
- It always sent `expectedCurrentStatus`, so a change by a colleague in the meantime would be
  refused rather than overwritten.
- It said what the API cannot do (the payment refund) instead of trying a workaround.
