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

## Meta Pixel and ads
- **Fire Lead on form submit, Purchase only after the server confirms payment.** Both are plain `fbq` calls in the page. Pause about 400 ms after Lead before redirecting to Stripe, or the browser can cancel the request. The ad objective Leads is only selectable after Meta has seen a Lead event.
- **Purchase must carry `value`, `currency` and an eventID.** The value comes from the server (`purchaseValue()` in `lib/stripe-checkout.mjs`, returned by `/api/checkout-status`): the first full period price before discounts (`amount_subtotal`), never $0, so a free first month does not zero out the conversion value. The real charge goes along as `charged_today`. eventID is the Stripe Checkout Session id, so a future server-side (Conversions API) send dedupes. Send no personal data. The first live Purchase went out with only `currency`; check Test Events for `value` before any Sales campaign.
- **Verify with Test Events in Meta Events Manager**: do one real signup and read the Purchase row (value, currency, event id, URL). Account creation is not a Meta event. Meta domain verification needs a custom domain; `*.vercel.app` cannot be verified.
- **Ads are made in Muse.** The owner uses Muse to build and run the Meta campaigns. Give him copy, images and a Muse-ready prompt; do not assume the agent or Claude in Chrome builds the campaign. Keep `docs/template/MUSE-PROMPT.md` filled in with the new business and paste it into Muse first.
- **Ad images**: build from an HTML template and Playwright at 1080x1350 (4:5) for the feed; photo on top, text below, never text over faces. Say "ultimate frisbee", never "ultimate". No specific meetup time in ads. Always UTM-tag every link.
- **Copy check before ads run:** reread the site and ads for anything that could read as innuendo (nap-time, "squad", "pin drop"). The owner's spouse caught it; make a tone pass part of go-live.
- **Cookies:** Texas has no cookie-banner law and small businesses are exempt from the Texas privacy act unless they sell sensitive data. The Privacy page must still name the Pixel, Google tag and Stripe cookies.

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
- Verify live pages without a shell: the Vercel `web_fetch_vercel_url` tool reads the production site when `curl` is blocked by the proxy. Browser steps go to Claude in Chrome as a prompt the owner runs.
- Park decisions on the post-launch list in `docs/LAUNCH-STATUS.md` the moment the owner says "for post-launch"; keep it the single source of what is waiting.
- Do not store or reuse a password typed into chat; tell the owner to change it.
- Ask before deleting rows or resources; the Clear test members tool shows the count first for that reason.

## Testing technique that worked
Serve the repo with `python3 -m http.server`, drive pages with Playwright at 430px width, and mock API routes (`**/api/account?action=...`) to check UI states without a database. Pair that with `npm test` and real-sandbox runs for anything that talks to Stripe.

- **A new `*.vercel.app` site is not indexed for days to weeks.** Search Console shows "Discovered - currently not indexed" and the Page indexing report says "Processing data". Nothing was wrong. Ship the SEO baseline (SEO-STANDARD.md) before the first ad, request indexing, and get a few real links to the site.
- **Autocomplete only works as research when read from a browser in the target area.** Suggestions follow the searcher's location; a phrase with no suggestions has almost no demand.
- **"pickup" is ambiguous in search** (pickup trucks, store pickup). Pair it with the sport or use "pick up" variants alongside it.
