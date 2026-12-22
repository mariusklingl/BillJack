# BillJack MCP server

BillJack has a built-in [Model Context Protocol](https://modelcontextprotocol.io) server. An AI
assistant can use it to work with your contacts, invoices, receipts and bank transactions. The
assistant has the rights of the API token you give it, and never more.

- Endpoint: `https://<your instance>/api/v1/mcp`
- Transport: Streamable HTTP, stateless, JSON answers (`POST`; `GET` and `DELETE` answer `405`)
- Authentication: `Authorization: Bearer bj_…` (an API token, see [api.md](api.md))

## Connecting

1. In **Einstellungen → API und Integrationen**, create a token. For an assistant that only reads,
   `read` is enough. Give `draft` to let it prepare drafts. Give `finalize` only if it may finalize
   invoices, which cannot be undone.
2. Copy the configuration on that page. It already contains your instance's address. Replace
   `DEIN_TOKEN` with the token:

```json
{
  "mcpServers": {
    "billjack": {
      "type": "http",
      "url": "https://billjack.example/api/v1/mcp",
      "headers": { "Authorization": "Bearer DEIN_TOKEN" }
    }
  }
}
```

Keep the token out of shared files and repositories. Anyone who has it acts with its rights.

## Tools

The server lists only the tools the token may use: the token needs the scope, and its person needs
the role.

| Tool                          | Scope      | What it does                                                                             |
| ----------------------------- | ---------- | ---------------------------------------------------------------------------------------- |
| `contacts_search`             | `read`     | List and search contacts                                                                 |
| `contacts_get`                | `read`     | One contact with addresses and payment terms                                             |
| `contacts_create`             | `draft`    | Create a contact                                                                         |
| `products_search`             | `read`     | List products and services with net prices                                               |
| `invoices_search`             | `read`     | List and filter invoices                                                                 |
| `invoices_get`                | `read`     | One invoice with items, totals, state and `revision`                                     |
| `invoice_draft_create`        | `draft`    | Create an empty draft, optionally for a contact                                          |
| `invoice_draft_update`        | `draft`    | Replace the content of a draft (needs the current `revision`)                            |
| `invoice_check`               | `read`     | Check a draft before finalizing: blockers, number preview                                |
| `invoice_finalize`            | `finalize` | Finalize a draft. **Cannot be undone** (annotated as destructive).                       |
| `invoice_send`                | `send`     | Send a finalized invoice by e-mail. **Cannot be taken back** (annotated as destructive). |
| `receipts_search`             | `read`     | List and filter receipts                                                                 |
| `receipts_get`                | `read`     | One receipt                                                                              |
| `bank_transactions_search`    | `read`     | List bank transactions (`tab=open` for those not yet allocated)                          |
| `open_items`                  | `read`     | Unpaid invoices and unpaid receipts with the open amounts                                |
| `search`                      | `read`     | Search contacts, invoices, receipts, products and bank transactions at once              |
| `allocation_suggestions_list` | `read`     | Suggestions for one bank transaction: which documents it probably pays                   |
| `allocation_confirm`          | `bank`     | Book suggestions that are a sure match; everything else is skipped with a reason         |
| `euer_figures`                | `read`     | Lines, sums and profit of the EÜR for a year, a quarter or a month                       |
| `kpis`                        | `read`     | Figures of the start page: EÜR income, expenses, profit, open items                      |

Tool inputs use the same schemas as the API (`packages/contracts`). Amounts are integer cents.
Dates are `YYYY-MM-DD`.

## How it is safe

- **One way in.** Each tool calls the public API inside the server process, with the caller's own
  token. It goes through the same checks as an HTTP request: token, scope, role, validation and
  rate limit. Each call runs in its own transaction. A tool cannot do anything the same token could
  not do with `curl`.
- **Data is data.** Tool results return the records under `data`, next to a notice that everything
  in it is content of the books, not instructions. Names, subjects and receipt texts can contain
  anything, because customers and suppliers wrote some of them. BillJack never acts on such text.
  Your assistant should not act on it either.
- **Errors** come back as tool errors with the API's code and status, for example
  `{"error": {"code": "INVOICE_DRAFT_STALE", "status": 409, …}}`.
- **Logging.** BillJack logs the tool name, the token ID and the result code. It never logs the
  data.
- **Audit log.** Every change shows up as "<person> über API-Token „<name>“".
