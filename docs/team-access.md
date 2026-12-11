# Team access: shipping it

Built Dec 9, 2026, to ship **after the IMG demo**. Nothing changes for anyone until a link is shared.

## What it does

- **Owner** (whoever made the venue): everything, plus billing, roles and deleting the venue.
- **Manager**: changes prices, cocktails and batches, counts, and makes **Staff** links.
- **Staff**: sees prices, specs and batches, counts inventory and fixes their own counts. Changes nothing else.
- Links come from The Pass → **Edit · Team**. A link works for 7 days for anyone who opens it, until it's turned off.
- Pro belongs to the venue: the team uses the owner's plan (or the owner's Pro code). Only the owner can pay.

The rules live in the database (`supabase/019_team_access.sql`); the app only hides what a role can't do.

## Ship steps (in this order)

Already done on the live database: `017_products.sql` (Searwise) and `018_server_venue_grants.sql` (Dec 11).

1. **Run the migration first.** Supabase → SQL Editor → New query → paste all of `supabase/019_team_access.sql` → Run.
   It's safe to run on the live site before the code: the current app keeps working the same for everyone.
2. **Check it landed** (this is the check that would have caught the missing `006` on Dec 9):
   ```sql
   select to_regclass('public.venue_members') is not null as members,
          to_regclass('public.venue_invites') is not null as invites,
          to_regprocedure('public.accept_venue_invite(text)') is not null as join_fn;
   ```
   All three should be `true`.
3. **Push the code** from VS Code:
   ```
   git add src tests supabase README.md docs
   git commit -m "Team access: invite links, Manager and Staff roles"
   git push
   ```
4. **Try it on the live site** (5 minutes):
   - On The Pass, open **Demo Bar → Edit · Team → Make an invite link** (Staff). Copy it.
   - Open the link in a private window and sign in with a second email.
   - It should say "You joined Demo Bar as Staff", open Demo Bar, and show the Staff line with no Add a bottle / Scan / Import buttons.
   - Cocktails: the fields are greyed out. Inventory: **Start a count** works.
   - Back on your own account, the team list shows the second email. Remove them, or have them **Leave this venue**.

## Tests

- Database: `createdb swtest5 && psql -d swtest5 -f supabase/tests/team.sql` → `failures 0 | checks 76`.
- Unit: `tests/unit/team.spec.ts` (roles, links, the server's venue and Pro checks).
- Browser: `tests/team.spec.ts` (owner's panel, joining signed out and signed in, Staff limits, Manager, leaving).

## Not in this version

- Email invites (links only; text them).
- Moving a venue to a new owner.
- Two people editing the same cocktail at once: the last save wins, as on two devices today.
