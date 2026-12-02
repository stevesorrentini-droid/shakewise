# Manual tests: Import your bottle list with the real AI

The automated tests check everything around the AI: which files are accepted, how a spreadsheet
becomes text in the browser, how long lists are split, Google link checks, the Pro lock, the
review and saving. They replace the AI with a fixed answer, so they can't tell you whether it
picks the **cost** over the **menu price**, or gets sizes and categories right. These checks can.
Each import costs a few cents of AI time and counts toward the 10-a-day import limit
(separate from the 30 invoice scans).

**Where:** shakewise.app, signed in. Start with an **empty price list** (or a test account), so
every bottle shows "New bottle". **Test files:** [`bottle-lists/`](bottle-lists/).

## 1. Excel with several tabs: `back-bar.xlsx`

Four tabs: Spirits (with section rows like "VODKA" and Cost, Menu Price, On Hand and Par
columns), Wine, Beer and Supplies.

| Bottle | Expected in review |
|---|---|
| Tito's Handmade | Spirit · Vodka · **1000** ml · **$24.99** (not $11, the menu price) |
| Ketel One | Spirit · Vodka · 750 ml · $22.50 |
| Buffalo Trace | Spirit · Bourbon · 750 ml · $27.75 |
| Makers Mark | Spirit · Bourbon · **1750** ml · $52.00 |
| Jameson Irish | Spirit · Irish (or Whiskey) · 750 ml · $29.99 |
| Espolon Blanco / Casamigos Reposado | Spirit · Tequila · 750 ml · $21.50 / $46.00 |
| Aperol / Campari | Spirit · Liqueur or Aperitivo · 1000 ml · $26.00 / $33.00 |
| Kim Crawford / Meiomi / La Marca | Wine · White / Red / Sparkling · $11.50 / $14.00 / $12.00 |
| Miller Lite | Beer · case of **24** · 355 ml · $28.00 per case |
| Modelo Especial | Beer · keg · **1/2 barrel** button lit · $189.00 |
| Lagunitas IPA | Beer · keg · **1/6 barrel** button lit · $98.00 · **ticked** (the first live run left it unticked as a case; fixed) |
| Simple syrup, Limes | **Not a drink**, unticked |

Section rows (VODKA, BOURBON / WHISKEY…) and column headings must **not** appear as bottles.
Expected button: **"Save 15 to my price list"**.

## 2. CSV with case prices: `order-guide.csv`

Only case prices are given, with bottles per case. Each bottle's price must be the **case price
divided by the bottles per case**, or the line must be unticked with a "Check:" note:

| Bottle | Expected |
|---|---|
| Hendricks Gin | 750 ml · **$33.00** ($396 ÷ 12) |
| Bombay Sapphire | **1750** ml · **$45.00** ($270 ÷ 6) |
| Luxardo Maraschino | 750 ml · **$27.50** ($330 ÷ 12) |

None of them should show the sell price ($14, $12, $4).

## 3. Google Sheet link

1. Upload `back-bar.xlsx` to Google Drive and open it with Google Sheets (File → Save as Google Sheets).
2. **Not shared yet:** paste its link → expect "Shakewise couldn't open that link. In Google, click
   Share → General access → "Anyone with the link"…"
3. Share it as **Anyone with the link → Viewer**, paste the link again → same answer as test 1
   (all four tabs are read, even if the link points at one tab).
4. A Google **Doc** with a typed list (e.g. "Buffalo Trace 750ml $27.75" one per line) → read as bottles.
5. A `drive.google.com/file/d/…` link → explained, nothing sent.

## 4. Matching what's already on your list

Run test 1, save, then change Buffalo Trace's cost in `back-bar.xlsx` to 29.50 and import again:

- Buffalo Trace shows **"Updates your Buffalo Trace: $27.75 → $29.50"**.
- Every other bottle shows **"Same price as your …"**. Saving adds no duplicates.

## 5. PDF and photo

Print or export `back-bar.xlsx` as a PDF and import it; then take a photo of the printout and import
that. Expect the same bottles as test 1 (the photo may need a fix or two, shown with "Check:" notes).

## 6. Pro lock (once billing is on, or with `?billing=preview`)

- Signed out: **Import bottle list · PRO** is visible; tapping it opens sign-in.
- Signed in without Pro: the dialog says "Importing a bottle list is part of Shakewise Pro" with
  **Upgrade to Pro**, and has no file picker.
- With Pro: importing works.

**The rule that matters most:** a ticked bottle must never show the menu price as its cost, or a
price that isn't in the file. Unclear rows should come back unticked or with a "Check:" note.
