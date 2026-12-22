---
title: A self-hosted alternative to cloud bookkeeping
description: Self-host your bookkeeping or use a cloud subscription? A factual comparison by criteria – data sovereignty, cost, operations, export, AI, integrations and tax scope.
---

# Self-hosted or cloud subscription?

Many self-employed people do their bookkeeping in subscription cloud software. That is convenient: the provider runs everything, you sign in. BillJack takes the other route – the software runs **on your own server**. Which route suits you better depends on your priorities. This page helps you weigh them, without taking swipes at anyone.

<CompareTable />

## When self-hosting makes sense

- **You want to know where your data lives.** Invoices, customer data and bank transactions stay on a server you choose – at home, with a hosting provider of your choice or on your company network.
- **You don’t want to depend on a single provider.** Prices, features and terms of a subscription can change. With open software and a full export in open formats, you keep your options open.
- **You want to understand what the software does.** The source code is open; business rules have IDs and tests.
- **You want to use AI on your terms.** With your own key, off by default, logged – or not at all.
- **You want to automate.** API, MCP server and webhooks are open to everyone, with no pricing tier.

## When a cloud subscription fits better

- **You don’t want to look after a server.** Self-hosting means installing updates, checking backups and keeping the server secure. BillJack makes this as easy as possible – but you, or someone you trust, still have to do it.
- **You need a wider tax scope.** BillJack focuses on the cash-basis EÜR and the small-business scheme. It does not cover VAT returns, balance sheets or payroll.
- **You want a direct bank connection.** BillJack imports CSV and CAMT.053 files today; direct retrieval is planned.
- **You want support with a contact person.** With BillJack, documentation and community help you.

## What self-hosting means in practice

1. Provide a server with Docker and point a domain at it.
2. Build and start BillJack with Docker Compose – TLS certificates are issued automatically.
3. Enter a backup target and keep an eye on the restore test.
4. Install an update now and then.

Step by step: [Installation](/en/doku/installation) · [Backup](/en/doku/backup) · [Updating](/en/doku/update).

## Moving from cloud bookkeeping

- **Export first:** you must keep invoices, receipts and reports – even after cancelling. Back them up completely before your access ends.
- **Continue your number ranges:** in BillJack you set the next invoice number to its current state so numbering continues seamlessly.
- **Switching at the turn of the year** is easiest, because one EÜR is then built entirely in one system.

More on retention in the guide [Keeping receipts correctly](/en/ratgeber/belege-aufbewahren).
