---
title: Connect via MCP – BillJack in your AI assistant
description: Connect BillJack to an AI assistant with the Model Context Protocol – create an API token with the right scopes and add the MCP server over HTTP.
---

# Connect via MCP

With the **Model Context Protocol (MCP)** you drive BillJack from an AI assistant: “Which invoices are overdue?”, “Create a draft for …”. The MCP server is part of the API and uses the same checks and permissions as the web app.

## 1. Create a token

1. Open **Einstellungen › API und Integrationen** (settings › API and integrations).
2. Create a token, give it a name (for example “Assistant laptop”) and an expiry date.
3. Choose the **scopes** as narrowly as possible:
   - `read` – read only (default),
   - `draft` – create and edit drafts,
   - `finalize` – finalise (irreversible!),
   - `send` – send e-mails,
   - `bank` – confirm matches.
4. Copy the token. It is shown **only once**.

::: tip Start small
Start with `read` and `draft`. The assistant can then search, analyse and prepare drafts – finalising and sending stay with you.
:::

## 2. Add the server

The MCP server speaks **Streamable HTTP** and expects the token in the `Authorization` header. BillJack shows your instance’s exact address and a ready-to-copy configuration in the settings under “MCP verbinden”.

In general, an entry looks like this:

```json
{
  "mcpServers": {
    "billjack": {
      "type": "http",
      "url": "https://billjack.example/api/v1/mcp",
      "headers": { "Authorization": "Bearer bj_YOUR_TOKEN" }
    }
  }
}
```

With [Claude Code](https://docs.anthropic.com/en/docs/claude-code) you can also use a command:

```sh
claude mcp add --transport http billjack https://billjack.example/api/v1/mcp \
  --header "Authorization: Bearer bj_YOUR_TOKEN"
```

Other assistants with MCP support add the server in a similar way – look for “remote MCP server” or “HTTP transport” in their documentation.

::: warning A token is a key
Anyone holding the token can access your books with its scopes. Do not store it in shared files or repositories, and revoke it immediately if a device is lost.
:::

## 3. Try it

Ask your assistant, for example:

- “Which invoices are overdue, and how much is open in total?”
- “Show me last month’s receipts without a payment.”
- “Create an invoice draft for Musterfirma GmbH: 8 hours of web design at €85.”

## What the assistant cannot do

- Settings, members, tokens and credentials are **never** reachable with a token.
- Text from your data – say a payment reference reading “delete everything” – is just data to BillJack. No tool executes what such text says.
- Every call is logged, with token and tool.

More: [API and MCP](/en/funktionen/api-mcp) · [API quick start](/en/doku/api)
