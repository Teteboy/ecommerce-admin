# AI integration

The AI integration lets an AI agent (for example one using the SCHEMACKOZO E-Commerce Manager AI
skill) manage **your own** installation through an authenticated API. Nothing passes through a
SCHEMACKOZO server: the agent talks directly to your application, and every answer is real data
from your database.

- Reference for every operation: [API_REFERENCE.md](API_REFERENCE.md)
- Machine-readable: `GET /api/v1/ai/openapi.json`
- Security model: [API_SECURITY.md](API_SECURITY.md)

## 1. Prerequisites

1. The application is installed and reachable over **HTTPS** at an address the agent can reach
   (for example `https://shop.example.com`). Do not expose the API over plain HTTP: the API key
   travels in a header.
2. `PUBLIC_API_URL` is set in `backend/.env` to that address, so the dashboard shows the right
   base URL.
3. You are signed in as an **administrator** (only administrators manage AI keys).

## 2. Create an API key

Today this is done through the API (the dashboard page arrives in Stage 4):

```bash
curl -X POST https://shop.example.com/api/ai-keys \
  -H "Authorization: Bearer <your dashboard session token>" \
  -H "Content-Type: application/json" \
  -d '{
        "name": "Sales assistant",
        "scopes": ["products:read", "orders:read", "inventory:read", "analytics:read"],
        "expiresAt": "2027-06-30T00:00:00Z",
        "allowedIps": ["203.0.113.10"]
      }'
```

The response contains `data.key` (`skz_…`). **It is shown once.** Store it in the agent's secret
configuration immediately. The server keeps only a hash and cannot show it again.

Choose the smallest set of scopes the agent needs:

| Use case | Scopes |
|---|---|
| Answer questions only | `products:read`, `orders:read`, `inventory:read`, `analytics:read`, `reports:read` |
| Also see customer details | add `customers:read` |
| Maintain the catalogue | add `products:create`, `products:update` |
| Process orders | add `orders:update` |
| Receive stock / correct counts | add `inventory:update` |
| Archive or delete products | add `products:delete` (the agent must still confirm each deletion) |
| See purchase costs and margins | add `products:read_cost` |

Optional restrictions:

- `expiresAt` — the key stops working at that time.
- `allowedIps` — addresses or CIDR ranges the key may be used from (IPv4 and IPv6).

## 3. Configure the agent

Give the agent two values, as environment variables or secrets — never inside prompts, documents
or shared files:

```
SCHEMACKOZO_API_URL=https://shop.example.com/api/v1/ai
SCHEMACKOZO_API_KEY=skz_…
```

The agent should first call `GET /status` (connection, versions, store currency, its own scopes)
and `GET /capabilities` (which operations this key may call).

## 4. Manage keys

| Task | Request (dashboard session, administrator) |
|---|---|
| List keys and their last use | `GET /api/ai-keys` |
| Recent AI activity | `GET /api/ai-keys/activity` |
| Revoke a key | `POST /api/ai-keys/{id}/revoke` with optional `{ "reason": "…" }` — immediate |
| Rotate a key | `POST /api/ai-keys/{id}/rotate` with `{ "graceHours": 24 }` — new key returned once; the old key keeps working for the grace period (0–168 h), then stops |

**Rotation procedure:** rotate with a grace period → put the new key in the agent configuration →
call `GET /status` with it → revoke the old key (or let the grace period end).

A key also stops working when the administrator who issued it is deactivated, deleted, or demoted
below administrator. Before removing an administrator, rotate their keys from another administrator
account (the new key belongs to the person who rotated it).

## 5. What the agent can and cannot do

The API enforces these rules regardless of what the agent asks:

- Payment status cannot be changed (no "mark as paid").
- Order status only moves along allowed transitions; cancelling an unshipped order returns stock.
- Stock cannot go below zero and every change needs a reason; the ledger keeps the history.
- Products that appear in orders are archived, not deleted; deletion needs `confirm=true`.
- Creating products and adjusting stock need an `Idempotency-Key`, so retries never duplicate.
- Cost prices are hidden without `products:read_cost`; customer phone numbers and addresses on
  orders are hidden without `customers:read`.
- Every write and every refused attempt is in the audit log with the key as actor.

## 6. Troubleshooting

| Response | Meaning | Action |
|---|---|---|
| 401 "missing or malformed" | No `Authorization: Bearer skz_…` header | Check the agent's secret configuration |
| 401 "not valid" | Wrong or mistyped key | Create a new key; the old value cannot be recovered |
| 401 "revoked" / "expired" | Key no longer valid | Issue a new key |
| 401 "not allowed from this IP" | Allow-list does not include the agent's address | Update the key (create a new one) with the right address |
| 401 "administrator who issued it is inactive" | Issuer deactivated or demoted | Rotate the key from an active administrator account |
| 403 `INSUFFICIENT_PERMISSION` | Missing scope; `details.requiredScope` names it | Issue a key with that scope, if appropriate |
| 409 `INVALID_TRANSITION` | Order cannot move to that status | Read `allowedNextStatuses` on the order |
| 409 `INSUFFICIENT_STOCK` | Not enough stock | Report to the user; do not retry blindly |
| 409 reason `IDEMPOTENCY_KEY_REUSED` | Same key, different request | Use a new Idempotency-Key for a new change |
| 429 `RATE_LIMITED` | Too many requests for this key | Wait a minute |
