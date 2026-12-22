---
title: Sending invoices by e-mail
description: Send invoices from your own mailbox – with preview, templates and placeholders, a copy in your “Sent” folder and a delivery log on the document.
---

# Sending by e-mail

BillJack sends your invoices from **your own mailbox** – your customers see your address, not a service provider’s.

<ScreenFrame name="send-dialog" alt="Send dialog with recipient, subject, message and PDF attachment" kind="editor" />

## Connect your mailbox

- **SMTP** for sending, **IMAP** for filing the message in your “Sent” folder – with a connection test.
- Encrypted connections only; the certificate is verified.
- Credentials are stored **encrypted** and never shown again. Changing them requires you to confirm your identity again.

## The send dialog

- Recipient from the contact, plus CC and BCC.
- Subject and text from a **template** with placeholders; templates per document type – invoice, correction, reminder.
- The finalised **PDF as attachment** and a **preview** of the e-mail before sending.
- Optionally a **copy to yourself** (BCC) as a standing setting.

Finalising never sends on its own: after finalising, the dialog opens and you decide. Only for [recurring invoices](/en/funktionen/wiederkehrende-rechnungen) set to “finalise and send” does an e-mail go out automatically – and then only to the address stored on the contact as invoice recipient.

## Delivery log

On the document you see **when, to whom and with what result** it was sent. Failed e-mails appear in the to-do list and can be sent again.

<Badge type="info" text="planned" /> Signing in to the mailbox via OAuth (for example with Microsoft 365 or Google).

## Related pages

- [Invoices](/en/funktionen/rechnungen)
- [Receipts – mail inbox](/en/funktionen/belege#mail-inbox)
