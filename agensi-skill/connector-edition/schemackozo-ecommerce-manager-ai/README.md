# SCHEMACKOZO E-Commerce Manager AI (connector edition)

> **Not submitted to Agensi.** This edition depends on the buyer's own installation of
> SCHEMACKOZO E-Commerce Manager. It is kept in the repository until Agensi confirms in writing
> that such a dependency is allowed (see `docs/AGENSI_READINESS_REPORT.md`, section B). The
> submitted package is the standalone edition in `agensi-skill/schemackozo-ecommerce-manager-ai/`.

An agent skill that connects your AI assistant to **your own SCHEMACKOZO E-Commerce Manager store**.
Ask questions and give instructions in plain language. The assistant works through the store's
secure, permission-controlled API, and asks you before it changes anything.

Made by **SCHEMACKOZO**: https://www.schemackozo.com

## What you can ask

- "What's running low, and how many days of stock do we have left?"
- "24 bags of rice arrived, invoice 4411."
- "Which orders are waiting to be shipped? Mark ORD-… as shipped with tracking 1Z999…"
- "How did November go compared with October? What sold best?"
- "Raise the shirts by 10 %." (You see every new price before anything changes.)
- "Give me the inventory report as a CSV file."

## What you need

1. **A running SCHEMACKOZO E-Commerce Manager installation**, version 1.2 or later, reachable from
   where your agent runs. HTTPS is recommended.
2. **An API key** from the **AI integration** page of your store dashboard. Give it only the
   permissions the assistant needs.
3. **The two settings in your agent's environment** (see `references/installation.md`):
   ```
   SCHEMACKOZO_API_URL=https://your-store.example.com/api/v1/ai
   SCHEMACKOZO_API_KEY=<the key from the dashboard>
   ```
4. **Optional: Node.js 18 or later** for the bundled helper scripts. Without Node.js, the assistant
   can use curl or its own HTTP tool.

## Safety by design

- **Your store enforces the permissions.** A read-only key cannot change anything.
- **The assistant confirms every change with you first.** It shows old and new values, the effect
  on stock, and the currency.
- **The key stays secret.** The skill sends it only to your store's address and never displays it.
  The scripts refuse plain HTTP on public addresses and refuse redirects.
- **No data goes anywhere else.** The skill contacts no server other than your store.
- **Everything is recorded.** Every change and every refused attempt appears in the dashboard
  (**AI integration → Activity**).
- **Some things are out of the skill's reach:** payment status, user accounts and API keys. These
  stay in the dashboard.

## Contents

| File | Purpose |
|---|---|
| `SKILL.md` | Instructions the agent follows |
| `references/` | Installation, permissions, products, inventory, orders, customers, analytics and reports, security, troubleshooting, full API reference |
| `examples/` | Example conversations |
| `scripts/check-configuration.js` | Checks your two settings locally, without contacting any server |
| `scripts/validate-connection.js` | Connects to your store and lists what the key may do |
| `scripts/call-api.js` | Makes one API request without exposing the key |
| `.env.example` | The settings to provide, with placeholders |

## Support

Questions about the store software, or about this skill: https://www.schemackozo.com

When reporting a problem, include the `requestId` from the error message. Never include your API
key.
