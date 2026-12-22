---
title: Cancelling and correcting invoices
description: Cancel an invoice in one click or correct it partially – with its own number range, a reference to the original invoice and refunds tracked automatically when the invoice was already paid.
---

# Cancellation and correction

A finalised invoice is never changed. Instead, you create a separate document that refers to it – so everything stays traceable.

<ScreenFrame name="credit-note" alt="Dialog for cancelling an invoice with a preview of the cancellation invoice" kind="editor" />

## One-click cancellation

A **cancellation** creates a cancellation invoice covering all line items of the original invoice with the opposite sign. The original invoice switches to “cancelled”. Both documents show the link, and a cancelled invoice cannot be cancelled a second time.

If you need to reissue the invoice, you write a new one afterwards – the old number stays used and is never reused.

### Old invoices from the data takeover

Invoices you took over from other software have no individual line items. Their cancellation therefore consists of **one collective line** “Storno Rechnung RE-1001 vom 05.01.2027” (number and date of the original invoice) for the gross amount. The recipient is the contact at the time of the cancellation; if it has no address, BillJack names that as a missing mandatory detail and the cancellation stays blocked until it is added. If the invoice was taken over without a contact, the cancellation dialog asks which contact the cancellation is addressed to; the taken-over invoice itself stays unchanged. A **partial correction** is not possible for such invoices – without line items there is nothing to reduce. Then you cancel and write a new invoice.

## Partial correction

An **invoice correction** takes back individual line items or amounts, for example for a reduced service, a later discount or a return. You choose the reason; the original invoice is mandatory. The sum of all corrections cannot exceed the invoice amount.

## What happens to the open amount

- First, the **open amount** of the original invoice goes down.
- If it was already paid, there is an overpayment: the correction then shows **“refund due”**. You later match the refund transfer to the correction.
- The EÜR only reflects money that actually moved. Correcting an unpaid invoice does not change the EÜR; a refund reduces income in the year it is paid out.

## Named correctly

Corrections have their **own number range** (for example `RK-1001`), are finalised and then immutable like invoices. The document says “Stornorechnung” (cancellation invoice) or “Rechnungskorrektur” (invoice correction) – never “Gutschrift”, because under German VAT law that term is reserved for self-billing by the customer. Every correction states the number and date of the original invoice.

Sending and PDF work just like invoices.

## Related pages

- [Invoices](/en/funktionen/rechnungen)
- Guide: [Invoice corrections and cancellations done right](/en/ratgeber/rechnungskorrektur-storno)
