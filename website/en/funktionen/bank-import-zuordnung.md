---
title: Importing bank statements and matching payments
description: Import bank statements as CSV or CAMT.053 – with a preview and without duplicates – and match payments to invoices and receipts in a dedicated workspace, with suggestions, reasons and rules.
---

# Bank import and matching

Matching is the real work in bookkeeping: which payment belongs to which invoice, which receipt to which debit? BillJack turns it into a workspace that thinks in seconds rather than minutes.

<ScreenFrame name="allocation" alt="Matching workspace: open payments on the left, suggestions with reasons on the right" kind="list" />

## Payment accounts

You create accounts: **bank account** (via CSV import), **cash box** and **“paid privately”** for expenses you paid out of your own pocket. Each account has its own tab, plus “All”.

The **balance** is the opening balance plus all movements. A “balance according to bank” field shows any difference right away as a warning. Manual movements – cash box, private account, corrections – are entered directly.

Two locks apply to the **cash box**, because a cash book has to be kept day by day:

- The balance may not fall below €0 on **any day** – not even when a back-dated movement would push an earlier day into the negative.
- A movement dated **more than 10 days back** needs a **reason**. It stays with the movement and cannot be changed.

## Import

1. Upload the file.
2. **Check the preview:** new, already existing and faulty rows, period, total.
3. Import. Only now is anything written.

**Overlapping exports are safe.** Every row gets a fingerprint; what is already there is not created again. With a fixed CSV profile, if the header does not match the format, the whole file is rejected – nothing is imported halfway. Imported rows are immutable, the original file is kept, and the import history shows file, time and number of rows.

::: info Supported formats
Every bank account has an **import format**:

- **N26 · CSV** – a ready-made profile for the CSV export format of N26, including foreign-currency details.
- **CAMT.053 · XML** – the statement in the banks’ standard format (versions 02, 04 and 08), from any bank.
- **CSV (own mapping)** – for any other bank: on the first import you map the columns of your file to the fields (encoding, delimiter, date and number format); BillJack remembers the mapping for the account.

Direct bank retrieval is not built in and remains <Badge type="info" text="planned" />.
:::

## The matching workspace

Open payments on the left, suggestions and search on the right, **fully keyboard-driven**.

Every suggestion has a **score and a reason**, for example “same amount, RE-677 in the reference”. Signals are:

- the **invoice number in the payment reference** – tolerant of spellings such as “RE 677”, “RE -678” or “RE.681”,
- the **amount** compared with the open amount,
- **IBAN and name** of the counterparty compared with the contact,
- **date** and **foreign-currency amount**,
- the **sum of several open invoices** of the same contact,
- your own **rules**.

From 80 points a suggestion counts as “confident” and can be **confirmed in bulk** with others. Only what one of your rules explicitly allows is booked automatically.

## What you can match

- **One payment to several documents** and **several payments to one document**, with editable partial amounts.
- **Write off a difference** up to a small-amount limit (default €1.00), with a reason – say €39.90 paid on €39.99.
- **Early-payment discount:** if the customer pays with an agreed deduction, you close the rest of the invoice as a discount, with a reason. A discount exists only together with a payment on the invoice and only up to 10 % of the invoice amount. Neither changes the EÜR – only what actually flowed counts.
- **Book directly without a receipt** where none is needed: private contribution, private withdrawal, cashback, transfer between your own accounts.
- **Confirm a receipt in a foreign currency as fully paid:** the euro amount of the payment often differs from the estimated amount. With the confirmation the amount of the payment is booked and nothing is left open.
- **Link refunds** to the original receipt – a card refund reduces the expense.
- **Rules** like “counterparty, IBAN or text contains … → category, contact or private” – saved straight from a match. A rule that books by itself books a category only in its direction – money in never lands on an expense category by itself. For bookings by hand you decide yourself.
- **Ignore a line** – only without a match and only with a **reason**: transfer between your own accounts, delivered twice by the bank, private, or other with a text. Ignored money in does not count towards the EÜR; so the to-do list has one entry per open tax year with the number and the sum, and the EÜR shows them as a warning.

You can undo a match, but nothing disappears: BillJack writes a reversal entry, and the audit log shows both. In a closed year, no more changes are possible.

## Keep track

The lists **“payments without receipt”** and **“receipts without payment”** show what is still missing. Payments without a match appear in the “To do” list and are flagged as a warning from the eleventh day after the booking – timely recording is a GoBD requirement.

There is also the **statement coverage**: for each account BillJack shows which periods the imports cover – for CAMT.053 per statement in the file, so a gap between two statements of the same file stands out. An import in which rows could not be read and were skipped counts as **incomplete**: its period does not count as gap-free, and the to-do list says how many rows are missing. If a stretch in between is missing (default: more than 10 days) or the last statement lies too far back (default: 14 days), a note appears in the to-do list – never a lock. If you really had no movements in a period, you confirm that, and the confirmation is logged with your name and the time.

## Related pages

- [Receipts](/en/funktionen/belege)
- [EÜR and year-end](/en/funktionen/euer-jahresabschluss)
- [AI receipt recognition](/en/funktionen/ki-belegerkennung) – AI helps with difficult cases
