---
title: Capturing and filing receipts
description: Capture receipts by upload, phone photo or mail inbox, split them across categories, create self-issued receipts and detect reverse-charge cases. Immutable once completed.
---

# Receipts

Expenses and other income go into BillJack as receipts: add the file, fill in the form – or have it filled in – and complete it.

<ScreenFrame name="receipt-editor" alt="Receipt editor with the receipt preview on the left and the form on the right" kind="split" />

## Capturing

- **Upload** several files at once: PDF, PNG and JPG (phone photos included). The file type is detected from the content, not the extension. You can also upload an **e-invoice**: as an XML file (CII or UBL) or as a ZUGFeRD / Factur-X PDF with embedded XML – see [Read automatically](#read-automatically).
- **Split editor:** receipt preview on the left, form on the right.
- **Fields:** expense or income, receipt number, receipt date, supplier or customer (from your contacts or as a free name), delivery date or service period, due date, note.
- **Line items:** a receipt can be split across several categories. The sum of the lines is the receipt amount.
- **Category picker** with favourites, recently used and keyword search – each category with an explanation and the EÜR line it ends up in.
- **“How was it paid?”** right when capturing: via the bank account (match later), in cash or paid privately. For cash and private payments, BillJack creates the matching movement itself and links it.
- **From a bank transaction:** create a receipt pre-filled and matched immediately.

## Read automatically

An e-invoice fills in the receipt draft deterministically from its structured data – whether you upload it (XML file or ZUGFeRD PDF) or it arrives through the mail inbox. After an upload the draft shows the note “Aus der E-Rechnung vorbelegt – bitte prüfen” (pre-filled from the e-invoice – please check), with anything notable from reading it. An XML file that is not a readable e-invoice is rejected. No AI reads e-invoices automatically. For uploaded PDFs and photos, [AI receipt recognition](/en/funktionen/ki-belegerkennung) can make suggestions – if you switch it on.

## Mail inbox

Connect a mailbox via IMAP – **read-only** and only the folders you choose. Invoices in attachments land as receipt drafts in the **inbox** (“Eingang”) and are read; once completed you match them to a payment like any receipt. BillJack never deletes or moves anything in your mailbox.

E-mails and attachments are untrusted content and are treated that way: type detection from the content, size and count limits, nothing is executed, archives are not unpacked, links are never fetched. Because anyone can send you an e-mail:

- **Sender filter per mailbox:** “all” (default, so a new supplier’s invoice is not lost) or “known contacts only”. Known means the whole sender address is stored at a contact. The filter is **no proof of origin** – an address can be forged. Held-back mails are counted and listed with domain and subject, attachments are not taken; nothing changes in the mailbox.
- **AI reads only mail from known senders by itself**, and only within the share of the monthly limit set aside for the inbox (50 %). Everything else becomes a draft without AI; “Mit KI lesen” (read with AI) stays available in the draft.
- **Cap per sender:** at most 10 attachments per sender address and fetch; further mails from the same address stay in the mailbox and are read on the next fetch.
- **Different bank details than before:** if an e-invoice names an IBAN that differs from the contact’s, the inbox entry carries a warning and “To do” an item – until you have checked the bank details through a second channel and confirmed them. The IBAN is not copied into the contact.

## Sound bookkeeping

- **Completing** a receipt makes it immutable. Mistakes are fixed by cancelling and re-capturing – the file stays linked. If BillJack booked the payment of a receipt paid in cash or privately itself, cancelling takes it back with a **counter-movement**: on the same account, on the day of the cancellation, both lines on “transfer between own accounts”. Nothing is deleted; the receipt you capture again books its own payment once. If that is not possible (for example in a closed year or because of the cash rule), the line stays open and on the to-do list.
- **Duplicate warning** for the same file or the same receipt number from the same supplier.
- **Foreign currency:** original amount and currency are kept on the receipt; the euro amount of the payment is what gets booked. When matching you confirm that the receipt is thereby fully paid.
- **Self-issued receipt** when there is no third-party receipt – with the required details: date, amount, recipient, occasion and the reason it is missing. Also for the home-office day allowance, trips and meal allowances.
- **Required fields per category:** business meals require occasion, participants and place; gifts require the recipient.
- **Private share** per line, for example for a mobile phone contract. The private part does not count as a business expense.
- **Foreign suppliers without VAT (§ 13b UStG, reverse charge):** small businesses owe German VAT on these too. BillJack flags such receipts, calculates the base and the tax (19 %) and assigns the quarter of the return – **case by case**: if the supplier is in the EU, the day of the service counts (for a period its last day); if it is in a third country, the invoice date, at the latest the end of the month after the service. If something is missing, BillJack does not carry on silently but names the assumption it made. For a receipt in a foreign currency the base is the euro amount at the monthly average rate of the Federal Ministry of Finance, which you enter; without it BillJack uses your euro amount and marks the receipt as “provisional” (“vorläufig”). The totals per quarter with their deadline are in the report `GET /api/v1/reports/reverse-charge`; cancelled receipts are not counted in them, but are named per quarter with number and tax, because a return already filed may then need a correction; the overview shows the tax of the current quarter as a note next to the [tax reserve](/en/funktionen/euer-jahresabschluss#tax-reserve-and-prepayments) if you switch it on. Filing with ELSTER is up to you.
- **Purchases** above the low-value asset thresholds lead straight into [fixed assets](/en/funktionen/anlagen).

## Related pages

- [AI receipt recognition](/en/funktionen/ki-belegerkennung)
- [Bank import and matching](/en/funktionen/bank-import-zuordnung)
- Guide: [Keeping receipts correctly](/en/ratgeber/belege-aufbewahren)
