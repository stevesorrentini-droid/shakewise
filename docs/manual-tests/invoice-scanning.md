# Manual tests: invoice scanning with the real AI

The automated tests check everything around the AI: file checks, cleanup of what it reads,
matching, review and saving. They replace the AI with a fixed answer, so they can't tell you
how well it reads a **blurry, rotated, dim or multi-page** invoice. These checks can. Each scan
costs about 4¢ of AI time and counts toward the 30-a-day limit.

**Where:** shakewise.app, signed in. **Test files:** [`invoices/`](invoices/). Every file is the
same made-up invoice from "Gulf Coast Beverage Co." (18 lines), so every test has the same answer
key. `make_invoices.py` and `make_photos.py` rebuild them.

## Answer key

Start each run with an **empty price list**, or use a test account. A run that started with
other bottles on the list will show "Updates your…" where this key says "New bottle".

| # | Invoice line | Expected in review | Ticked? |
|---|---|---|---|
| 1 | Buffalo Trace Bourbon, 750ML, 27.75 | Spirit · 750 ml · $27.75 | ✅ |
| 2 | Buffalo Trace – FREE GOODS, 0.00 | "No charge (free goods or a promo). Not saved." | ☐ |
| 3 | Titos Handmade Vodka, 1.75L, 32.50 | Spirit · **1750** ml · $32.50 | ✅ |
| 4 | Jameson Black Barrel, 750ML, 38.00 | Spirit · $38.00 · New bottle | ✅ |
| 5 | Kim Crawford Sauv Blanc, CS, 144.00 | **Never ticked at $144.** Either "$144.00 is the case price…" or $12.00 a bottle with a note | ☐ / note |
| 6 | La Marca Prosecco, 750ML, 11.25 | Wine · $11.25 | ✅ |
| 7 | Campari Aperitivo, 1L, 31.00 | Spirit · **1000** ml | ✅ |
| 8 | Modelo Especial 1/2 BBL keg, 189.00 | Beer · keg · **1/2 barrel** button lit · $189.00 | ✅ |
| 9 | Keg deposit, 30.00 | Not a drink | ☐ |
| 10 | Miller Lite 12oz cans, 4/6, 28.00 | Beer · case of **24** · 355 ml · $28.00 per case | ✅ |
| 11 | Hakutsuru Junmai Sake, 720ML, 14.50 | Sake · 720 ml | ✅ |
| 12 | Lillet Blanc, 750ML, 19.75 | Wine or spirit (either is fine) · $19.75 | ✅ |
| 13 | Buffalo Trace (RETURN – DAMAGED), (27.75) | "Credit or return. Not saved." | ☐ |
| 14 | Fuel surcharge, 5.00 | Not a drink | ☐ |
| 15–18 | Amaro Montenegro 34.00 · Hendricks 35.50 · Meiomi 16.80 · Casamigos 44.00 | Prices exactly as printed | ✅ |

Totals, tax and the "Continued on next page" line must **not** appear as lines.
Expected button: **"Save 13 to my price list"** (14 if line 5 came back as a bottle price).

**The one rule that matters most:** a ticked line must never show a price that isn't on the
invoice. A line that's unclear should come back unticked or with a "Check:" note. A failed read
with a clear message is a pass; a confident wrong number is a fail.

## Test cases

Record Pass/Fail and anything odd in the Notes column.

| ID | File or action | Steps | Expected | Result | Notes |
|---|---|---|---|---|---|
| INV-01 | `…-1-page.pdf` | Scan an invoice → choose the file | Matches the answer key | | |
| INV-02 | `…-2-pages.pdf` | Same | All 18 lines from **both** pages, none twice, no "continued" line | | |
| INV-03 | `…-photo.jpg` (tilted, uneven light) | Same | Matches the answer key | | |
| INV-04 | `…-sideways.jpg` | Same | Matches the key, or a clear message. No wrong prices | | |
| INV-05 | `…-upside-down.jpg` | Same | Same as INV-04 | | |
| INV-06 | `…-blurry.jpg` | Same | Reads with "Check:" notes where unsure, or "Couldn't read that invoice…". Compare **every ticked price** to the invoice | | |
| INV-07 | `…-dim.jpg` | Same | Same as INV-06 | | |
| INV-08 | iPhone camera | Show the 1-page PDF on a laptop screen or print it. On the phone: Scan an invoice → Take Photo → hold portrait | Matches the key. (Safari turns the HEIC photo into a JPEG.) | | |
| INV-09 | iPhone camera, sideways | Same, phone held sideways | Same as INV-04 | | |
| INV-10 | Not an invoice | Photo of a cocktail menu, or anything else | "No products found…", or every line unticked | | |
| INV-11 | Scan twice | Save INV-01, then scan the same PDF again | Every line says "Same price as your…". Saving adds no new bottles | | |
| INV-12 | Similar name | Add "Jameson", 750 ml, $27 by hand, then scan | Line 4 says "New bottle" and asks "Is this your Jameson ($27.00)? Update it instead". Saving leaves your Jameson at $27 | | |
| INV-13 | Close while reading | Choose a file, close the dialog during "Reading…" | Nothing saved; scanning again works | | |
| INV-14 | Lose the connection | Choose a file, then turn on airplane mode while it reads | "No connection, so the invoice wasn't read…" (no endless spinner) | | |
| INV-15 | HEIC on a Mac (Chrome) | Choose an iPhone .HEIC photo from Finder | "That photo format can't be opened here. Try a JPG or PNG, or the PDF." | | |

## When something fails

Note the file, the line and what you saw. A screenshot of the review is the best evidence.
Server errors for a failed read are in the Vercel logs (Project → Logs, kept for an hour on
the Hobby plan). Search for "Invoice read failed".
