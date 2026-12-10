# Installation and configuration

This skill connects an AI agent to **your own** SCHEMACKOZO E-Commerce Manager installation, version
1.2 or later.

## 1. Get the two values from your store

A store administrator does this once per agent:

1. Sign in to the store dashboard and open **AI integration**.
2. Copy the address shown in the **API address** panel. This is `SCHEMACKOZO_API_URL`, for example
   `https://shop.example.com/api/v1/ai`.
3. Select **Create API key**:
   - name it after the agent, for example "Sales assistant – Claude";
   - choose the smallest set of permissions the agent needs (see `authentication.md`);
   - set an expiry date.
4. Copy the key. It starts with `skz_` and is shown **only once**. This is `SCHEMACKOZO_API_KEY`.

## 2. Store them as environment variables

Put the two values where your agent reads secrets: its environment, its secret store, or a `.env`
file that is not shared. Never put them in a prompt, a chat message, a repository or a shared
document.

```
SCHEMACKOZO_API_URL=https://shop.example.com/api/v1/ai
SCHEMACKOZO_API_KEY=<the key from the dashboard>
```

How to set them depends on the agent:

- **Claude Code, Codex CLI, or a terminal-based agent:**
  1. Export the variables in the shell profile, or in the session that starts the agent:
     ```bash
     export SCHEMACKOZO_API_URL="https://shop.example.com/api/v1/ai"
     read -rs SCHEMACKOZO_API_KEY && export SCHEMACKOZO_API_KEY   # paste the key, press Enter
     ```
  2. Restart the agent.
- **Agents with a settings or secrets screen:** add the two variables there.
- **Other agents:** follow your agent's documentation for environment variables or secrets.

### Plain HTTP on a private network

Use HTTPS whenever the store is reachable over a network. If your store is only reachable on your
own computer or private network over plain `http://`, the scripts refuse to send the key unless you
also set:

```
SCHEMACKOZO_ALLOW_HTTP=true
```

This is accepted only for local or private addresses: `localhost`, `10.x`, `172.16–31.x`,
`192.168.x`, `.local` and `.internal`. Never use it for a store reachable from the internet.

## 3. Check the setup

The bundled scripts need Node.js 18 or later and use no other software. Run them from wherever the
agent places them:

```
node check-configuration.js      # checks both values locally, without any network access
node validate-connection.js      # connects and lists what the key may do
```

`validate-connection.js` prints:

- the store currency and time zone;
- the key's name, permissions and expiry;
- every operation the key may or may not call.

It never prints the key.

Without Node.js, test with curl. The shell inserts the key from the environment, so it does not
appear in the command:

```
curl -sS "$SCHEMACKOZO_API_URL/status" -H "Authorization: Bearer $SCHEMACKOZO_API_KEY"
```

A working setup answers with `"connected": true`.

## 4. Rotating or revoking the key

- **To replace a key:** the administrator uses **Rotate** on the AI integration page and chooses
  how long the old key keeps working (0 hours to 7 days). Then:
  1. update `SCHEMACKOZO_API_KEY`;
  2. run `validate-connection.js`;
  3. revoke the old key, or let it expire.
- **If a key may have leaked,** for example it was pasted into a chat or committed to a repository,
  **revoke** it immediately and create a new one.
- A key also stops working when the administrator who created it is deactivated or loses the
  administrator role.
