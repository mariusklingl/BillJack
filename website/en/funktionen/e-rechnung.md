---
title: Receiving and issuing e-invoices (XRechnung, ZUGFeRD)
description: BillJack reads incoming e-invoices (XRechnung, UBL, ZUGFeRD) on upload and from the mail inbox, keeps the original file and, on request, issues your own invoices as XRechnung.
---

# E-invoicing

Since 2025, every business in Germany must be able to **receive** e-invoices – small businesses included. BillJack reads them instead of just filing them.

## Incoming e-invoices

- An e-invoice comes in as an **XRechnung** (XML in the CII or UBL format) or as a **ZUGFeRD / Factur-X PDF**, whose embedded XML BillJack extracts – either through the [mail inbox](/en/funktionen/belege#mail-inbox) or by **uploading** it in the receipt editor. An uploaded XML file that is not a readable e-invoice is rejected. A PDF without embedded XML and photos are ordinary receipts.
- BillJack reads the structured data **deterministically** and creates a receipt draft: supplier, receipt number, date, amounts, line items. No AI is needed for that, and no AI reads an e-invoice on its own afterwards. BillJack fills in the contact only when exactly one contact has the invoice’s IBAN; the IBAN itself is never stored. After an upload the draft shows “Aus der E-Rechnung vorbelegt – bitte prüfen” (pre-filled from the e-invoice – please check).
- The **original file** is kept unchanged and secured with a hash. The structured part is authoritative.
- XML is processed safely: document-type and entity declarations are rejected, nothing is loaded from outside; size and nesting are limited.

## Your own invoices as XRechnung

For small businesses, issuing e-invoices is **optional** – a PDF by e-mail remains permitted. If a customer asks for an e-invoice, you create it from the finalised invoice as an **XRechnung** (version 3.0, CII format) and download it; in small-business mode you need your customer’s consent, and the PDF stays valid. Before creating it, BillJack itself checks that the mandatory details are present (among others the sender’s e-mail and phone number, city and postcode, the recipient’s e-mail) and that the totals add up. There is **no official validation** – for example with the KoSIT validator; the web app says so too.

<Badge type="info" text="planned" /> Outgoing invoices as ZUGFeRD PDF.

## Related pages

- [Receipts](/en/funktionen/belege)
- [AI receipt recognition](/en/funktionen/ki-belegerkennung)
- Guide: [E-invoicing: what small businesses need to know](/en/ratgeber/e-rechnung-kleinunternehmer)
