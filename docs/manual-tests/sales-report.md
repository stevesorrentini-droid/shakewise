# Manual tests: POS sales upload with the real AI

The automated tests replace the AI with a fixed answer. These check that the real AI reads a
product-mix report, counts items (not dollars), skips what isn't a drink, and matches short names
to your drinks. Each read counts toward the 10-a-day sales report limit.

**Where:** shakewise.app → Inventory, signed in, with at least two counts (the newest one open),
and these on your price list / cocktails: Buffalo Trace, Tito's, Modelo Especial (keg), Miller Lite
(case), an Old Fashioned and a Negroni cocktail.

**File:** [`sales-reports/product-mix.csv`](sales-reports/product-mix.csv), a Toast-style report.

## Expected in the review

| Report item | Sold | Matched to |
|---|---|---|
| House Old Fash | 42 | your Old Fashioned |
| OF - Happy Hour | 12 | your Old Fashioned (so it fills in **54**) |
| Negroni | 17 | your Negroni |
| BT Neat | 20 | Buffalo Trace (on its own) |
| Titos Soda | 31 | Tito's (on its own) |
| Modelo Draft | 58 | Modelo Especial |
| Miller Lite | 40 | Miller Lite |

**Not listed at all:** "Cocktails Total", "Grand Total", Wings, Fries, and the comped Old
Fashioned (−2). **No quantity should be a dollar amount** (e.g. 588 or 240).

Then **Fill in … drinks sold → Save drinks sold**: variance updates. Also try the report as a PDF
(print the CSV to PDF) and a photo of the printout.
