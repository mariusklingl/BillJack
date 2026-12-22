---
title: Invoices for German small businesses
description: Invoices with a live PDF preview, a check of the mandatory details and the § 19 UStG small-business note added automatically. Immutable once finalised, with gap-free numbering.
---

# Invoices

An invoice in BillJack starts as a **draft**, is **checked** before it is finalised and is **immutable** afterwards. All the way through you see exactly what the finished PDF will look like.

<ScreenFrame name="invoice-editor" alt="Invoice editor with the form on the left and the live PDF on the right" kind="editor" />

## The editor

- Pick the **recipient** from your contacts or create one on the spot. The address is copied into the invoice and can be adjusted there.
- **Invoice date, delivery date or service period**, reference number and payment terms – as a date and in days, linked to each other.
- **Subject, header and footer text** with placeholders such as invoice number, due date or service period; text templates to choose from. A new invoice to a customer who is not a business gets its own paragraph in the footer with the neutral note on when default occurs (30 days after the due date and receipt, § 286(3) BGB), which you can change in the text templates; if you switch to a business, BillJack removes the unchanged paragraph again.
- **Line items** from your product catalogue or as free text, with quantity, unit, price and discount in percent or euros; sortable, plus an overall discount.
- **Live PDF** next to the form. Drafts are saved automatically and have no number yet.

Amounts are calculated in whole cents: each line is rounded commercially and the total is the sum of the rounded lines. Nothing is ever calculated backwards from a total.

## The small-business scheme built in

Under the small-business scheme there is no VAT – and BillJack makes sure none appears on paper either:

- The **note on the tax exemption** appears on every invoice automatically. The default is “Steuerfreie Leistung nach § 19 Abs. 1 UStG (Kleinunternehmerregelung).” You can adjust it, but not leave it empty.
- VAT rates and VAT amounts are technically ruled out. Free texts that look like a VAT statement – such as “zzgl. 19 % MwSt.” – **block finalising**. Such a statement would otherwise create a tax liability. Spellings such as “Mehrwertsteuer (19 %)”, “MwSt-Satz 19 %”, “Umsatzsteuerbetrag”, “Umsatzsteuer in Höhe von 19 %” or “Die MwSt. ist im Preis enthalten” are recognised too.
- The **place of supply** is suggested from the contact (Germany, business in another EU country, non-EU country) and controls matching notes on the document.
- The check counts **received in the current year + all open domestic receivables, whatever year they come from + this invoice** against the **turnover threshold**. You get notes from 80 % and 95 %; if the invoice would push you over the threshold, finalising requires an explicit confirmation with an explanation. In the founding year the threshold is €25,000 – and only in the calendar year in which the tax status begins. If the total turnover of the previous year was above €25,000 although the tax status still says small business, finalising requires a confirmation as well. If the amounts received are over the threshold, there is an urgent entry in the to-do list. BillJack never changes the tax status by itself – that is your decision.

More in the guides [Small-business invoices: mandatory details](/en/ratgeber/kleinunternehmer-rechnung-pflichtangaben) and [Small-business thresholds](/en/ratgeber/kleinunternehmergrenze).

## Check and finalise

Before finalising, BillJack checks the mandatory details (if the invoice date is earlier than that of the last finalised invoice, it also asks for a reason): company profile with name, address and tax number or VAT ID, recipient name and address, invoice date, date or period of service, at least one complete line item and the small-business note.

**Finalising** is all or nothing:

1. The next number from the number range is assigned – without gaps, even when several people work at the same time.
2. Placeholders are resolved, sender and recipient are stored as a snapshot.
3. The PDF is generated once, stored and sealed with a SHA-256 hash.

From now on the invoice cannot be changed. What you view, download and send is always **exactly this file**. Mistakes are fixed with a [cancellation or correction](/en/funktionen/storno-korrektur).

## After finalising

- **Invoice list** with status (draft, open, overdue, partly paid, paid, cancelled), due date, open amount and the total of all open invoices; search, filters and CSV export.
- **Detail page** with PDF, payments, delivery history and timeline.
- **Sending by e-mail** from your own mailbox, see [Sending by e-mail](/en/funktionen/e-mail-versand).
- **Payments** are matched from the bank import; a cash payment you record as a cash-box movement and match to the invoice. The status follows automatically.
- **Duplicate** an invoice – and for regular services set up a [recurring invoice](/en/funktionen/wiederkehrende-rechnungen).

## Number ranges and letterhead

Number ranges have a format with variables (`%NUMBER`, `%YYYY`, `%YY`, `%MM`, `%M`, `%DD`, `%D`) and a live preview. The next number can only be increased – never set to one that was already used; a number that is already on a taken-over invoice is stepped over. Date variables (`%YYYY`, `%MM` …) stand for the **invoice date**: an invoice dated 30 December and finalised on 2 January carries the old year. In the letterhead settings you choose logo, accent colour, footer columns and fold marks.

## Related pages

- [Cancellation and correction](/en/funktionen/storno-korrektur)
- [Quotes and dunning](/en/funktionen/angebote-mahnwesen)
- [E-invoicing](/en/funktionen/e-rechnung)
- Guide: [Invoice corrections and cancellations](/en/ratgeber/rechnungskorrektur-storno)
