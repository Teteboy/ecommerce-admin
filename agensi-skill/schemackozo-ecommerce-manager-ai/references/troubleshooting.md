# Troubleshooting

Start with `node check-configuration.js`, then `node validate-connection.js`. Both explain what is
wrong without showing the key.

| Symptom | Likely cause | Fix |
|---|---|---|
| "SCHEMACKOZO_API_URL is not set" (or the key) | The variables are not visible to the agent. | Set them where the agent reads its environment (`installation.md`), then restart the agent. |
| "should end with /api/v1/ai" | The dashboard address was used instead of the API address. | Copy the address from the **API address** panel on the AI integration page. |
| "does not look like a SCHEMACKOZO key" | The key was truncated, or copied with extra characters or the word "Bearer". | Copy it again. If it is lost, ask an administrator to rotate it, because the key cannot be shown again. |
| "uses plain http://" | The store has no HTTPS. | Use the store's HTTPS address. Only on a private network: set `SCHEMACKOZO_ALLOW_HTTP=true`. |
| "Could not reach …": `ENOTFOUND` | Wrong host name, or DNS. | Check the address in a browser from the same machine. |
| "Could not reach …": `ECONNREFUSED`, or no answer in time | The store is down, a firewall blocks it, or the agent's sandbox has no network access. | Check the store with its administrator. Allow network access to the store's address in the agent's settings. |
| Certificate error (`CERT_…`, `UNABLE_TO_VERIFY_LEAF_SIGNATURE`) | The store's HTTPS certificate is invalid or self-signed. | The store administrator must install a valid certificate. Do not disable certificate checks. |
| "answered … with something that is not the SCHEMACKOZO API" | The address points to a website, not the API. | Use the address from the AI integration page. |
| `UNAUTHENTICATED` on every call | The key is revoked or expired, its creator is no longer an administrator, or the request comes from an address outside the key's IP allow-list. | An administrator checks the key on the AI integration page. The **Activity** tab shows the reason for each refusal. |
| `INSUFFICIENT_PERMISSION` | The key lacks a permission. | Ask an administrator for a key with the permission named in the error. |
| `RATE_LIMITED` | Too many requests in one minute. | Wait a minute. Fetch fewer pages, or use filters. |
| `VALIDATION_FAILED` | A parameter is missing or wrong. | Read `error.details`; it lists each field and the problem. |
| `CONFLICT` on a change | The item changed since it was read, or the SKU exists, or an idempotency key was reused with different data. | Re-read the item, then ask the user again. Use a new idempotency key for a genuinely new change. |
| An amount looks wrong | Wrong period, time zone, or currency. | Check the dates (store time zone) and `excludedCurrencies` in the answer. |

When contacting the store administrator, give:

- the time of the request;
- the operation;
- the `requestId` from the error.

Never give the key.
