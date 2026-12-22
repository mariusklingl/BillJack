# BillJack API

Every BillJack instance has an HTTP API under `/api/v1`. The web app uses it with a browser session.
Scripts, automations and AI assistants use it with an **API token**. This page covers token access.

- Machine-readable description: `GET /api/v1/openapi.json` (OpenAPI 3.1). It lists every route a
  token can reach, the scope each route needs, and the input schemas.
- AI assistants: see [mcp.md](mcp.md) for the MCP server.

The examples use the invented instance `https://billjack.example` and invented data.

## Tokens

Create a token in **Einstellungen → API und Integrationen**. Each token:

- looks like `bj_` followed by 43 characters (256 random bits);
- is **shown once**. BillJack stores only its SHA-256 hash and the first 11 characters, so the list
  can show which token is which. A lost token cannot be recovered: revoke it and create a new one;
- belongs to **one person and one workspace**;
- **expires** after 1 to 365 days (90 by default). Expired and revoked tokens are refused;
- can be **revoked** at any time by its owner, or by an owner of the workspace;
- records when it was last used (to the minute).

Send the token in the `Authorization` header:

```sh
curl https://billjack.example/api/v1/invoices?tab=open \
  -H "Authorization: Bearer bj_EXAMPLEexampleEXAMPLEexampleEXAMPLEexampl"
```

A request with an `Authorization` header is always treated as a token request. It never falls
back to a browser session.

### Scopes

A token can do what its scopes allow **and** what the role of its person allows. Both checks run on
every request, so a role change applies at once. When you create a token, it gets only `read`
unless you choose more scopes.

| Scope      | Allows                                                                                           | Role needed         |
| ---------- | ------------------------------------------------------------------------------------------------ | ------------------- |
| `read`     | Reading contacts, products, categories, invoices, corrections, receipts, bank data, delivery log | any member          |
| `draft`    | Creating and changing contacts, products and drafts of invoices, corrections and receipts        | `member` or `owner` |
| `finalize` | Finalizing and cancelling invoices, corrections and receipts. **This cannot be undone.**         | `member` or `owner` |
| `send`     | Sending documents by e-mail                                                                      | `member` or `owner` |
| `bank`     | Creating bank accounts, importing statements, changing transactions                              | `member` or `owner` |

No token can ever reach:

- settings, members, invitations or the audit log;
- tokens and webhooks;
- the mailbox credentials;
- the session and instance routes;
- exports.

These routes answer `403` to every token. Routes that need a fresh password check are never open to
tokens.

### Limits

- Every person can have up to 20 active tokens.
- A token can make 300 requests per minute. The limit per client address applies as well. When a
  limit is reached, the API answers `429 RATE_LIMITED` and sets `details.retryAfterSeconds`.
- The API does not send CORS headers, so a web page on another site cannot use a token through a
  visitor's browser.

## Errors

Every error uses the same format:

```json
{
  "error": {
    "code": "VALIDATION_FAILED",
    "message": "Invalid input",
    "requestId": "0b0d5a6e-0d8e-4f0a-9d47-6a1f6b3c2e11",
    "details": { "issues": [{ "path": "items.0.unitPriceCents", "message": "Too small" }] }
  }
}
```

Use `code` in your program. `message` is English text for humans and may change.

| Status | Code                           | Meaning                                                                                        |
| ------ | ------------------------------ | ---------------------------------------------------------------------------------------------- |
| 400    | `VALIDATION_FAILED`            | Input does not match the schema. `details.issues` lists the fields.                            |
| 401    | `UNAUTHENTICATED`              | No token, or a malformed, expired or revoked token                                             |
| 403    | `FORBIDDEN`                    | The token lacks the scope, its person lacks the role, or the route is closed to tokens         |
| 404    | `NOT_FOUND`                    | Not found in the token's workspace. Records of other workspaces look the same as missing ones. |
| 409    | `CONFLICT`, `…_STALE`, …       | The record changed in between, or a key is in use                                              |
| 409    | `IDEMPOTENCY_KEY_REUSED`       | The same `Idempotency-Key` was sent with a different request                                   |
| 422    | `RULE_VIOLATION`, module codes | A bookkeeping rule refused the change. `details.rule` names it.                                |
| 429    | `RATE_LIMITED`                 | Too many requests. `details.retryAfterSeconds` says when to retry.                             |

