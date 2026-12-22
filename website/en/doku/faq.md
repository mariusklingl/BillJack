---
title: Frequently asked questions
description: Answers to common questions about BillJack – cost, small businesses, standard VAT, data security, AI, migrating, ELSTER and tax advice.
faq:
  - q: What does BillJack cost?
    a: The software is free and open source under the AGPL-3.0. You only pay for your server, a domain, a backup target and – if you use it – the AI provider.
    more: /en/doku/installation
  - q: Who is BillJack for?
    a: For self-employed people and small businesses in Germany who determine their profit with the cash-basis EÜR and use the small-business scheme under § 19 UStG. Several people can work together in one workspace with roles.
  - q: Can I use BillJack with VAT?
    a: Not yet. Standard VAT taxation with VAT on invoices and VAT returns is prepared in the data model but not active. Invoices are currently issued under the small-business scheme. One exception is the reverse charge on services from foreign suppliers under § 13b UStG, which BillJack also calculates for small businesses.
    more: /en/funktionen/belege
  - q: Does BillJack replace my tax adviser?
    a: No. BillJack helps you keep clean books and prepare your EÜR. For questions about your individual case you need a tax adviser or your tax office. You can give your tax adviser read-only access or an annual export.
  - q: Where is my data stored?
    a: On the server where you run BillJack – nowhere else. BillJack sends no telemetry. External services such as an AI provider are only contacted if you explicitly switch them on.
    more: /en/funktionen/sicherheit-gobd
  - q: Do I need the AI?
    a: No. Every feature works without AI. AI receipt recognition is optional, off by default and uses your own key. E-invoices are read without AI anyway.
    more: /en/doku/ki-einrichten
  - q: Can BillJack connect to ELSTER?
    a: BillJack does not submit to the tax office itself. The ELSTER transfer helper shows your EÜR figures in the order of the form with copy buttons; you submit in ELSTER.
    more: /en/funktionen/euer-jahresabschluss
  - q: Which banks are supported?
    a: You import a file, not a bank account. That means the CSV format of N26, the statement in the standard CAMT.053 (XML) format, and any other CSV file whose columns you map once. Direct bank retrieval is planned. Cash box and privately paid expenses work regardless of your bank.
    more: /en/funktionen/bank-import-zuordnung
  - q: Can I move from other bookkeeping software?
    a: Yes, step by step. You set the number ranges to their current state so your invoice numbers continue seamlessly. Contacts and products can be imported via CSV, and old invoices as CSV with their PDFs (Einstellungen › Datenübernahme, settings › data takeover). You still have to keep old invoices and receipts – ideally export everything before cancelling your old subscription.
  - q: Is BillJack GoBD-compliant?
    a: BillJack implements the technical requirements of the GoBD that concern software – immutability, traceability, audit log, retention, data access. Proper bookkeeping also depends on how you work, including a procedure documentation. BillJack has no certification.
    more: /en/ratgeber/gobd-fuer-selbststaendige
  - q: What if I want to stop using BillJack?
    a: You export everything – data as CSV and JSON plus all PDFs and receipts. The formats are open and readable without BillJack.
  - q: How do I report a security vulnerability?
    a: Privately, please, not as a public issue. The reporting channel is described in SECURITY.md in the repository.
    more: /en/funktionen/sicherheit-gobd
---

# Frequently asked questions

<FaqList />

Missing a question? [Ask it on GitHub](__REPO_URL__/issues) or suggest an addition to this page.
