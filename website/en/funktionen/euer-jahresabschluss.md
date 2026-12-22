---
title: EÜR and year-end closing
description: The cash-basis profit statement (EÜR) by official form lines, with drill-down to the receipt, an ELSTER transfer helper, a year-end check and the small-business threshold monitor.
---

# EÜR and year-end

In BillJack, the EÜR – the German cash-basis profit statement – is not built at the end of the year but continuously, from your matches. At the end you check, close the year and transfer the figures.

<ScreenFrame name="euer" alt="EÜR with lines and form codes, one line expanded down to the entries" kind="report" />

## EÜR by official form lines

- Shown by the **lines and codes of the Anlage EÜR** form, groups expandable; period by year, quarter or month.
- **Drill-down:** line → categories → single entries → receipt.
- **Private withdrawals and contributions** are always shown.
- Counting follows the **cash principle**: what actually moved in the period.
- **EÜR as PDF.**
- **From cash flow to profit:** a reconciliation shows all matched payments of the period and what part of them does not go into the profit (transfers, withdrawals, contributions, privately paid shares, depreciation). So the profit can be traced back to the bank movements.
- **Ignored money in** does not count towards the EÜR. The EÜR shows it with number and sum as a warning, so no income disappears unnoticed.

Categories point to a stable internal position; a schema per tax year translates it into line and code. That way the mapping moves along when the form’s line numbers change. If the form of a new year is not stored and checked yet, BillJack shows the figures using the previous year’s form with a note – and “close year” stays locked.

## ELSTER transfer helper

The figures are listed in the **order of the form** with copy buttons and control totals. You submit to the tax office yourself in ELSTER; direct submission from BillJack is not planned.

## Year-end check

Before you close a year, BillJack shows what is still open. Some things prevent closing, others are only a hint.

- **Blockers:** the year has not ended yet, or 10 January of the following year has not passed, form lines are not checked, bank movements are not matched, drafts are dated in the year, categories have no line, the open amounts do not agree with the matches, or depreciation is not booked yet.
- **Hints:** receipts of the year that are still unpaid (they count in the year of payment), payments around the turn of the year, gifts without a recipient, gaps in the bank statements and refunds on fixed assets.

A year can be closed **on 11 January of the following year at the earliest**: until 10 January, regularly recurring payments may still belong to the old year.

BillJack applies the **10-day rule** for regularly recurring payments automatically when recurrence, due date and service period are known. If anything is missing, the payment appears as a candidate with a question. More in the guide [The 10-day rule](/en/ratgeber/zehn-tage-regel).

**Close year** stores a snapshot with figures and PDF and locks the year against later changes. Closing in BillJack is not filing: after closing, “Anlage EÜR abgeben” (file the Anlage EÜR) stays in the to-do list until the deadline. BillJack does not know whether you have filed in ELSTER; the entry ends with the deadline.

## Small-business monitor and deadlines

- The dashboard shows your **total turnover** against the previous-year threshold of €25,000 and the €100,000 threshold of the current year – with a straight-line projection from the year’s turnover so far and warning levels at 80 % and 95 %. Total turnover is calculated separately from EÜR income, because the two are not the same.
- **Deadlines** appear in the to-do list: filing the EÜR (moved to the next working day when the deadline falls on a weekend or public holiday) and – once you have entered prepayments – the income-tax prepayment dates.

## Tax reserve and prepayments

BillJack does not calculate your tax. If you switch it on under **Einstellungen › Steuer** (settings › tax), the overview shows a “Rücklage” (reserve) card: how much should be set aside at **your own rate** of the profit according to the EÜR, how much you have already paid to the tax office (category “Einkommensteuer / Vorauszahlung (privat)”) and what is still open. The reserve is not a booking and does not change the EÜR. If you enter the four amounts from your prepayment notice, the to-do list reminds you of the dates (10 March, 10 June, 10 September, 10 December; if a day falls on a weekend or public holiday, the next working day applies).

## For your tax adviser

Give your tax adviser access with the **read-only** role, or export a year under **Einstellungen › Export** as a ZIP: EÜR as PDF, journal of the matches, invoices and receipts with their files, and the fixed-asset register. The year export also contains everything the year’s rows point at: the year’s invoice paid in the following year, the January bank line the 10-day rule moved into the previous year, plus the categories, contacts and payment accounts and all files these rows name. No row in the archive points at something the archive lacks. See [Security and GoBD](/en/funktionen/sicherheit-gobd).

## Related pages

- [Fixed assets](/en/funktionen/anlagen)
- [Bank import and matching](/en/funktionen/bank-import-zuordnung)
- Guides: [Preparing your EÜR](/en/ratgeber/euer-selbst-erstellen) · [Small-business thresholds](/en/ratgeber/kleinunternehmergrenze)
