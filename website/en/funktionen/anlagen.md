---
title: Fixed assets, low-value assets and depreciation
description: When capturing a receipt, BillJack detects whether a purchase is an immediate expense, a low-value asset or a fixed asset, depreciates straight-line and keeps the asset register for the EÜR.
---

# Fixed assets

Laptop, camera, office chair: bigger purchases do not simply go into the EÜR as an expense. BillJack notices this while you capture the receipt and leads you to the right kind of entry.

## The thresholds

The thresholds apply to the amount **without VAT** – even for small businesses that cannot deduct input VAT. The gross amount is what gets booked.

| Acquisition cost (net) | Treatment                                                              |
| ---------------------- | ---------------------------------------------------------------------- |
| up to €250             | immediate expense (working materials)                                  |
| over €250 up to €800   | low-value asset: deductible immediately, with an entry in the register |
| over €800              | fixed asset, depreciated over its useful life                          |

For computer hardware and software, BillJack suggests a useful life of one year.

The **immediate write-off as a low-value asset is checked**, not just suggested: above €800 net BillJack refuses it, and the asset is depreciated straight-line instead (computer hardware and software: over one year). If the receipt states no VAT, the gross amount counts. Between €800 and €952 you confirm that the price contains VAT and that the net value is within €800 – only then the immediate write-off works. Above that it is not possible.

## Depreciation and register

- A **fixed asset** is created from a receipt line and records name, acquisition date, acquisition cost, useful life, method and any private-use share.
- **Straight-line depreciation**, to the month from the month of acquisition, as a dated, immutable annual entry. That keeps closed years stable.
- The **asset register** for the EÜR is generated from it.
- **Disposal:** you name the **kind** – sale, withdrawal into private property or scrapping – and the date. The remaining book value on the day of disposal is an expense of that day. For a **sale** you name the invoice the asset was sold with; its payments land in the line for asset disposals. A **withdrawal** needs a value (€0 only with confirmation and a reason); it is booked as income of the day without money flow. **Scrapping** has no proceeds. Nothing is ever booked into a closed year.

## Related pages

- [Receipts](/en/funktionen/belege)
- [EÜR and year-end](/en/funktionen/euer-jahresabschluss)
