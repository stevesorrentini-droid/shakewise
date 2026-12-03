# Turning on "Continue with Google / Apple"

The buttons are built and tested, and stay hidden until you switch them on. Do Google first: it's free and takes about 15 minutes. Apple needs a paid Apple Developer account ($99 a year) and a new secret key every 6 months.

Never paste a client secret or a `.p8` key into chat, a ticket or a commit. Type them straight into Supabase.

## Google (about 15 minutes, free)

1. **Supabase → Authentication → Sign In / Providers → Google.** Copy the **Callback URL** it shows (it ends in `/auth/v1/callback`). Leave this tab open.
2. **Google Cloud Console** (console.cloud.google.com) → create a project called **Shakewise**.
3. **APIs & Services → OAuth consent screen** (Google Auth Platform → Branding):
   - App name **Shakewise**, your support email, and the home page `https://www.shakewise.app`.
   - Authorized domain: `shakewise.app`.
   - Data access / scopes: only `openid`, `.../auth/userinfo.email` and `.../auth/userinfo.profile`. With only these, Google doesn't need to review the app.
   - Audience: **External**, then **Publish app** (so it isn't limited to test users).
4. **Clients → Create client → Web application**, name it "Shakewise web".
   - Authorized JavaScript origins: `https://www.shakewise.app`
   - Authorized redirect URIs: the Callback URL from step 1.
   - Create, then copy the **Client ID** and **Client secret**.
5. **Back in Supabase → Google:** turn it on, paste the Client ID and Client secret, Save.
6. **Supabase → Authentication → URL Configuration → Redirect URLs:** make sure `https://www.shakewise.app/**` is listed (the email link already needs it).
7. **Try it in your browser only:** open `https://www.shakewise.app/?signin=google`, tap **Sign in to save your prices → Continue with Google**, and pick your account. You should come back signed in with "You're signed in".
8. **Turn it on for everyone:** Vercel → Settings → Environment Variables → `NEXT_PUBLIC_AUTH_PROVIDERS` = `google`, then **Redeploy**.

## Apple (needs an Apple Developer account)

1. **developer.apple.com → Certificates, IDs & Profiles:**
   - **Identifiers → App IDs:** create one (e.g. `app.shakewise`) with **Sign in with Apple** ticked.
   - **Identifiers → Services IDs:** create one (e.g. `app.shakewise.web`), tick **Sign in with Apple**, Configure: primary App ID from above, domain `www.shakewise.app`, return URL = the Callback URL from Supabase → Apple.
   - **Keys:** create a key with **Sign in with Apple**, download the `.p8` file once and keep it safe. Note the **Key ID** and your **Team ID**.
2. **Supabase → Authentication → Providers → Apple:** turn it on and fill in the Services ID, then generate the **secret key** with the Team ID, Key ID and `.p8` file (Supabase's Apple page has the generator). Save.
3. **Set a calendar reminder for 5 months from today:** Apple's secret key stops working after 6 months, and Apple sign-in fails until you make a new one the same way.
4. Try it with `?signin=google,apple`, then set `NEXT_PUBLIC_AUTH_PROVIDERS` = `google,apple` and redeploy.

Apple only shares the person's name the first time, and lets them hide their real email (you get a private relay address that forwards to them). Both are normal.

## What visitors see

| Where | Buttons |
|---|---|
| Safari, Chrome, any normal browser | Continue with Google · Continue with Apple · or your email |
| Instagram, Facebook, TikTok and other apps' own browsers | Continue with Apple · or your email, plus a note that Google needs Safari or Chrome (••• → Open in browser) |

Google refuses sign-in inside apps' own browsers on purpose (the "Error 403: disallowed_useragent" page), so the button is left out there instead of failing.

## Turning it off

Delete `NEXT_PUBLIC_AUTH_PROVIDERS` in Vercel and redeploy. Anyone who signed up with Google or Apple can still sign in with the email link and code for the same address. For an Apple private relay address, that only works if they use the relay address.
