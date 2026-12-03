# Manual test: count by voice

The automated tests fake the speech-to-text and the AI. This checklist uses the real ones, on a real phone. About 10 minutes.

**Setup:** add these to your price list if they aren't there: Tito's Handmade Vodka (1 L), Campari (1 L), Buffalo Trace (750 ml), Maker's Mark (750 ml), and a beer keg and a beer case. Inventory → Start a count.

| # | Where | Say (tap **Start counting** first) | Expect |
|---|---|---|---|
| 1 | iPhone, Safari | "Tito's, three and a half. Campari two." | Words appear as you talk. Fill in my count → Tito's 3 + .5 open, Campari 2 |
| 2 | iPhone, Safari | "Buffalo Trace one, point four. Maker's one, a quarter." | Buffalo Trace 1 + .4, Maker's Mark 1 + .3 (a quarter rounds to .3) |
| 3 | Any | "Tito's two in the well." pause 5 seconds, then "Tito's three in back." | Listening carries on after the pause. Tito's 5, "said 2 times, added up" |
| 4 | Any | "Modelo keg, point six. Miller Lite two cases and six." | Keg .6 open; case 2 + 6 loose |
| 5 | Any | "Grey Goose one." (not on your list) | "Not on my list", skipped unless you pick a bottle |
| 6 | Any | Say it fast and run-on: "titos three campari two bt one" | All three matched (BT = Buffalo Trace) |
| 7 | Android, Chrome | Repeat #1 | Same result |
| 8 | Firefox, or Instagram's browser | Tap the box, use the keyboard's mic | "This browser can't listen here" note shows; keyboard dictation fills the box; Fill in works |
| 9 | Any | Deny the microphone when asked | Plain message about allowing the mic; typing still works |
| 10 | Any | After Fill in, check the sheet, then **Save count** | Counts saved; Received and par untouched |

**Results:** write the date, phone and browser, and anything misheard or mismatched (with what you said), as a new row in the README's bug list if it's a bug.
