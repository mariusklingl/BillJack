---
title: API quick start
description: The BillJack HTTP API – authentication with API tokens, error format, pagination, idempotency and first examples with curl.
---

# API quick start

Everything the web app can do runs through the HTTP API under `/api/v1`. Scripts and integrations authenticate with an **API token**.

## Token

Create a token with the scopes you need (`read`, `draft`, `finalize`, `send`, `bank`) under **Einstellungen › API und Integrationen** (settings › API and integrations). It is shown only once. Details: [API and MCP](/en/funktionen/api-mcp#api-tokens).

```sh
export BILLJACK_URL=https://billjack.example
export BILLJACK_TOKEN=bj_YOUR_TOKEN
```

## First request

Overdue invoices, 20 per page:

```sh
curl -sS "$BILLJACK_URL/api/v1/invoices?tab=overdue&limit=20" \
  -H "Authorization: Bearer $BILLJACK_TOKEN"
```

Lists respond with `items` and – as long as there are more pages – `nextCursor`. You fetch the next page with `?cursor=<nextCursor>`.

```json
{
  "items": [
    {
      "id": "…",
      "number": "RE-1042",
      "recipientName": "Musterfirma GmbH",
      "openCents": 68000,
      "isOverdue": true
    }
  ],
  "nextCursor": "…"
}
```

## Conventions

- **JSON** in and out; every request and every response is validated against a schema.
- **Money** always in whole cents (`68000` = €680.00), **dates** as ISO strings (`2027-01-15`), timestamps in UTC.
- **State changes** are dedicated actions, such as `POST /api/v1/invoices/{id}/finalize` – there is no free overwriting of a status.
- **Idempotency:** state-changing requests accept an `Idempotency-Key`. If you send the same request with the same key again, it only happens once – important for finalising and sending.

```sh
curl -sS -X POST "$BILLJACK_URL/api/v1/invoices/$INVOICE_ID/finalize" \
  -H "Authorization: Bearer $BILLJACK_TOKEN" \
  -H "Idempotency-Key: $(uuidgen)" \
  -H "Content-Type: application/json" \
  -d '{}'
```

## Errors

Errors come in a uniform format with a stable code:

```json
{
  "error": {
    "code": "RULE_VIOLATION",
    "message": "…",
    "details": { "rule": "R-KU-08" }
  }
}
```

| Status | Code                     | Meaning                                                                           |
| ------ | ------------------------ | --------------------------------------------------------------------------------- |
| 400    | `VALIDATION_FAILED`      | input does not match the schema; affected fields under `details.issues`           |
| 401    | `UNAUTHENTICATED`        | missing or invalid token                                                          |
| 403    | `FORBIDDEN`              | the token lacks the required scope                                                |
| 404    | `NOT_FOUND`              | not found – also for records of another workspace                                 |
| 409    | `CONFLICT`, `IMMUTABLE`  | the current state does not allow the action, for example with finalised documents |
| 409    | `IDEMPOTENCY_KEY_REUSED` | the same `Idempotency-Key` with a different request                               |
| 422    | `RULE_VIOLATION`         | a business rule forbids it; `details.rule` names the rule                         |
| 429    | `RATE_LIMITED`           | too many requests; `details.retryAfterSeconds` says when to try again             |

## Webhooks

Instead of polling, BillJack can notify you. Every delivery carries the `X-BillJack-Signature` header – an HMAC-SHA256 over timestamp and body using the secret shown once when you create the webhook. Verify the signature before trusting the message.

## Full reference

The complete description of all routes is in `docs/api.md` in the repository; the running instance also serves a machine-readable description at `/api/v1/openapi.json`.