Modules add their own codes. Each code has a prefix for its area, for example `INVOICE_DRAFT_STALE`.
The full lists are in `packages/contracts/src/*.ts` (`…_ERROR_CODES`).

## Conventions

- **Money** is always an integer number of cents (`"grossCents": 25500` is 255.00 EUR). The API
  never uses floats for money.
- **Quantities** are thousandths (`"quantityMilli": 3000` is 3).
- **Dates** are `YYYY-MM-DD`. **Times** are ISO 8601 in UTC.
- **IDs** are UUIDs (version 7).
- Finalized invoices, receipts and bank transactions cannot be changed. You correct them with a
  cancellation or a correction, as the books require.
- Some actions ask for a **reason** that stays with the record: ignoring a bank transaction
  (`reason`, with a `note` for `other`), and a cash-box entry dated more than ten days back
  (`lateReason`). Without it the answer is `422`.
- **Uploading a receipt** takes PDF, JPEG, PNG and e-invoices as XML (CII or UBL). An e-invoice –
  also one embedded in a PDF (ZUGFeRD / Factur-X) – fills the new draft from its structured data;
  the answer says so in `eInvoice`. An XML file that is no e-invoice is refused
  (`RECEIPT_E_INVOICE_UNREADABLE`). The draft stays a draft: finalizing is a separate call.

### Paging

Lists take `limit` (1–200, 50 by default) and `cursor`. When there are more entries, the answer
has a `nextCursor`. Pass it as `cursor` to get the next page:

```sh
curl "https://billjack.example/api/v1/contacts?limit=100" -H "Authorization: Bearer $BILLJACK_TOKEN"
# → { "items": [ … ], "nextCursor": "…" }
curl "https://billjack.example/api/v1/contacts?limit=100&cursor=…" -H "Authorization: Bearer $BILLJACK_TOKEN"
```

### Idempotency

You can send an `Idempotency-Key` header (8–128 characters: letters, digits, `_ . : -`) with any
changing request. If you repeat the same request with the same key within 24 hours, you get the
stored answer, and nothing happens twice. A different request with the same key gets
`409 IDEMPOTENCY_KEY_REUSED`.

```sh
curl -X POST https://billjack.example/api/v1/invoices \
  -H "Authorization: Bearer $BILLJACK_TOKEN" \
  -H "Idempotency-Key: draft-2027-03-holzwerk" \
  -H "Content-Type: application/json" \
  -d '{"contactId": "0190a000-0000-7000-8000-000000000101"}'
```

## Example: from draft to invoice

```sh
# 1. Create a draft for a customer (scope draft)
curl -X POST https://billjack.example/api/v1/invoices \
  -H "Authorization: Bearer $BILLJACK_TOKEN" -H "Content-Type: application/json" \
  -d '{"contactId": "0190a000-0000-7000-8000-000000000101"}'

# 2. Fill it: PUT sends the whole content with the revision you last read (scope draft)
curl -X PUT https://billjack.example/api/v1/invoices/$ID \
  -H "Authorization: Bearer $BILLJACK_TOKEN" -H "Content-Type: application/json" \
  -d @draft.json

# 3. Check it (scope read): blockers, things to acknowledge, the number it would get
curl https://billjack.example/api/v1/invoices/$ID/check -H "Authorization: Bearer $BILLJACK_TOKEN"

# 4. Finalize it (scope finalize) – this cannot be undone
curl -X POST https://billjack.example/api/v1/invoices/$ID/finalize \
  -H "Authorization: Bearer $BILLJACK_TOKEN" -H "Content-Type: application/json" \
  -d '{"revision": 3}'
```

