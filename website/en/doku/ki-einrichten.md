---
title: Setting up AI receipt recognition
description: Store your AI provider’s key in the settings, pick a model, switch on receipt recognition and set a monthly limit – how to set up AI in BillJack.
---

# Set up AI

The AI features are **optional** and **off** by default. Without a key, nothing leaves your system. Setup happens per workspace in the web app – not in a configuration file.

## 1. Get a key

Create an API key with your AI provider. The first integration uses **Anthropic’s Claude API**. Check with the provider whether a data processing agreement is in place – receipts contain personal data.

## 2. Store the key

1. Open **Einstellungen › KI** (settings › AI). Only owners of the workspace see this section.
2. Paste the key and save. It is stored encrypted and **never shown again** – you only see the last four characters.
3. Click **Verbindung testen** (test connection). BillJack makes a minimal call and reports success or a sanitised error message.

## 3. Pick a model

Choose the model from the list. The most capable model is preselected; smaller models are faster and cheaper but may read difficult receipts less reliably.

## 4. Enable capabilities

Under **Funktionen** (features) there is one switch today:

| Feature                                     | When it runs                                                                                |
| ------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Belege mit KI lesen (read receipts with AI) | after uploading a receipt: a suggestion for counterparty, number, date, amount and category |

Further capabilities (categorise, assist matching, draft texts) are prepared in the core but cannot be connected in the web app yet.

The first time you enable one, BillJack shows **which data goes to whom**.

## 5. Set a limit

Set a **monthly call limit**. Once it is reached, BillJack stops calling the AI and tells you so in plain words. The counter is shown in the settings.

## Custom base URL

For compatible gateways or self-hosted models you can enter a **base URL**. Only `https` is allowed, and addresses on private networks are blocked in production – so the setting cannot be abused to reach internal services.

## What is logged

Every call: capability, model, reference, token counts, duration and result status. **Never** the content of the receipt and never the key.

More about the feature: [AI receipt recognition](/en/funktionen/ki-belegerkennung).
