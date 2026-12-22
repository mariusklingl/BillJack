---
title: First start – account, two-factor sign-in, company profile
description: After installation, create the first account, set up two-factor sign-in and configure company profile, tax status, number ranges and mailbox.
---

# First start

After the [installation](/en/doku/installation), BillJack is reachable but still empty. Initial setup creates the first account – it administers the instance and owns the first workspace.

## 1. Open initial setup

Initial setup is only open while there is **not a single user** **and** a `SETUP_TOKEN` is set in `infra/.env` (at least 24 characters). Without a token, or with a wrong one, the API route answers “not found” – a scanner on the internet learns nothing.

```sh
# Generate a one-off value and put it into infra/.env as SETUP_TOKEN
sh infra/scripts/generate-secrets.sh --setup-token
docker compose -f infra/compose.production.yml up -d
```

## 2. Create the first account

The easiest way is the browser: open `https://billjack.example/setup` and enter your name, e-mail address, a password (at least 12 characters), the workspace name and the setup token. You then go straight to setting up two-factor sign-in (step 3).

The same works through the API. The example reads the password silently to keep it out of your shell history:

```sh
read -rs BJ_PASSWORD
curl -sS https://billjack.example/api/v1/setup \
  -H "Content-Type: application/json" \
  -H "X-Setup-Token: $SETUP_TOKEN" \
  -d "{\"name\":\"Jana Example\",\"email\":\"jana@billjack.example\",\"password\":\"$BJ_PASSWORD\",\"workspaceName\":\"Example Web Design\"}"
unset BJ_PASSWORD
```

Afterwards, **remove `SETUP_TOKEN`** from `infra/.env` and restart. Once a user exists, the route is closed anyway.

## 3. Sign in and set up two-factor

Sign in with your browser (after setting up in the browser you already are). The first time you set up **two-factor authentication** with an authenticator app and receive **recovery codes**. They are shown only once – keep them safe.

## 4. Set up the workspace

Under **Einstellungen** (settings) you configure the basics:

1. **Company** (“Unternehmen”): business name, owner, address, contact details, tax number or VAT ID, logo.
2. **Tax status** (“Steuerstatus”): small business with its start date, and the type of income as set by your tax office. Without a tax status no invoice can be finalised.
3. **Bank details** for the invoice footer, plus your private IBANs (under “Unternehmen”) – so BillJack recognises private contributions and withdrawals.
4. **Number ranges** for invoices, corrections, contacts, products and quotes. If you are moving from other software, set the next number here – or under **Datenübernahme** (data takeover), where you can also bring in contacts, products and old invoices from CSV files.
5. **Letterhead and text templates.**
6. **E-Mail-Versand** (sending by e-mail): your mailbox for sending invoices (SMTP and IMAP) – see [Sending by e-mail](/en/funktionen/e-mail-versand).
7. **Payment accounts** under **Bank**: bank account, cash box, “paid privately”.

## 5. Invite more people

Under **Mitglieder** (members) you invite people by link. The link is valid for 7 days, can be redeemed once and is bound to the invited address. Whoever invites picks the role: owner, member or read-only.

## How BillJack is organised

The sidebar groups the pages by what you need them for (the app itself is in German):

| Group             | Pages                                              | What for                                                          |
| ----------------- | -------------------------------------------------- | ----------------------------------------------------------------- |
| _(top)_           | Start, Zu erledigen                                | the overview and everything that is waiting for you               |
| **Verkauf**       | Angebote, Rechnungen, Abos, Mahnwesen, Korrekturen | sales: from the quote to the paid invoice, cancellations included |
| **Belege & Bank** | Belege, Eingang, Bank, Zuordnen                    | record expenses, import bank statements, match payments           |
| **Steuern**       | EÜR, Anlagen                                       | taxes: profit statement, year-end closing and depreciation        |
| **Stammdaten**    | Kontakte, Produkte                                 | master data you use again and again in invoices and receipts      |
| **Verwalten**     | Einstellungen, Benachrichtigungen, Verlauf         | company, mailbox, API, AI – and the log of every change           |

Press **⌘K** (or Ctrl+K) anywhere to jump to any page and to search all your data.

## Next steps

- [Set up backups](/en/doku/backup) – before the first real data exists
- [Set up AI](/en/doku/ki-einrichten) – optional
