-- Data: the start categories of existing workspaces get the corrected texts of
-- `start-categories.ts` (review 6.2, findings F3-07, F3-09, F3-15, F3-20). A text is replaced only where
-- it is still the old start text – what the user wrote herself stays. "Kontoführung &
-- Zahlungsdienste" becomes recurring by default (ten-day rule, steuer-recherche B6) only where
-- its text is untouched and the flag is still off. Changes no position and no direction.
-- Runs as the migrator, which owns the table: row-level security does not apply.

UPDATE "categories" SET "description" = 'Einnahmen aus deinen Ausgangsrechnungen; sie werden über die bezahlten Rechnungen erfasst. Auch eine Leistung, die bar oder sofort bezahlt wird, erfasst du über eine Rechnung – so zählt sie zum Gesamtumsatz der Kleinunternehmerregelung.'
 WHERE "key" = 'invoice_revenue' AND "description" = 'Einnahmen aus deinen Ausgangsrechnungen; sie werden über die bezahlten Rechnungen erfasst. Einnahmen ohne Rechnung gehören in „Sonstige Einnahmen“.';
--> statement-breakpoint
UPDATE "categories" SET "description" = 'Einnahmen, die kein Entgelt für eine Leistung an Kunden sind, zum Beispiel Cashback oder Erstattungen aus Vorjahren. Sie zählen zu den Betriebseinnahmen und werden zusätzlich als „davon nicht steuerbar“ ausgewiesen. Leistungen an Kunden gehören nicht hierher, sondern auf eine Rechnung.'
 WHERE "key" = 'other_income' AND "description" = 'Einnahmen ohne Rechnung, zum Beispiel Cashback oder Erstattungen aus Vorjahren. Sie zählen zu den Betriebseinnahmen und werden zusätzlich als „davon nicht steuerbar“ ausgewiesen.';
--> statement-breakpoint
UPDATE "categories" SET "description" = 'Umsatzsteuer, die du selbst an das Finanzamt zahlst, etwa bei Leistungen aus dem Ausland nach § 13b. Einkommensteuer gehört nicht hierher, sondern in „Einkommensteuer / Vorauszahlung (privat)“.'
 WHERE "key" = 'vat_payment' AND "description" = 'Umsatzsteuer, die du selbst an das Finanzamt zahlst, etwa bei Leistungen aus dem Ausland nach § 13b. Einkommensteuer gehört nicht hierher, sondern in „Privatentnahme“.';
--> statement-breakpoint
UPDATE "categories" SET "description" = 'Geld, das du vom Geschäftskonto für private Zwecke nimmst, auch private Steuern wie eine Einkommensteuer-Nachzahlung für ein abgelaufenes Jahr. Es mindert den Gewinn nicht. Vorauszahlungen laut Bescheid gehören in „Einkommensteuer / Vorauszahlung (privat)“ – nur dort zählen sie für die Vorauszahlungen.'
 WHERE "key" = 'private_withdrawal' AND "description" = 'Geld, das du vom Geschäftskonto für private Zwecke nimmst, auch private Steuern wie die Einkommensteuer. Es mindert den Gewinn nicht.';
--> statement-breakpoint
UPDATE "categories" SET "description" = 'Die Einkommensteuer-Vorauszahlungen laut Bescheid – auch eine, die du erst nach dem Jahreswechsel bezahlst. Eine Nachzahlung für ein abgelaufenes Jahr gehört in „Privatentnahme (auch private Steuern)“, sonst gilt sie hier als Vorauszahlung. Eine Privatentnahme; sie mindert den Gewinn nicht.'
 WHERE "key" = 'income_tax_prepayment' AND "description" = 'Zahlungen ans Finanzamt für deine Einkommensteuer, auch die Vorauszahlungen laut Bescheid. Sie sind eine Privatentnahme und mindern den Gewinn nicht.';
--> statement-breakpoint
UPDATE "categories" SET "is_recurring_default" = true
 WHERE "key" = 'bank_fees' AND "is_recurring_default" = false AND "description" = 'Kontoführungsgebühren und Gebühren von Zahlungsdiensten wie PayPal oder Stripe. Zinsen für Kredite gehören nicht hierher.';
