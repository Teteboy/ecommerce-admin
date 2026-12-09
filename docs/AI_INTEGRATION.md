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

Sign in as an administrator and open **AI integration** in the sidebar.

1. Check the **API address** panel. It shows the value for `SCHEMACKOZO_API_URL`. If it says the
   address was guessed from your browser, set `PUBLIC_API_URL` in the server's `.env` to the public
   HTTPS address and restart the API.
2. Select **Create API key**.
3. Enter a name that identifies the agent (for example "Sales assistant – Claude").
4. Pick a starting set under **Permissions** (*Answer questions*, *Maintain the catalogue* or
   *Process orders*), then tick or untick individual permissions. Permissions that change data or
   expose sensitive data are marked.
5. Under **Restrictions**, choose when the key expires (default 90 days) and, if the agent runs from
   fixed addresses, list them under **Allowed IP addresses** (IPv4, IPv6 or CIDR ranges). Invalid
   entries are flagged before the key is created.
6. Select **Create key**. The key (`skz_…`) is shown **once**, together with the two environment
   variables ready to copy. Copy them into the agent's secret configuration, tick **I have stored
   the key somewhere safe**, then select **Done**. The server keeps only a SHA-256 fingerprint and
   cannot show the key again.

Without the dashboard (scripts, automation), the same is available through the API:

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

With the **SCHEMACKOZO E-Commerce Manager AI** skill (Agensi), the agent does this by itself. The
skill also includes helper scripts to check the setup (`check-configuration.js`,
`validate-connection.js`) and the rules the agent follows: it confirms every change with the user
first and never shows the key. See [AGENSI_SKILL.md](AGENSI_SKILL.md).

## 4. Manage keys

In **AI integration → Keys** each key shows its permissions, status, expiry, last use (time and
address) and who created it. Turn on **Show revoked and expired keys** to see past keys.

- **Rotate** (menu on the key's row): choose how long the old key keeps working (0 hours to
  7 days). The replacement key is shown once, like a new key.
- **Revoke**: optional reason, recorded in the activity log. Agents using the key are refused
  immediately.
- **Activity** tab: changes made by agents, refused attempts (wrong key, wrong address, missing
  permission) and key creation, rotation and revocation, newest first.
- **Operations** tab: every operation with its permission, idempotency rule, parameters and a
  ready-to-run `curl` example that uses the environment variable placeholders.
- **OpenAPI file**: downloads the OpenAPI 3.1 description of the API for tools that import it.

The same actions through the API (dashboard session, administrator):

| Task | Request |
|---|---|
| Page data: address, version, rate limit, scopes, operations | `GET /api/ai-keys/meta` |
| List keys and their last use | `GET /api/ai-keys` |
| Recent AI activity | `GET /api/ai-keys/activity?limit=100` |
| Revoke a key | `POST /api/ai-keys/{id}/revoke` with optional `{ "reason": "…" }` — immediate |
| Rotate a key | `POST /api/ai-keys/{id}/rotate` with `{ "graceHours": 24 }` — new key returned once; the old key keeps working for the grace period (0–168 h), then stops |
| OpenAPI document | `GET /api/ai-keys/openapi.json` |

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
