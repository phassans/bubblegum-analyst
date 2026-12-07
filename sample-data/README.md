# Sample data: synthetic, deliberately messy multifamily files

All properties, residents and numbers are fictional. The files copy the layout quirks of
real property-management exports, so ingestion, the scanner, the investigators and the
critic can be tested against known answers in `out/answer_key.json`.

Regenerate (deterministic, seed 42):

```sh
pip install openpyxl
python generate.py
```

## Files (`out/`)

| File | Format | Imitates |
| --- | --- | --- |
| `MapleCourt_RentRoll_2026-10-31.xlsx`, `..._2026-11-30.xlsx` | xlsx | Yardi-style "Rent Roll with Lease Charges" (120 units) |
| `OakRidge_RentRoll_2026-10-31.xlsx`, `..._2026-11-30.xlsx` | xlsx | Same layout, dates stored as Excel serial numbers (180 units) |
| `PineTerrace_RentRoll_2026-10-31.csv`, `..._2026-11-30.csv` | csv | A different system's export, grouped by building (96 units) |
| `MapleCourt_T12_Dec2025-Nov2026.xlsx`, `OakRidge_T12_...xlsx` | xlsx | Yardi-style "12 Month Statement" |
| `PineTerrace_T12_Dec2025-Nov2026.csv` | csv | Another system's income statement with `$` and `(…)` text values |
| `answer_key.json` | json | True metrics per property and version, planted findings, eval questions |

## Messiness to handle at ingestion

- Title rows and merged title cells above the header; blank separator rows.
- Yardi rent rolls: one row per charge (`rnt`, `prk`, `pet`, `trsh`) plus a `Total` charge row per unit; only the first row carries the unit.
- Sections: `Current/Notice/Vacant Residents`, `Future Residents/Applicants` (pre-leased vacant units), `Summary Groups` totals at the bottom.
- Vacant units show `VACANT`; non-revenue units show `MODEL` or `DOWN`.
- Oak Ridge dates are Excel serial numbers.
- Pine Terrace: building group rows, `Building A Total` / `Building B Total` / `Grand Total` rows with only Past Due filled, `$1,234.00` strings, `MM/DD/YYYY` dates.
- T12s: section header rows, total rows, NOI, months as columns plus a Total column; Pine Terrace negatives as `($1,234.00)` text.

## Planted findings (see `answer_key.json` for exact numbers)

| Finding | Expected outcome |
| --- | --- |
| Maple Court: six floor-1 2BR units (101, 104, 108, 110, 112, 115) vacant 46–61 days; pre-leased on 10/31, applicants cancelled by 11/30; vacancy 4.17% → 9.17%; R&M 18,000 avg → 24,800 | Confirmed. Trap: physical vacancy is 11 units in both versions; the jump appears only when Future Residents are linked to units |
| Oak Ridge: 14 leases ending 12/1/2026–1/29/2027 exactly $180 below market ($30,240 a year) | Confirmed |
| Oak Ridge: 40 of 180 leases (22.2%) expire in June 2027 | Confirmed |
| Oak Ridge: delinquency 3.1% → 5.6%, mostly buildings B and C | Confirmed |
| Pine Terrace: delinquency looks like 6.4% if building subtotal rows are summed; true value 3.2% | Critic rejects; ingestion should drop subtotal rows |
| Pine Terrace: Water/Sewer 8,420 in Nov 2026 vs ~3,200 normal | Explained: Dec 2025 had 8,150 (annual true-up) |
| Maple Court 301 (model) and 236 (down) | Not vacancy |
