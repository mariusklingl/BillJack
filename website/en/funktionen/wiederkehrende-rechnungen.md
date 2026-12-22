---
title: Recurring invoices and subscriptions
description: Recurring invoices with service periods, a preview of upcoming runs and four automation levels – from a reminder to automatic sending. No period is ever billed twice.
---

# Recurring invoices

Maintenance contracts, hosting, monthly retainers: a subscription template creates the invoices for you – exactly as automatically as you want.

<ScreenFrame name="recurring" alt="Detail page of a recurring invoice with upcoming runs and run history" kind="list" />

## Template and interval

- You edit the template in the familiar **invoice editor** – with placeholders instead of a number.
- **Interval:** every N days, weeks, months or years; start date and optional end date.
- Monthly intervals keep the day of the start date. If that day does not exist in the target month (such as the 31st), the last day of the month is used.
- **Preview of upcoming runs** with date and service period.

## Service period

Each generated invoice carries a service period according to the template’s rule:

| Rule                     | Example: run on 7 July                |
| ------------------------ | ------------------------------------- |
| Calendar month (default) | 1–31 July                             |
| Run to run               | 7 July to the day before the next run |
| Previous month           | 1–30 June                             |
| None                     | no period                             |

## Four automation levels

| Level                 | What happens                                                       |
| --------------------- | ------------------------------------------------------------------ |
| **Remind**            | The invoice appears under “Ready to create” and in the to-do list. |
| **Draft** (default)   | BillJack creates a draft; you check and finalise it.               |
| **Finalise**          | The invoice is checked and finalised.                              |
| **Finalise and send** | … and sent by e-mail to the stored invoice recipient.              |

“Finalise and send” is never the default – you choose it deliberately per subscription. If something is missing for automatic sending (a confirmed mail account, an invoice e-mail on the contact, complete mandatory details), the invoice stays a draft and lands in the to-do list.

## Reliable, even if the server was off

- **No period is ever billed twice** – enforced by the database, not just the code. You can change or resume a template at any time: the next date jumps behind the last billed service period, and a run or “Create now” for a period that is already billed is **skipped**. The run then shows as “Übersprungen” (skipped) in the history, and a note stays on the to-do list until you have seen it.
- **Missed runs are caught up:** the invoice date is the day it is actually created, the service period stays the scheduled one. Every caught-up run appears in the to-do list.
- **Run history** per template with a link to the generated invoice; errors are visible and can be retried.
- **Create now, pause, resume, end** – at any time.

A generated invoice is a perfectly normal invoice. Changes to the template only affect future runs. Because they are regularly recurring income, the [10-day rule](/en/ratgeber/zehn-tage-regel) applies to payments around the turn of the year – to income as well.

## Related pages

- [Invoices](/en/funktionen/rechnungen)
- [Sending by e-mail](/en/funktionen/e-mail-versand)
- Guide: [The 10-day rule for recurring payments](/en/ratgeber/zehn-tage-regel)
