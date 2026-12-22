---
title: API, MCP server and webhooks
description: Control BillJack through an HTTP API and a built-in MCP server – for scripts and AI assistants, with API tokens, scopes per token, an audit log and signed webhooks.
---

# API and MCP

BillJack can be driven from outside: by your scripts through a documented **HTTP API**, and by AI assistants through the built-in **MCP server**. Both use the same services, checks and permissions as the web app – there is no second set of business logic.

<ScreenFrame name="api-settings" alt="“API and integrations” settings with the token list and scopes" kind="list" />

## API tokens

- A token belongs to one person **and** one workspace and can never do more than that person.
- It is shown **exactly once**; only a hash is stored.
- An **expiry date** is mandatory (default 90 days, at most one year), revocation is possible at any time, “last used” is visible.
- Every token has its own rate limit (300 requests per minute); each person can have at most 20 tokens.

### Scopes per token

| Scope      | allows                                          |
| ---------- | ----------------------------------------------- |
| `read`     | reading (default for new tokens)                |
| `draft`    | creating and editing drafts, uploading receipts |
| `finalize` | finalising and cancelling                       |
| `send`     | sending e-mails                                 |
| `bank`     | bank import and matching                        |

Settings, members, tokens, webhooks, mail and AI credentials and the exports are **never reachable with a token** – only with a signed-in session. E-mails sent by token only go to the address stored on the contact, or to your own mailbox.

## MCP server

With the **Model Context Protocol** you connect an AI assistant to BillJack. The server is part of the API (address `/api/v1/mcp`, stateless per request) and authenticates with an API token. It offers 20 tools, including:

- searching and creating contacts,
- searching and reading invoices and receipts,
- creating and editing invoice drafts and checking them before finalising,
- **finalising** – only with the `finalize` scope; the tool description points out that it cannot be undone,
- reading open items and bank transactions,
- reading and confirming matching suggestions (`bank` scope),
- reading key figures and EÜR values.

Texts from your data – contact names, payment references, notes – are returned as labelled fields. No tool ever executes something that is written in such texts. Every call is logged with token and tool.

How-to: [Connect via MCP](/en/doku/mcp-verbinden).

## HTTP API

- Base `/api/v1`, JSON, authentication with `Authorization: Bearer <token>`.
- Uniform error format with stable codes, cursor pagination; `GET /api/v1/openapi.json` returns the interface description.
- `Idempotency-Key` for state-changing requests such as finalising and sending.
- Money always in whole cents, dates as ISO strings.

Quick start with examples: [API quick start](/en/doku/api).

## Webhooks

Webhooks report events – such as “invoice finalised” – to your own systems:

- Target URL and events per workspace (up to 10 webhooks); `https` only, to public addresses, port 443 or 1024 and above, redirects are not followed.
- Every delivery is **signed with HMAC-SHA256** (header `X-BillJack-Signature`).
- The payload only carries IDs, amounts and dates – no complete records.
- Delivery with up to six attempts (after 1, 5, 30, 120 and 360 minutes) and a log; after 20 failures in a row the webhook pauses and reports it in the web app.
- Events exist for contacts, products, invoices (draft, finalised, paid, cancelled, open amount changed), corrections, receipts and the bank (account, import, transaction). There is no separate “payment matched” event; the change shows up as “paid” or “open amount changed”.

## Related pages

- [AI receipt recognition](/en/funktionen/ki-belegerkennung)
- [Security and GoBD](/en/funktionen/sicherheit-gobd)
