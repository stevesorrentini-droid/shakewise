# Shakewise

**Beverage costing for every pour.** A web app for bar managers, beverage directors and independent bar owners: cost any spirit, wine, sake, beer or cocktail, see the pour cost %, and get the menu price that hits your target.

**Live:** [www.shakewise.app](https://www.shakewise.app)

Built and tested by **Steven Sorrentini**: hospitality operations leader (P&L ownership, SOPs, beverage programs) moving into QA / SDET. Shakewise is the tool I wanted behind the bar, built test-first.

---

## What it does

| Feature | Details |
|---|---|
| **Free calculator** (no login) | Spirits, wine and sake by the pour; draft beer by the keg (with foam and line loss); bottles and cans by the case; cocktails ingredient by ingredient |
| **Price to a target** | Enter a target cost % and get the suggested price, rounded **up** to the next $0.25 so a drink never lands over target |
| **Owner summary** | Plain-language result, e.g. *"At $6.00, Buffalo Trace runs 27.6%, over your 20% target. Raising it to $8.50 adds $2.50 per drink."* |
| **Grouped by type** | Spirits, wine and sake each have their own tab, grouped by type (Bourbon, Tequila, Red, Sparkling, Junmai…), with type filters. *Built from tester feedback.* |
| **Sign in with an email link or code** | No passwords. The email also has a 6-digit code to type in, for when the link would open in a different browser (the Gmail app's own browser, another device) and lose the work in this tab. Templates: `supabase/email-templates/` |
| **Price list, no login needed** | Add bottles and build your list without an account; it lasts while the tab is open. Signing in saves it: the bottles move into your account (keeping their links to cocktails) and stay private to it |
| **Add a bottle** | Pick spirits, wine, sake or beer, then the type (or type your own), name, size and cost. Beer can be a draft keg or a case of bottles/cans |
| **Examples step aside** | Example bottles help a first visit. Once you have a bottle of your own in a category (added, imported or scanned), that category's examples disappear from its tab and from the cocktail builder, and the tab opens on your bottle. Remove your last one and they come back. The starter "Old Fashioned (example)" cocktail works the same way: your first new cocktail replaces it, in the Cocktails tab and Menu check-up, unless you've changed it, in which case it's yours |
| **Linked cocktail specs** | Add bottles from your price list or the examples in one tap. Your own bottles stay linked, so a distributor price change reprices every cocktail that uses them. *Built from tester feedback.* |
| **Menu check-up** | Every cocktail and saved bottle on one screen, worst cost % first. Type what you charge; anything over target shows the price that fixes it (one tap), what repricing adds per round, and your overall cost %. Pour sizes per bottle |
| **Scan an invoice** | Photo or PDF of a distributor invoice; Claude reads every line (product, size, case count, price). You review and edit each line, see which bottles are new and which prices changed ("Buffalo Trace $26.50 → $27.75"), then save. Files up to 20 MB: anything over 4 MB (Vercel's request limit) goes straight from the browser to a private Storage folder of the person's own, is read from there and deleted at once (`supabase/022_uploads.sql`). Lines being checked are never lost: a tap outside the box doesn't close it, and closing it on purpose keeps them on the device, so it reopens where it was with no second read. Updates keep your menu prices; linked cocktails reprice automatically. Photos are shrunk in the browser; 30 scans per account per day. Needs an account, since each read costs AI time |
| **Import your bottle list (Pro)** | Upload the inventory sheet or bottle list a bar already keeps: Excel (every tab), CSV, PDF, a photo, or a shared Google Sheets or Docs link. Claude fills in each bottle's category, type, size and **cost** (never the menu price), and the same review screen as invoices shows what's new and what changes, with every field editable before saving. Spreadsheets become text in the browser and long lists are read in parts of 80 rows side by side (up to 1,000 rows). The server builds the Google export address from the file id itself, so it can't be pointed at other sites. 10 imports per account per day. Shown to everyone: signed out, the dialog still opens, explains importing and signs you in with the emailed code right there. Free while billing is off, Pro-only after (checked on the server) |
| **Price-rise alerts (Pro)** | After an invoice or import raises what a bottle costs, the "Saved" screen lists every drink it pushed over target (cocktails that use the bottle, and the bottle's own pour) with the cost % before and after, and a one-tap **Charge $X** that sets the price that fixes it. Rises are compared per ml, so a bigger bottle at a higher price isn't a rise. On the free plan (billing on) it says how many drinks, and offers the upgrade |
| **Received from invoices (Pro)** | Each scanned invoice line has a **Received** amount (bottles, kegs or cases; wine bought by the case becomes bottles). Saving logs it, and the next inventory count starts with **Received** filled in from every invoice scanned since the last count was saved, editable as before. Bottle-list imports never log deliveries |
| **House-made ingredients and batches** | **+ New house-made** in Cocktails: a syrup, infusion, cordial or batched cocktail from your bottles and anything typed in, with a yield (ml, L, oz or quarts). It shows the batch cost and cost per oz, appears in the bottle picker as **Your house-made**, and every drink using it reprices when a bottle in it does. Menu check-up lists only the drinks; price-rise alerts follow a bottle through the batch to the drink; Inventory variance counts each bottle's share of the batch. A house-made recipe can't use another one, so costs never loop. Its spec sheet is a prep sheet ("Makes 1 L" and the steps). Free |
| **Batches** | Its own tab. Press **Batch** on any cocktail (or pick one on the Batches tab), choose the bottle or container (750 ml, 1 L, 1.75 L, ½ or 1 gallon, any other size) or a number of drinks for an event, and the water for dilution (none, stirred 20%, shaken 25%, or any %). Shakewise scales every ingredient (dashes too, at 1/32 oz), adds the water, and shows how many drinks it makes, the pour per drink, how much of each bottle it uses, and what the batch costs at today's prices. Fresh juice, egg, dairy, anything fizzy and garnishes start out of the batch, listed as "add per drink when you serve it"; tick any back in. Saved with the cocktail, so it follows you to every device. **Batch sheet (PDF, Pro)** for the team: one page per batch with every amount in ml and oz, the water, numbered steps (container, measure, water last, mix, label and date, how to pour and what to add per drink), and the cocktail's glass, ice and garnish. No costs on it. On phones the seven tabs sit in two rows |
| **Continue with Google / Apple** | One-tap sign-in beside the email link and code, off until set up ([setup](docs/sign-in-providers.md)). Inside Instagram, Facebook and TikTok's own browsers the Google button is left out (Google refuses there: "disallowed_useragent") with a note on opening Safari or Chrome; Apple and the email code still work. A cancelled sign-in comes back with a plain message. |
| **Instagram opening screen** | Visitors from Instagram (the link in bio `shakewise.app/ig`, which adds `utm_source=ig`, a click from instagram.com, or Instagram's own browser) open on the post's line and one button: "Count your bar by voice. Try it →". The button goes straight to the voice-count demo; "Or cost a drink" is one tap to the plain calculator, and stays chosen for the rest of the visit. A tiny script runs before the first paint, so the calculator never flashes first. Everyone else, and anyone coming back from signing in, gets the calculator as before |
| **Privacy page** | `/privacy`, linked from every page footer: what's collected, which services process it (Supabase, Vercel, Anthropic, PostHog, Stripe, Resend), that uploaded files are read then discarded, and how to delete an account. Required by Google before "Continue with Google" can be published |
| **Try it with a sample (signed out)** | Scan an invoice and Import bottle list open with **Try a sample invoice** / **Try a sample list** above the sign-in. The sample goes through the same review screen as a real one: the invoice updates the demo bar (two price rises, a drop, a new bottle, a fee left unticked) and then shows the drinks the rises pushed over target with the price that fixes each; the bottle list shows each messy row ("BUFF TRACE 750 · 27.99") beside the bottle it became. No AI call, nothing saved, no account. Signed in without Pro, the upgrade box offers the same sample |
| **Inventory demo (signed out)** | Signed-out visitors who open Inventory count an example bar straight away: 11 bottles, a keg and a case, by tapping or by voice (read in the browser, no AI, no account). **Save count** is where the email is asked for, showing what they just counted. |
| **Count by voice (Pro)** | On the count sheet, tap **Start counting** and walk the bar saying each bottle and how much ("Tito's, three and a half. Campari two. Modelo keg, point six"). The phone's own speech-to-text writes it down as you talk (Safari and Chrome; elsewhere the keyboard's mic works in the same box). **Fill in my count** has the AI match each bottle to your list: tenths for the open bottle, loose cans for a case, and a bottle said twice (well + back stock) added up. You check every match before it goes onto the sheet. 40 a day |
| **POS sales upload (Pro)** | **Upload sales report** in the main toolbar (or the POS sales card on Inventory) opens the latest count at its **Sales from your POS** card, at the top of the results. Upload the report: the product mix (item sales) from Toast, Square or any POS, as Excel, CSV, PDF or a photo. The AI reads quantities sold (never dollars), skips food, totals, comps and voids, and matches short names ("OF", "BT Neat") to your cocktails and bottles. Every match is shown for review and can be changed; a match the AI invents is never used. Then it fills in Drinks sold for variance. The card is on the Inventory page even before the first count: sales added before two counts are kept with the count in progress (saved to the account) and go on the next count saved, which is when variance shows. 10 reports a day, separate from invoices and imports |
| **Staff spec sheets (Pro)** | Each cocktail has a spec for staff: glass, ice, method (with common choices), garnish and steps. Free to fill in, saved with the cocktail. **Spec sheet (PDF)** prints this cocktail or all of them as recipe cards with amounts ("2 oz Buffalo Trace", "2 dashes Angostura bitters") and no costs or prices; a card never splits across pages. Signed out, the email sign-in appears right under the button |
| **Email me this report** | Menu check-up by email: every drink, its cost %, and the price that fixes it. Goes only to the signed-in person's own address. Signed out, it asks for an email, sends the sign-in link, and the report follows when the link is opened |
| **Sign-up funnel** | The "Not saved yet" bar takes an email on the spot and warns before the tab is closed; PostHog tracks bar shown → email box opened → link requested → signed in, and which button each sign-up came from |
| **Cocktails sync** | Specs follow your account across devices, with auto-save |
| **Branded sign-in email** | Sent from `login@shakewise.app` through Resend (SPF, DKIM, DMARC; 10/10 on mail-tester) |
| **Inventory (Pro)** | Count the bar bottle by bottle on a phone: full bottles plus tenths of the open one (kegs too; cases as full cases plus loose cans), with deliveries received. Shows stock value by category, an order list from par levels, and variance: what was used since the last count (start + received − end) next to what the drinks sold should have used, biggest dollar gap first. A count in progress saves to the account as you go (a moment after each change, and whenever you tap away from a box), so a closed tab, a dead phone or a switch to another device loses nothing; it never shows in counts, cost % or reports until **Save count**. Drinks sold typed by hand save when their box is left. **By the month:** pick a month above the counts list to see that month's counts and its beverage cost %: every count period ending in the month, what went out at cost (opening + received − closing) over what those drinks sold for, with opening and closing stock; periods with no sales yet are left out of the % and said so. **Upload an existing count:** a count done somewhere else (Excel, CSV, PDF or a photo of the sheet) is read by the AI, each bottle matched to the list and checked, then opened on the count sheet under the date it was taken, to save from there. Free while billing is off; the database itself refuses new counts from non-Pro accounts once `app_settings.inventory_requires_pro` is switched on |
| **Download as PDF or Excel (Pro)** | Any inventory count (the count grouped by type, A to Z within each, then value by category, order list, usage and variance, drinks sold) and the whole Menu check-up. Excel has a Summary sheet and one sheet per section, with numbers kept as numbers in money and percent formats; the PDF is a landscape report with the same content. Made in the browser (write-excel-file, jsPDF), so it's instant. Free while billing is off; Pro-only after |
| **The Pass: several venues, one sign-in** | Signed in, you arrive on **The Pass** ("Where are we working?"): a card for every venue with a glance at what you were last doing there. Last on Inventory, it shows the **beverage cost %** between your last two counts (what was used, at cost, over what the drinks sold for, with the dates); last on a cocktail, that drink's cost %; last on Batches, the batch it makes. Pick one and it opens right where you left it. Add, rename or delete venues there (never the last one, and never one still on Pro). Each venue's bottles, cocktails, counts and invoices are its own: the database refuses to write into a venue that isn't yours. The venue bar above the app has **The Pass** one tap away. A sign-in started mid-task (Import, a report, Inventory) goes straight back to the task instead; guests never see it. **Manager or bartender:** the first time, it asks "How do you use Shakewise?" A bartender skips The Pass and the venue bar for good and lands straight in the calculator; either can switch any time from the account bar. Kept on the account, so it follows them to every device |
| **Team access: invite your team** | On The Pass, **Edit · Team** on a venue shows everyone in it and makes an **invite link** (good for 7 days, for anyone who opens it, until it's turned off). Whoever opens it sees "Join Main Bar as Staff", signs in with their email right there, and lands in that venue. **Owner**: everything, plus billing, roles and deleting the venue. **Manager**: changes prices, cocktails and batches, and invites Staff. **Staff**: sees prices, specs and batches and counts inventory (and fixes their own counts), but changes nothing else: their screens hide those tools and the database refuses them anyway. Pro belongs to the venue, so the whole team gets its plan; only the owner can pay. Your own bottles and cocktails from before signing in only ever move into a venue you own. Shared venues show "Shared with you · Staff" on their card. Anyone can leave a venue they joined |
| **Shakewise Pro (beta)** | Stripe subscription, $29/month per venue (each venue has its own plan, all on one card), with a **30-day free trial** (card taken at the start, no charge until day 31, cancel anytime before from Manage billing). One trial per person, not per venue: anyone who has had a subscription before is offered a plain Upgrade. The badge shows "Pro · free trial until …" during the trial. Built and tested in Stripe test mode, but switched off: Pro is free during the beta ([go-live checklist](docs/billing-go-live.md)) |

## Testing

**1,299 automated tests**, run with [Playwright](https://playwright.dev):

| Layer | Count | What it covers |
|---|---|---|
| Unit tests | 366 | The costing engine (every category, unit conversions, rounding, bad inputs), the one number reader used by every field, price-list validation, cocktail save/load conversion, Menu check-up math (cost %, sorting, repricing gain), invoice cleanup and matching (sizes, case prices, AI replies), bottle-list import (Google link checks, spreadsheets to text, splitting long lists), billing rules, the free trial (who gets one, what Checkout is asked for), the Stripe webhook (including forged signatures), keeping sign-in tokens out of analytics, spotting in-app browsers (Instagram, Facebook, TikTok), voice counts (tenths, loose cans, a bottle said twice) the demo's in-browser count reader, who counts as arriving from Instagram (the before-paint script is checked against the same cases), the built-in sample invoice and bottle list (what they match, which drinks the rises push over target), batch math (equal parts in a 750 ml is 250 ml each; water, dashes, bottles needed, what's left for service), the batch sheet's amounts and steps, and The Pass's glances (beverage cost % between two counts: $89.60 used on $420 of sales is 21.3%) |
| End-to-end tests | 311 × 3 browsers = 933 | Real user flows in **Chrome, Firefox and Safari (WebKit)** |
| API tests | 7 × 3 browsers = 21 | The real payment, invoice, import, sales-report and report routes refuse signed-out requests and forged webhooks |
| Live smoke test | 7 | The acceptance tests run against the production site after a deploy (`npm run test:live`) |
| Database rules | 5 scripts | Run every migration on a local Postgres and act as two signed-in users: nobody sees another account's counts or deliveries, nobody can flip the Pro switch, once it's on only Pro can save, deliveries only go to your own bottles and disappear with them, every account gets a first venue, and nobody can put a bottle or a delivery into someone else's venue the beta's end date locks counting to Pro, a Pro code opens every venue on its account until its last day, and nobody sees anyone else's code or the feedback ([inventory](supabase/tests/inventory_lock.sql), [deliveries](supabase/tests/deliveries.sql), [venues](supabase/tests/venues.sql), [launch](supabase/tests/launch.sql), [team](supabase/tests/team.sql): 83 checks as an owner, a Manager, Staff and an outsider, counts in progress included, and proven to fail if Staff were allowed to edit) |
| Manual tests | 21 | Invoice scanning with the real AI: blurry, rotated, dim and multi-page invoices, with an answer key ([docs/manual-tests](docs/manual-tests/invoice-scanning.md)). Bottle-list import: cost vs menu price, case prices, several tabs, Google links ([checklist](docs/manual-tests/bottle-import.md)). POS sales report: items not dollars, totals and food skipped, short names matched ([checklist](docs/manual-tests/sales-report.md)). Count by voice on real phones ([checklist](docs/manual-tests/voice-count.md)) |

**How the tests are built**
- **Acceptance tests came first.** The original 7 tests (e.g. *"Buffalo Trace at $28/750 ml costs $1.10/oz and $1.66 per 1.5 oz pour"*) were written before the app existed. The app was built until they passed.
- **Known-answer math.** Every money figure is checked against a hand-calculated value. Money stays unrounded inside the engine and is only rounded for display, so rounding can't compound.
- **Signed-in flows without a real inbox or database.** Tests put a fake session in the browser and answer Supabase's API with in-test fakes (`page.route`), covering save, update, delete, cocktail sync and first-sign-in migration.
- **Feedback becomes tests.** When a tester asked for spirits, wine and sake to be separated and grouped by type, the change shipped with tests for it.
- **Tests stay out of analytics.** The analytics script ignores automated browsers (`navigator.webdriver`), so test runs never count as visitors.

### Bugs found and fixed (the useful part)

1. **Stale lock file.** 21 browser tests failed with "Executable doesn't exist." Every failure had the same setup error and none had wrong numbers, so the problem was the environment, not the app. The cause was an interrupted browser download that left a `__dirlock` file, which made every later install wait forever. Deleting the lock and reinstalling fixed it.
2. **Database permission error the mocks couldn't catch.** All unit and mocked tests passed, but the first real sign-in failed with `permission denied for table price_items`. Newer Supabase projects don't grant table access automatically. I added the `grant` to the setup SQL, so a fresh environment works the first time. **Mocks prove your code; only the real system proves your setup.**
3. **Duplicate cocktails caught by a test.** On first sign-in, device cocktails move into the account. A test found that a double page load uploaded two copies of the example, because each load created a new random id. Fixed by uploading one stable device list (same ids, so a second upload can't duplicate), with a regression test that reloads the page.
4. **Silent email validation on phones.** The browser's built-in email check blocked the form without showing the app's error message. The test failed because the message never appeared. Fixed with `noValidate` so the app's own message always shows.
5. **Deployed code before the database update.** A new release read a `format` column that didn't exist yet, so saved prices stopped loading on the live site. No data was lost. I ran the migration and the site recovered without a redeploy. Two changes since: migrations run **before** the push (see the checklist below), and database errors now show a plain message ("Shakewise is being updated. Your saved prices are safe.") instead of a raw SQL error.
6. **Safari-only flaky tests.** Three WebKit tests typed before React finished hydrating, so keystrokes were lost. The page now sets `data-hydrated="true"` once it's interactive, and every test waits for it (`tests/helpers.ts`).
7. **Cocktail builder was too small on phones.** A tester couldn't add bottles to a cocktail. Two causes: example bottles were never offered there, and the ingredient table (920 px wide) stretched the whole page, so phones zoomed out and the bottle picker became a tiny link. A CSS grid item defaults to `min-width: auto`; adding `min-w-0` fixed the page width, and on phones each ingredient is now a stacked card instead of a table row. Phone tests now check every tab at 360, 390 and 820 px.
8. **Cancelled plans didn't show an end date.** The first real test-mode cancellation kept showing plain "Pro". The code only read Stripe's `cancel_at_period_end`, but Stripe's billing page now records a cancellation as a `cancel_at` date instead. Both are now read (`planEndsAt` in `lib/billing.ts`), with unit tests for each. The fix also showed that a database error made a paying customer look unpaid ("Upgrade to Pro"); the app now says it couldn't check the plan instead, and reads `select('*')` so a column added later can't break it. Same lesson as #2: mocks built from the docs pass; the real service shows what it actually sends.
9. **Every invoice scan failed on the live site.** All tests passed because they mock the AI. The Vercel runtime logs showed the real cause: `tool_choice: type "tool" ... not supported for this model`. The newer model doesn't allow forcing a tool call, so reading now uses structured outputs (a JSON schema, where unknown values are `null` instead of guessed). Error messages now match the cause, so a server-side problem no longer tells the user to retake a good photo.
10. **A cost % could contradict its own label.** From a classmate's test plan: check a drink exactly at its target. Exactly-at-target was already right (including float sums like 1.3 + 1.1 + 0.2 = 2.6000000000000005, proved by removing the tolerance and watching the test fail). But 20.04% displayed as "20.0%" next to "Over target". Within 0.1 point of the target the app now shows two decimals (`formatPctVsTarget`).
11. **Target cost % edges didn't match the error message.** The message says 1% to 99%, but 0.5% and 99.5% were accepted (0.5% suggested a $331.25 pour). Both ends are now enforced inclusively (`isValidTarget`). Menu check-up also quietly swapped an invalid cocktail target (0%, 150%, blank) for 20% and labeled it as if the user chose it; it now says "target 20%, default" and points to the fix. Target labels no longer round 18.5% to 19%.
12. **Each screen read typed numbers its own way.** From a classmate's test plan: type the messy things people paste. A cocktail priced "$28.00" / "$13" showed 17% on the Cocktails tab but "Missing a cost" in Menu check-up. A menu price typed as "$14" was silently erased. "12,50" became $1,250 and "1,5" became 15 (100× and 10× money errors). In invoice review, typing 27.75 key by key saved **2775**, and "$27.75" became NaN. Every field now uses one reader (`parseAmount`): it accepts "$", spaces and thousands commas, refuses anything ambiguous with a plain message ("Use a period for cents…"), and never guesses. Adding a bottle that is already on the list now says so instead of making a duplicate, and names stop at the 120 characters the database keeps instead of being cut off silently.
13. **Signing out reached further than it should, and the email link outlived its use.** From a classmate's test plan: sign in on two devices, sign out, press Back. "Sign out" used Supabase's default `global` scope, so signing out on a shared bar laptop also signed you out on your phone; it now signs out this browser only. After the email link signed you in, the library cleared the address with `location.hash = ''`, which adds a history entry: **one press of Back put the sign-in tokens back in the address bar**. The app now reads the link itself and removes it with `history.replaceState`. An expired or reused link used to do nothing; it now says so and opens the email form. Also fixed: an edit made in the 0.7 s before signing out was sent after the sign-out and lost; a tab that missed a sign-out (hidden, or restored by Back) kept showing the price list; a second device only saw new bottles and cocktails after a reload; and changing a bottle deleted on another device showed a raw database error. Each has a test that plays it out.
14. **Every field made iPhones zoom in.** From a classmate's test plan: try it on a small phone, sideways, with the keyboard up. Nothing scrolled sideways, but every input used 12–14px text, and iPhone Safari zooms the whole page in when you tap a field under 16px (and leaves it zoomed). On touch screens every field is now 16px. Seven buttons were under the 24px minimum tap size (Sign out, Use this price, the dialog close buttons, Remove ingredient, + Add ingredient, Scan a different invoice). On a phone held sideways, invoice review showed about one line; the description now steps aside there. On a 320px phone the Menu tab was off the edge. Dialogs use `dvh`, the height Safari actually shows, so its toolbar can't cover the Save button. The phone tests check every tab and dialog at four screen sizes, and fail if the 16px rule is removed. Also fixed: the `signed_in` analytics event fired every time a tab was shown again (146 "sign-ins" from 3 people).
15. **Invoice lines that distributors really send were saved at the wrong price.** From a classmate's test plan: invoice edge cases. A case of wine with no bottle count was ticked at **$144 a bottle** (12× too high), and a beer case did the same per can. A $0.00 "free goods" line was ticked and would have made every drink using that bottle look free. Credits like "(27.75)" were unticked but unexplained. The same bottle twice on one invoice ticked every copy, and the second failed to save. A size of 1.75 (meant as litres) was accepted as 1.75 ml. The worst: **"Jameson Black Barrel" at $38 overwrote your "Jameson" at $27**, because one name contains the other. A similar name is now trusted only at a similar price (within 25%); otherwise the review asks "Is this your Jameson?", and you can overrule it either way. A dropped connection now says so instead of showing the browser's "Load failed". Reading quality itself (blur, rotation, several pages) needs the real AI, so it has a manual checklist with test invoices.
16. **An uploaded spreadsheet's rows would have reached the AI with a hidden character on each.** Caught by the import tests before release. Browsers send line breaks in form fields as `\r\n` (the HTML form rules), so splitting the text on `\n` left a stray `\r` at the end of every row and column heading. The splitter now accepts both, and a unit test sends Windows line breaks on purpose.
17. **The first live import left a keg unsaved.** The test workbook's Beer tab lists "Lagunitas IPA, Pack: 1/6 bbl". The AI read the "Pack" column as a case with no can count, so the line came back unticked, and 14 of 15 bottles were saved. Three fixes: any beer of 5 L or more without a can count is now treated as a keg whatever the AI called it (only beer: a 5 L box of wine stays a bottle); both AI prompts say barrel fractions are kegs even in a Pack or Case column; and review shows **1/2, 1/4, 1/6 barrel** buttons for any keg, so a missing keg size is one tap. Keg sizes within 1% of a standard keg snap to it, so they match the buttons.
18. **A visitor tapped "Import bottle list" four times and left.** Found in the analytics, not by a test: a visitor from the Instagram link in bio, on an iPhone and signed out, tapped it four times in ten seconds, reloaded twice and left without entering an email. Signed out, the button only swapped the header's sign-in button for an email box. Nothing appeared near the button, and nothing said why. Now **Import bottle list** and **Scan an invoice** always open their dialog; signed out, it says what the feature does and has the email sign-in inside, and entering the code opens the file picker in the same place. Tests cover the dialog on four phone sizes and the full sign-in in the dialog.
19. **Importing the same sheet twice saved a bottle twice.** The second import of the test workbook reported 2 new bottles instead of 1. The AI writes a name slightly differently between reads ("Maker's Mark" one time, "Makers Mark" the next), and matching turned an apostrophe into a space, so the two looked like different bottles. Names now compare without apostrophes (straight or curly), with a test that matches "Maker's Mark" to a saved "Makers Mark".
20. **"I confirmed the email but nothing happened."** Found in analytics: a visitor from Instagram asked for a sign-in link inside Instagram's own browser. Tapping the link in the Mail app opened Safari and signed *Safari* in, while the Instagram page they returned to stayed signed out. The same analytics showed a second problem: the link's sign-in tokens were being recorded with the page address. Now (1) the tokens are moved out of the address before analytics starts, and stripped from every event as a backstop; (2) in Instagram, Facebook, TikTok and similar in-app browsers, the "check your email" step says the link will open elsewhere and puts the cursor in the code box; (3) a link that works says "You're signed in" on the page it lands on.
21. **The sign-in notes said more than happened.** The full test of the live site found two: after signing in, "Saved 2 bottles from before you signed in" counted a bottle that was already on the list (that one keeps its saved price and wasn't saved again), and "Sign in to keep them on every device" didn't say that an account that already has cocktails keeps its own. Both now say exactly what happens, and the test that had the old count written into it was corrected.
22. **Visitors stopped at a sign-in box before seeing anything.** Analytics, Nov 30 to Dec 3: of 66 real visitors (bots and test browsers removed), 5 opened Inventory and every one stopped at "Sign in to count inventory"; one tapped Import four times and closed the sign-in each time. Inventory now opens a demo bar to count right away, and asks for the email at Save.
23. **A test that only Safari's engine refused.** The Google / Apple test faked Google with a 302 redirect. Chrome and Firefox passed; WebKit failed with "Cannot fulfill with redirect status: 302", a Playwright WebKit limit, not an app bug. The fake now answers with a small page that sends the browser back, which works in all three. Found by running the full three-browser suite on the Mac, not just Chrome.
24. **The demo count vanished at sign-in.** A guest counted the Inventory demo, tapped Save, signed in, and landed on an empty account that only said to add bottles first: the counting they'd just done was gone, and the gate had promised "Save your counts". Now an empty account shows the ways in as buttons (Import your bottle list, Scan an invoice, + Add a bottle) and offers "Keep the demo bar and my count": the 11 example bottles go on the list and the count picks up where it was. The gate's wording says what really happens.
25. **Signed in, but sent to the wrong screen.** Found testing the live site: tapping Continue with Google from the Inventory demo ("Count your own bar") came back on Costing, so the visitor had to find Inventory again at the moment they were ready to count. The email link did the same. Google, Apple and the link all return as a fresh page; now the app remembers a sign-in started in Inventory (for an hour, in this browser) and opens Inventory when it comes back. Sign-ins started anywhere else still land on Costing.
26. **The one keen visitor wanted to see the result, not make an account.** Analytics, Dec 3 to 4: a visitor tried the Inventory demo, then tapped Import (sign-in), started Google and came back without finishing, then tapped Scan an invoice three times, got the sign-in form each time, and left. Scanning and importing now offer a built-in sample first, in the same review screen, so the result comes before the account. A test also caught the samples sharing one copy of the demo bar, so editing a price in one try would have changed the next; each try now starts fresh. On a phone held sideways the new sample box pushed the email field just off screen (the phone tests' 100%-visible check); it folds to one row on short screens.
27. **Upload sales report did nothing when signed out.** Reported by hand: the toolbar button switched to the Inventory demo, which ignored the request, so nothing about sales appeared, and pressed while already on Inventory the screen didn't change at all. The test only checked that the demo showed. Signed out, the button now opens a **Sales from your POS** card at the top of the demo (what the report does, why it needs your own counts, and the sign-in), scrolled into view on every press. A sign-in started there returns to Inventory.
28. **"Makes 10 drinks (11.0)".** The first batch test for a 750 ml Old Fashioned passed while saying that: 10.97 drinks were rounded down to 10, beside a figure that rounds to 11. The 11th pour is only a splash short, so within 5% of a whole drink now counts as one ("Makes 11 drinks"). The test had been written to match what the screen said; it now states the answer a bartender expects. In the same round the phone checks caught that a seventh tab (Batches) pushed Menu off a 390 px screen; the tabs now sit in two rows on phones.
29. **Venues: five things the tests caught before anyone saw them.** Moving every bottle, cocktail and count under a venue touched most of the app, and the existing tests found the slips. (1) The price list said "loading" forever: its ready check still compared against the account alone, not account + venue. (2) Tests leaked into each other: the fake venue was one shared object, so one test opening Inventory made the next test open there too; each test now gets its own copy. (3) Signing in mid-task started the page over, closing the Import dialog and dropping a report waiting to be sent, because the signed-in page sat in a different place in the tree; it now keeps its place, and only switching venues starts fresh. (4) Bottles from before signing in were counted wrong ("1 was already on your list" instead of "Saved 1"): React runs effects twice in development, and the second run moved them again. They're now claimed by the first run. (5) On a 320 px phone The Pass scrolled sideways (a long venue name) and its Open link was 20 px tall; the phone tests now cover The Pass, adding and editing a venue at four screen sizes.

### Release checklist

1. Run any new `supabase/*.sql` file in the Supabase SQL Editor **first**
2. `npm test`: everything passes in all three browsers
3. `git push` (Vercel deploys automatically)
4. `npm run test:live`: smoke test the live site

## Tech stack

| Piece | Tool |
|---|---|
| App | [Next.js 16](https://nextjs.org) (App Router) + TypeScript + Tailwind CSS |
| Accounts and data | [Supabase](https://supabase.com): email-link auth, Postgres with row-level security |
| Analytics | [PostHog](https://posthog.com): page views plus a typed event contract (`src/lib/analytics.ts`) |
| Hosting | [Vercel](https://vercel.com): every push to `main` deploys |
| Testing | Playwright (unit + end-to-end, 3 browsers) |

## Project structure

```
src/
  lib/costing.ts          The costing engine (pure math, fully unit-tested)
  lib/price-list.ts       Saved bottles: validation + database calls
  lib/cocktails.ts        Cocktail specs: device storage, account sync, conversion
  lib/analytics.ts        Every tracked event and its properties, in one typed list
  lib/billing.ts          Plan rules and the Stripe webhook logic (pure, unit-tested)
  lib/invoice.ts          Cleans what the AI read and matches it to saved bottles
  lib/bottle-import.ts    Bottle-list import: Google links, spreadsheets to text, parts
  lib/price-alerts.ts     Which drinks a price rise pushed over target
  lib/deliveries.ts       What invoices brought in, for the next count's Received
  lib/spec-sheet.ts       Recipe cards for staff, and their PDF
  lib/batches.ts          House-made recipes: batch cost, yield, cost per oz
  lib/batch-plan.ts       Batching a cocktail: container, dilution, every amount and cost
  lib/batch-sheet.ts      The team's batch sheet: amounts, steps, and its PDF
  lib/sales-report.ts     POS sales reports: matching items to your drinks
  lib/voice-count.ts      Count by voice: amounts heard → full + tenths, matched to the list
  lib/inventory-demo.ts   The signed-out Inventory demo: example bar + in-browser count reader
  lib/sign-in-providers.ts  Google / Apple sign-in: which buttons show where
  lib/arrival.ts          Who arrived from Instagram (and the before-paint script)
  lib/tool-events.ts      Opening Import / Scan / Add a bottle from other screens
  lib/return-to.ts        After a sign-in: back to Inventory, or The Pass if it started from the header
  lib/venues.ts           Venues: list, add, rename, delete, which one is open in this browser
  lib/pass.ts             The Pass's glances: beverage cost % between counts, last cocktail or batch
  lib/server/venue.ts     Which venue an API request is for (only ever one of yours)
  components/ThePass.tsx  The Pass (with VenueGate and VenueProvider around the app)
  lib/role.ts             Manager or bartender, kept on the account
  lib/sample-invoice.ts   The built-in sample invoice and bottle list (no AI, never saved)
  lib/server/stripe.ts    Server-only Stripe and Supabase admin clients
  app/api/                Checkout, billing portal and Stripe webhook routes
  components/             Calculator screens, sign-in, sync hooks
supabase/                 Database setup SQL (tables, grants, row-level security)
tests/
  unit/                   Engine and data tests (no browser)
  *.spec.ts               End-to-end tests (Chrome, Firefox, Safari)
  helpers.ts              Waits for the page to be interactive before typing
```

## Run it locally

```bash
npm install
npx playwright install        # test browsers
npm run dev                   # http://localhost:3000
npm test                      # all 536 tests
npm run test:unit             # engine tests only (fast)
npm run test:live             # smoke test the live site
```

The free calculator works without any setup. For accounts and analytics, create `.env.local` with:

```
NEXT_PUBLIC_SUPABASE_URL=...
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=...
NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN=...
```

Then run the `supabase/*.sql` files in order (001 to 009) in the Supabase SQL Editor. All three values are public browser keys; data is protected by row-level security, so each account can only read and change its own rows.

### Payments (Stripe)

Pro is free during the beta. The payment code is in place and tested, and stays off until `NEXT_PUBLIC_BILLING_ENABLED=true`. New accounts get a 30-day free trial (`PRO_TRIAL_DAYS` in `lib/billing.ts`); the full launch steps are in [docs/billing-go-live.md](docs/billing-go-live.md).

| Variable | Where | Secret? |
|---|---|---|
| `STRIPE_SECRET_KEY` | Vercel (Sensitive) and `.env.local` | **Yes** (`sk_test_` while testing) |
| `STRIPE_WEBHOOK_SECRET` | Vercel (Sensitive) | **Yes** (`whsec_`) |
| `SUPABASE_SECRET_KEY` | Vercel (Sensitive) | **Yes** (`sb_secret_`) |
| `STRIPE_PRICE_ID` | Vercel and `.env.local` | No |
| `NEXT_PUBLIC_BILLING_ENABLED` | Vercel, only when charging | No |
| `ANTHROPIC_API_KEY` | Vercel (Sensitive) and `.env.local` | **Yes** (`sk-ant-`), for invoice scanning (about 4¢ per invoice with Claude Sonnet 5.5) and bottle-list import (a few cents per 80 rows) |
| `RESEND_API_KEY` | Vercel (Sensitive) | **Yes** (`re_`), for emailing Menu check-up reports from `reports@shakewise.app` (5 per account per day) |

- **Try it before launch:** open the site with `?billing=preview` (only your browser sees the trial button; `?billing=off` hides it). Start the trial with Stripe's test card `4242 4242 4242 4242`.
- **How it works:** Upgrade → `/api/billing/checkout` (checks the Supabase sign-in) → Stripe Checkout → Stripe calls `/api/stripe/webhook` (signature checked) → the `subscriptions` table → the app shows Pro. Signed-in users can only read their own subscription row; only the server can write it.
- **Before real charges:** move Vercel to Pro (Hobby is non-commercial), switch to live Stripe keys, and set `NEXT_PUBLIC_BILLING_ENABLED=true`.
- **Make inventory Pro-only** at the same time, in the Supabase SQL Editor: `update public.app_settings set inventory_requires_pro = true;` (the app locks it as soon as billing is on; this makes the database refuse it too).
- **Searwise shares this Stripe account and the `subscriptions` table.** Each subscription's metadata says which app it's for (`product`: `shakewise`, `searwise` or `bundle` for both, $69); this webhook stores it (`supabase/017_products.sql`, run before deploying). A Searwise-only plan doesn't give Shakewise Pro; the bundle does. Rows with no product are Shakewise. A venue on Searwise Pro adds Shakewise from Searwise (one subscription, switched to the bundle price).

## Roadmap

- [x] Costing engine and free calculator
- [x] Live on Vercel with analytics
- [x] Accounts, saved price list, linked and synced cocktails
- [x] Custom email sending for sign-in links
- [x] Pro plan with Stripe (built, free during the beta)
- [x] 30-day free trial, card up front (built, in test mode)
- [ ] Turn on paid plans once testers want them ([checklist](docs/billing-go-live.md))
- [x] Invoice photo/PDF reading with a confirm step
- [x] Menu check-up: grade every drink against its target, worst first, with a one-tap fix
- [x] Inventory (Pro): counts in tenths, stock value, pars and order list, variance against drinks sold
- [x] Download inventory and the menu as PDF or Excel (Pro)
- [x] Import an existing bottle list from Excel, CSV, PDF or Google (Pro)
- [x] Price-rise alerts after an invoice, with one-tap fixes (Pro)
- [x] Printable staff spec sheets (Pro)
- [x] House-made syrups, infusions and batches as ingredients
- [x] Upload a POS sales report for Inventory variance (Pro)
- [x] Count inventory by voice (Pro)
- [x] Continue with Google / Apple (built; switch on after setup)
- [x] Instagram visitors open on "Count your bar by voice. Try it →"
- [x] Fill "received" from scanned invoices automatically (Pro)

---

Example bottle prices in the app are for illustration only.
