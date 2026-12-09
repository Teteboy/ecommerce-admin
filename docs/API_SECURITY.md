# AI API security model

How API keys for `/api/v1/ai` are issued, stored, checked and audited. Covers master prompt §6.1–6.2.

## Keys

| Property | Implementation |
|---|---|
| Format | `skz_<12 hex prefix>_<43 base64url characters>` — 256 bits of randomness from `crypto.randomBytes` |
| Storage | `api_keys.key_hash` = SHA-256 of the full key. The secret is never stored or logged. A fast hash is appropriate because the key is random, not a human password. |
| Shown | Once, in the response to create or rotate (`Cache-Control: no-store`). |
| Lookup | By the public prefix, then a constant-time comparison of hashes. |
| Expiry | Optional `expires_at`. |
| Revocation | `revoked_at`, effective on the next request. |
| Rotation | New key with the same settings; the old key expires after a grace period of 0–168 hours. |
| IP restriction | Optional list of addresses/CIDR ranges (IPv4, IPv6, IPv4-mapped IPv6 handled). Requires `TRUST_PROXY` to be set correctly behind a reverse proxy, otherwise every request appears to come from the proxy. |
| Issuer | A key is only valid while its issuer is an active administrator. |
| Limit | At most 50 active keys per installation. |

## Separation from the dashboard

- `/api/v1/ai` accepts API keys only; dashboard JWTs are rejected.
- Dashboard routes accept JWTs only; API keys are rejected.
- Key management (`/api/ai-keys`) requires an administrator's dashboard session.

## Authorisation

Each operation declares one scope (`backend/src/ai/operations.ts`). The check runs before
validation and before any database work. Read scopes never permit writes. Some data needs an
additional scope:

| Data | Needs |
|---|---|
| `costPrice` on products | `products:read_cost` |
| Customer phone, company and addresses on orders | `customers:read` (in addition to `orders:read`) |
| Purchase history of a customer | `customers:read` and `orders:read` |

Business rules are enforced by the shared services, not by the agent: payment status cannot be
changed through the AI API, order status follows the allowed transitions, stock never goes below
zero, and referenced products are archived instead of deleted.

## Abuse controls

- Per-key rate limit (`AI_RATE_LIMIT_PER_MINUTE`), in addition to the global per-address limit.
- Unknown request fields are refused, so a misspelled field never silently does nothing.
- Idempotency keys stop duplicated creates and stock changes on retries.
- Optimistic checks (`expectedCurrentStatus`, `expectedCurrentStock`) stop changes based on stale reads.

## Audit

Written to the append-only `audit_log` (UPDATE/DELETE blocked by a trigger):

| Event | Action | Actor |
|---|---|---|
| Key created / revoked / rotated | `ai_key.created`, `ai_key.revoked`, `ai_key.rotated` | administrator |
| Revoked, expired, IP-blocked or orphaned key used | `ai.auth` (denied, with reason) | key |
| Missing scope | `ai.scope` (denied, with required scope) | key |
| Product, order and stock changes | same actions as the dashboard, `details.via = "ai"` | key |

Unknown or malformed keys are not attributed to a key and are only visible in the access log
(path and status, without headers). No audit entry contains a key.

## Tests

`backend/tests/ai-api.test.ts` covers key storage, every authentication failure, every operation
without its scope, read-only keys, rotation, IP lists, idempotent replay and concurrent retries,
data minimisation, and the business rules above.
