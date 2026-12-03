# Lessons learned (each cost real time once)

## Stripe
- **Mocks hide wrong endpoints.** The Captain upgrade failed in the sandbox because the code called `/invoices/{id}/finalize_invoice`; the correct call is `POST /invoices/{id}/finalize`. Unit tests with a mocked Stripe passed. Run every new Stripe flow once against the real sandbox.
- **Sandbox and live differ.** Different keys, price IDs, lookup keys (the club used `_live_v1` suffixes), and **different webhook signing secrets**. Live mode in code ignores price overrides so sandbox IDs can never leak into live charges. Keep that guard.
- **Live signing secret** is only revealed in the live dashboard (Developers > Webhooks > endpoint). The Stripe phone app hides Developers; use dashboard.stripe.com in a mobile browser.
- **Environment changes need a redeploy.** Setting `LIVE_PAYMENTS_ENABLED=1` or a secret does nothing until the next Production deployment. Do both env changes first, then one redeploy.
- **Real charges need three things at once:** Production deployment, `LIVE_PAYMENTS_ENABLED=1`, and a live key. Preview never charges.
- **A 100% first-month coupon makes the first invoice $0.** First revenue arrives at month two, on annual plans, or from an add-on. Do not read a $0 first invoice as a failed payment, and tell the owner up front.
- **GA4 `purchase`** may not be markable as a key event until it has been processed after the first live purchase. Plan to finish it the next day.
- **Billing mode "flexible"** on new subscriptions is Stripe's current default and is fine.
- Entitlement must follow live subscription state (`active`/`trialing`), not just a completed Checkout Session, and the webhook must handle `subscription.updated` and `.deleted`.
- Stripe-side cancellations (dashboard, failed renewal) arrive only by webhook. Answer 500 if an email fails so Stripe retries, and keep per-email sent markers so retries do not double-send.

## Database (Neon Postgres)
- **BIGINT ids arrive in JavaScript as strings.** The admin "Award badge" button returned "Bad request" because the server tested `Number.isInteger(id)` on the string `"30"`. Coerce ids with `Number()` on the server and test with realistic string ids.
- The build script (`vercel-build`) creates and alters tables on every deploy; a bad SQL line fails the build loudly, which is what you want.
- Test rows pile up fast. Keep an owner-only **Clear test members** tool (keeps listed ids, counts first, asks to confirm) and clear before launch. Rows carry an `environment` marker so production queries filter out previews.

## Vercel (owner is on on-demand billing)
- Every push builds a preview and every merge to `main` builds production. Batch commits and PRs.
- Set the Ignored Build Step so docs-only commits skip builds. `[skip ci]` in a commit message did NOT stop a build.
- **Hobby plan allows 12 serverless functions.** Add new endpoints as `action=` routes inside `lib/account-api.mjs`, not as new files in `api/`.
- A preview deployment can be promoted or redeployed to Production by hand. If that happens, merge the PR right after so `main` matches; otherwise the next build from `main` silently reverts it.
- The Vercel dashboard security finding was reviewed and consciously left open by the owner; record such decisions in `docs/LAUNCH-STATUS.md`.
- **Search Console: use the HTML tag method, not the file method.** With `cleanUrls` on, a verification `.html` file gets redirected and Search Console will not follow it. A rewrite from the `.html` path to a text file returned 404 in production. Put the meta tag in `index.html` instead. `robots.txt` and `sitemap.xml` served fine as plain root files.
- Revoke any "Protection Bypass for Automation" key and the sandbox webhook's bypass URL once sandbox testing ends.

## Signup flow and UX
- **Returning from Stripe (Back or cancel) restarted the quiz and lost typed details.** Save quiz pass, contact fields, plan and terms to `sessionStorage`, restore on load, clear after a paid signup.
- **Never send a logged-in member to the public quiz.** After RSVP and similar actions, return to their portal view. Members on phones expect the Android back arrow and left swipe to go back one screen (use `history.pushState` with a hash per detail view and a `popstate` handler, plus a visible back control).
- When a Captain (add-on holder) steps down, their games stay on the calendar flagged "needs a Captain" rather than disappearing.
- SMS consent stays an optional, unchecked checkbox. Pre-checked boxes are not valid consent, and consent cannot be a condition of membership. Ask counsel whether account and game notices count as transactional.
- Do not tell members to email proof screenshots forever; plan the in-app upload and update all wording together when it ships (join page, welcome email, Terms, FAQ, portal).
- Hero carousel: first slide gets `fetchpriority="high"`, others `loading="lazy"`; renumber the slide labels ("1 of 6") when reordering.

## Working with the owner
- The owner often works from a phone and sometimes on a voice call. One next step at a time, plain words, say who does each step. Voice transcripts can arrive fragmented, so confirm a half-heard instruction before acting, and never treat an unclear fragment as approval to merge or go live.
- Standing approvals: sandbox only until "go live"; the owner merges PRs unless he says "merge it"; never print secrets; env var values are never read.
- Do not store or reuse a password typed into chat; tell the owner to change it.
- Ask before deleting rows or resources; the Clear test members tool shows the count first for that reason.

## Testing technique that worked
Serve the repo with `python3 -m http.server`, drive pages with Playwright at 430px width, and mock API routes (`**/api/account?action=...`) to check UI states without a database. Pair that with `npm test` and real-sandbox runs for anything that talks to Stripe.