If the draft changed after you read it, step 2 or 4 answers `409 INVOICE_DRAFT_STALE`. Nothing is
written. Read the draft again and retry.

## Audit log

Every change made with a token is in the audit log of the workspace, for example
"Jana Petersen über API-Token „Buchhaltungs-Skript“". Tokens themselves are never logged.

## Webhooks

Owners can register up to 10 webhooks per workspace in **Einstellungen → API und Integrationen**.
BillJack sends an HTTP `POST` to the target for each event the webhook subscribed to.

### Targets

- **https only**. The target must resolve to public addresses only. Loopback, private, link-local
  and similar ranges are refused, both when you save the webhook and before every attempt.
- BillJack connects to exactly the address it checked. It never resolves the name a second time.
- **Redirects are never followed.** A `3xx` answer counts as a failed attempt.
- An attempt may take up to 10 seconds. BillJack reads at most 64 KB of the answer, then drops it.
  Only the status code is kept.

### Payload

The body is the event as JSON:

```json
{
  "id": "0190a000-0000-7000-8000-000000000971",
  "type": "invoice.paid",
  "version": 1,
  "occurredAt": "2027-03-05T09:30:00.000Z",
  "entity": { "type": "invoice", "id": "0190a000-0000-7000-8000-000000000201" },
  "data": {
    "invoiceId": "0190a000-0000-7000-8000-000000000201",
    "number": "RE-2027-0042",
    "grossCents": 25500
  }
}
```

Events carry IDs, document numbers, amounts, dates and states. They never carry names or free text. To get the
record itself, call the API with a token. The events you can subscribe to are listed in
`WEBHOOK_EVENT_TYPES` (`packages/contracts/src/api-access.ts`). A test from the settings sends
`webhook.ping`.

Headers:

| Header                 | Content                                                                   |
| ---------------------- | ------------------------------------------------------------------------- |
| `X-BillJack-Event`     | The event type, e.g. `invoice.paid`                                       |
| `X-BillJack-Delivery`  | ID of the delivery. A retry sends the same ID: use it to skip duplicates. |
| `X-BillJack-Signature` | `t=<unix seconds>,v1=<hex HMAC-SHA256>`                                   |

### Verifying the signature

Each webhook has a secret (`whsec_…`). BillJack shows it once, when you create the webhook or renew
its secret. To check a delivery:

1. Read `t` and `v1` from `X-BillJack-Signature`.
2. Compute `HMAC-SHA256(secret, "<t>.<raw body>")` as lowercase hex. Use the raw bytes of the body,
   before any JSON parsing.
3. Compare it with `v1` in constant time.
4. Refuse the delivery if `t` is more than 5 minutes old.

```js
import { createHmac, timingSafeEqual } from 'node:crypto';

export function verify(secret, header, rawBody, nowSeconds = Math.floor(Date.now() / 1000)) {
  const parts = Object.fromEntries(header.split(',').map((part) => part.split('=')));
  const t = Number(parts.t);
  if (!Number.isInteger(t) || Math.abs(nowSeconds - t) > 300) return false;
  const expected = createHmac('sha256', secret).update(`${t}.${rawBody}`).digest();
  const given = Buffer.from(parts.v1 ?? '', 'hex');
  return given.length === expected.length && timingSafeEqual(expected, given);
}
```

### Retries and pausing

- Any answer outside `2xx` is a failure, and so are a timeout and a refused target.
- A failed delivery is retried after 1, 5, 30, 120 and 360 minutes, so there are at most 6 attempts.
- After **20 failed attempts in a row**, the webhook is **paused**. The settings page shows this.
  Fix the receiver, send a test, then resume the webhook. Resuming resets the count.
- The delivery protocol in the settings shows each delivery: the event, the attempts, the status
  code and the kind of failure. It never shows the secret.
