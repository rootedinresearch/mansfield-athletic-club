# Launch status: START HERE

Living handoff for Mansfield Athletic Club (76063). Any agent or person picking this project up should read this file first, do the next unchecked item, and update this file in the same PR as the work.

**Goal:** first real sale (a paid Stripe subscription invoice greater than $0).
**Last updated:** 2026-12-02 (PRs #17, #18 and #20 are merged to `main`: review comments, roster/check-in, nearby-parks map, member billing portal, cancel reasons with owner and member cancel emails, Terms v7 and the Privacy page). Production build of #20 not yet verified by an agent.
**Real payments:** OFF. `LIVE_PAYMENTS_ENABLED` is not set. Do not turn it on without the owner's explicit approval.

## Where things live

| Thing | Value |
| --- | --- |
| Repo | `rootedinresearch/mansfield-athletic-club` (default branch `main`) |
| Hosting | Vercel project `mansfield-athletic-club`, team `greghladik-9753s-projects`, id `prj_agaZbyx8mlytviFkolzh64OKFKjB` |
| Database | Neon Postgres (`roster_signups` is the roster source of truth; filter `environment = 'production'`) |
| Email | AgentMail inbox `pickupgames@agentmail.to` |
| Stripe live | `acct_1UhgxU2d7IaqsvTi` (Mansfield Athletic Club). Webhook `we_1Uhhl32d7IaqsvTiLky84inE` |
| Stripe sandbox | `acct_1UhXtuGixHxSNN9B` ("citron-engine"). Webhook `we_1Uhi3cGixHxSNN9BBzJ6oVpn` |
| Do not touch | Garden Cheat Codes Stripe accounts (separate project, set up later on the owner's instruction) |

Detail: [payments-handoff.md](payments-handoff.md) (live catalog IDs, sandbox evidence), [captain-accounts.md](captain-accounts.md), [pickup-events.md](pickup-events.md).

## What is built and merged to `main`

- Age gate (ages 30 to 49 inclusive): quiz question 2 asks "Are you in your 30s or 40s?"; the form blocks a date of birth outside 30 to 49 before submitting, and the server re-checks it (`PROFILE` in `lib/qualify.mjs`; non-qualifiers are saved with `qualified = false`, no checkout or welcome email). The quiz is now 7 questions.
- About page: founder photo (`assets/founder-greg-hladik.jpg`, 1000px wide) in the site's grayscale/gold photo frame.
- Landing page, quiz, signup (`/join`), Stripe Checkout (monthly/annual, Captain add-on, Starting Lineup coupon).
- Entitlement follows live Stripe subscription state (active/trialing only), not just a completed Checkout Session.
- Webhook handles `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.updated`, `customer.subscription.deleted` (live and sandbox endpoints both have all four).
- Captain accounts: auto-invite after payment, login, password reset, billing-synced access.
- Pickup events: Captains post, owner approves via emailed `/review?token=` link, members RSVP ("I'm in"), paid-member-only counts, anti-flood limits, daily/weekly digests via Vercel cron.
- Event scheduler: calendar date picker, 15-minute steps, 5 AM to 11 PM Central. Member Login link on the home page.
- Pin picker: larger map (Enlarge/Shrink button) plus a "Nearby parks and trailheads" list for the current map view. Data comes live from OpenStreetMap (Overpass API, queried from the Captain's browser, `assets/map-places.js`); nothing is hardcoded. Tapping one sets the pin and location name.
- Owner review (`/review?token=`): a comment box on approve (optional) and reject (required). The Captain is emailed the decision, the comment and a link to the request in their portal (`/portal#ev-<id>`). Rejected requests show the reason in the portal with "Edit & resubmit" (prefills sport, place, pin and notes).
- Members see the Captain's name (first name + last initial) on each event, and a hover/tap list of attendees (first name + last initial). The public page still shows counts only, never names.
- Captain roster and check-in: each approved game (upcoming and the last 30 days) has a "Roster & check-in" panel with checkboxes. Stored in `event_rsvps.checked_in_at`. Needs the schema columns `events.owner_comment`, `events.decided_at`, `event_rsvps.checked_in_at`, which `npm run vercel-build` adds automatically.
- Live switch is code-complete and gated: live key is used only when `VERCEL_ENV=production` AND `LIVE_PAYMENTS_ENABLED=1` AND `LIVE_STRIPE_SECRET_KEY` is a live key.

- Portal desktop layout (2026-12-10): at 1024px and wider the member portal uses a left sidebar for the tabs, two-column cards, a month calendar beside the schedule list, and a two-column Captain form (details left, location and map right). Phone layout is unchanged. The Schedule tab has an **Add a pickup game** button: Captains go straight to the Captain form; other members get the one-tap Club Captain upgrade panel ($7/mo, charged today, via `/api/account?action=captain-upgrade`). CSS lives at the end of `assets/portal.css`; test in `tests/portal-desktop.test.mjs`.
- Member self-service (portal cards, API in `lib/account-api.mjs` and `lib/billing.mjs`, route `api/account.mjs`):
  - **Membership & billing:** plan and price, status, next payment date and amount, billing history with Stripe receipt links. All read live from Stripe for the signed-in member's own customer and subscription.
  - **Cancel membership:** stops renewal at the end of the paid period (`cancel_at_period_end`), so access continues until then (matches the Terms). It immediately removes the member from sessions that start after that date, emails a confirmation, and a **Keep my membership** button undoes it. New RSVPs and Captain-hosted games beyond the paid-through date are blocked while cancelling. When Stripe reports the subscription ended (`customer.subscription.deleted`), the member is removed from every remaining future session and any future games they host are cancelled (attendees emailed).
  - **Update card:** opens a Stripe-hosted Billing Portal session limited to card updates and invoice history (no cancel, no plan change). The portal configuration is found by metadata `mac_portal=mac_member_portal_v1` or created on first use. Sandbox config: `bpc_1UhuSnGixHxSNN9BlMobvO3A`.
  - **Change email:** requires the current password, emails a one-hour confirmation link to the NEW address, and only on clicking confirm updates the login, roster email and the Stripe customer's receipt email, signs out all sessions, and notifies the old address. Limit 3 requests per hour.
  - **Cancel reasons and alerts** (`lib/cancellations.mjs`, table `membership_cancellations`): the portal cancel opens a panel with an optional reason list (12 choices incl. "Prefer not to say") and comment. Every cancellation emails the member a confirmation AND emails the owner (`OWNER_ALERT_EMAIL`, `[TEST]` tag outside production, with a running tally of reasons). Cancellations that start in Stripe (dashboard, ended subscription) are caught by the webhook and send the same two emails once. One open row per member prevents duplicates; owner alerts are limited to one per member per 24 hours. If either email fails for a Stripe-side cancellation, the webhook answers 500 so Stripe redelivers and only the unsent email is retried (`owner_notified_at`, `member_notified_at`). Tally query: `SELECT COALESCE(c.reason,'no_answer') reason, COUNT(*) FROM membership_cancellations c JOIN roster_signups r ON r.id=c.member_id WHERE r.environment='production' GROUP BY 1 ORDER BY 2 DESC;`
  - The cancel reasons list uses scoped radio styling (`#cancelPanel` in `assets/portal.css`); the global `input{width:100%}` rule had stretched the radios.
  - **Terms v7** (`TERMS_VERSION 2026-12-01-v7`): cancel in the member portal at least 7 days before renewal (email fallback). The 7 days is policy text only; the portal does not block a later cancel (Stripe simply stops the next renewal if it has not been charged yet).
  - **Privacy policy** at `/privacy`, linked from every footer and set as the Billing Portal `privacy_policy_url`. Counsel review of Terms and Privacy completed (owner confirmed 2026-12-01).
  - Schema added by `vercel-build`: `membership_cancellations` (+ unique open-row index), `roster_signups.cancel_at_period_end`, `roster_signups.current_period_end`, `captain_tokens.new_email`.

## Task list to first sale (do in order)

Legend: **[OWNER]** needs dashboard access or a decision only the owner can make. **[AGENT]** a coding agent can do it.

### A. Finish sandbox verification
- [x] **[OWNER]** Full sandbox flow on Preview (signup, test card, owner alert, Captain account, post/approve event, RSVP). Owner reported 2026-12-01 that it all worked. (Runtime logs for the last 3 hours were empty when an agent checked, so the webhook 200 is owner-reported, not independently confirmed.)
- [ ] **[OWNER]** Re-test on the PR preview once the review-comments PR is merged or previewed: approve one request with a comment, reject one with a reason (confirm the Captain email and its portal link), check a roster and tick check-ins, open the map and tap a nearby park.
- [ ] **[AGENT]** Verify the Production deployment of PR #20 (merge commit c9ee047) is READY and `vercel-build` added `membership_cancellations`.
- [x] **[OWNER]** Vercel Security Review finding #17 (low: cancel/resume alert flooding; mitigated by the 24-hour alert limit). Owner decision 2026-12-02: accepted, leave it open, fix it if it ever becomes a problem. Not a launch blocker.
- [ ] **[AGENT]** Confirm the Stripe webhook POST returned 200 on the current sandbox webhook and read the Neon row to confirm `payment_status = 'paid'` (not yet independently confirmed).
- [ ] **[OWNER]** Cancel the test subscription in the sandbox; test-cancel one to confirm `customer.subscription.deleted` revokes access.
- [ ] **[OWNER]** Confirm Production env vars exist: `OWNER_ALERT_EMAIL` and `CRON_SECRET` are confirmed present (Production and Preview). Still to check: `EVENT_LINK_SECRET`, `SITE_URL`.

### B. Pre-live hardening
- [ ] **[OWNER]** Re-test member billing on the PR preview: view billing and history, click Update card (opens Stripe's page; test card 4242 4242 4242 4242), cancel a test member and confirm the date, removal from later sessions and the email, press Keep my membership, and change an email address end to end.
- [x] **[OWNER]** Terms and /cancel page updated to portal cancellation (Terms v7, 2026-12-01). Owner confirmed the wording; counsel review completed (2026-12-01).
- [ ] **[OWNER]** Re-test cancel (now on `main`/Production sandbox flow or a Preview of `main`): open the reasons panel, cancel a test member, confirm the member email and the `[TEST]` owner email with the reason.
- [ ] **[AGENT]** Live Billing Portal: before go-live, confirm the live account accepts the portal configuration (it now sends the terms and `/privacy` URLs).
- [ ] **[AGENT]** Bot protection / rate limiting on `/api/signup` before any ad spend (currently basic validation only).
- [ ] **[AGENT]** Review refund and failed-renewal handling (`invoice.payment_failed`, refunds). Cancellations are handled; the rest is not.
- [ ] **[OWNER]** Verify the Production `STRIPE_WEBHOOK_SECRET` is the signing secret of the LIVE webhook `we_1Uhhl32d7IaqsvTiLky84inE` (and Preview's is the sandbox one). Presence is confirmed; correctness is not.
  - **Where we left off (2026-12-01):** owner could not find the signing secret in Stripe. Next time: Stripe in LIVE mode (not sandbox), search bar > Webhooks, open endpoint `we_1Uhhl32d7IaqsvTiLky84inE` (URL should end in `/api/stripe-webhook`, enabled), Signing secret > Reveal (`whsec_...`). Then Vercel > Settings > Environment Variables > edit the **Production** row of `STRIPE_WEBHOOK_SECRET` (edit has one Value box; Production and Preview are separate rows, leave Preview alone) and save. If no live endpoint is listed, the live webhook still has to be created. Redeploy happens once at go-live.
  - Ready to resume: [x] GA4 key events, unwanted referral and 14-month retention done by owner; [x] `EVENT_LINK_SECRET` added by owner; [x] `OWNER_ALERT_EMAIL` present in Production and Preview (owner confirmed 2026-12-02 he receives the alerts at that inbox); `SITE_URL` not needed until a custom domain.
- [ ] **[AGENT]** Re-verify the live account identity (`acct_1UhgxU2d7IaqsvTi`) and live Price IDs/coupon before the switch.

- [x] **[OWNER]** SMS checkbox: stays optional and unchecked (decision 2026-12-02). Terms say consent is not a condition of membership, and a pre-checked box is not valid consent for marketing texts.
- [ ] **[OWNER]** Question for counsel (already reviewed the Terms): once someone is a paid member, are club texts to them transactional (game-day reminders for games they RSVP'd to) rather than marketing, and what consent do they still need for each kind? Owner's view: members are customers, so it is customer communication. Not a blocker while the box stays optional. Matters before the game day text notification (section F) ships, and for the carrier texting registration.

### C. Go live
- [x] **[OWNER]** Explicit go-ahead to enable real charges. (Dec 2)
- [x] **[OWNER]** In Vercel set `LIVE_PAYMENTS_ENABLED=1` for **Production only**, then redeploy Production once.
- [x] **[AGENT]** Inspect the live checkout (billing mode live, prices, coupon scope) without charging.
- [x] **[OWNER]** Make one real signup yourself and confirm: webhook delivered to the live endpoint, roster row, owner alert (no `[TEST]` tag), welcome email.

### D. First sale and traffic
- [ ] **[OWNER] Tomorrow:** In GA4 (Admin > Data display > Events) mark `purchase` as a key event; it was not selectable on Dec 2, likely because GA4 needs time after the first live purchase to process it. `sign_up` and `begin_checkout` are already marked as key events (done Dec 2). Then set up the Meta Pixel conversion for purchases if a Pixel ID exists.
- [ ] **Know this:** the Starting Lineup offer (first 20 members, base monthly) is a $0.00 first invoice by design. The first revenue is any of: a Captain add-on ($7 first invoice), an annual plan ($79.99), a non-Lineup monthly ($7.99), or month two of a Lineup member. Track the first invoice greater than $0 in the live Stripe Dashboard.
- [ ] **[OWNER]** Facebook ads to `https://<production-domain>/?utm_source=facebook&utm_campaign=launch_76063` (ad creative and ad account are outside this repo).
- [ ] **[OWNER]** Monitor the roster (Neon) and owner alert emails.

### E. Cleanup and later
- [ ] **[OWNER]** Remove sandbox test rows (campaign `mac-sandbox-20261201-0332` and any later test rows) when convenient.
- [ ] **[OWNER]** After sandbox testing is done, revoke the Vercel "Protection Bypass for Automation" key (project Settings > Deployment Protection) and delete the sandbox webhook's bypass URL.
- [ ] **[OWNER]** Delete the extra empty Stripe sandboxes (`acct_1Uhee1Q3bIdfbaRc`, `acct_1Uhe7yS2Iv09z808`, `acct_1UhcxRGgKYEq5Lgm`) ONLY after Garden Cheat Codes is set up and working. First check no Vercel integration is wired to them. Agents cannot delete Stripe accounts.
- [ ] **[AGENT]** Nice to have: owner dashboard of pending requests/RSVPs across all Captains, edit a posted event in place (today a Captain cancels and reposts, or resubmits a rejected one).

### F. Post-live list (after launch, owner's call)
- [ ] **[AGENT]** Game day notification: on the day of a pickup, notify members who RSVP'd (email first; text only for members who opted in to SMS). Include time, place, Captain, and their role (player, sub or waitlist). Decide timing (for example the morning of, plus a reminder 2 hours before) and a quiet-hours rule when building it. Also notify a member when a cancel moves them up from sub or waitlist.
- [ ] **[OWNER + AGENT]** Stripe self-service customer portal: owner turns it on in live Stripe (Settings > Billing > Customer portal) and picks what members can do (update card, view invoices, cancel). Agent adds a "Manage billing" button in the member portal that opens a Stripe billing portal session (check how it fits with our Give up Captain and cancel flows first). Also show the next billing date in the member portal.
- [ ] **[AGENT]** Badge proof upload: members upload their mile screenshot in their portal. In /admin the owner sees a review queue, taps a thumbnail to view it full size in the same screen, then approves (awards the Badass Badge) or rejects, and moves to the next. When this ships, update ALL wording that tells members to text or email their screenshot (join page, SMS mile-proof step, welcome email, Terms, FAQ, portal) to say upload it in the app instead. Needs private image storage and a pending/approved/rejected status; the list will grow, so add search and a pending filter.
- [ ] **[AGENT]** Social: per-game chat first, then a simple member feed in our own database (Neon), so there is no new server or subscription. If the club outgrows it, evaluate HumHub or Discourse with single sign-on. Cheapest alternative with no build: a "Club chat" link to a private Discord or GroupMe.
- [x] **[AGENT]** /admin Leads tab (unpaid form submissions with a pre-filled Email link: first 20 on the roster get their first month free). PR pending merge.
- [ ] **[OWNER decision]** After posting ads, consider changing the offer from "first 20 get a free first month" to "first month free for all new leads" (or keep it limited). Decide with real conversion numbers; if changed, update the site, ads, Stripe coupon limit, terms and the Leads follow-up wording.
- [ ] **[AGENT]** Automatic lead follow-up: email each unpaid lead after 1 day (and again after 3) with their checkout link and the founding free-month offer; stop when they pay. Needs the owner's OK on wording and sending limits.
- [ ] **[AGENT]** Paid-but-no-account list: in /admin show members who paid but have not set a password yet (with days since payment and a one-tap resend of the account-setup email), so the owner can follow up. Meta only tracks Lead (form submit) and Purchase (payment confirmed); account creation is not a Meta event unless we add one later (optional custom event).
- [ ] **[AGENT draft + OWNER counsel review]** Waiver and release of liability, signed (checkbox with name and date, stored with the member record) at signup and before any event RSVP. Draft scope from the owner: (1) assumption of all risk of injury, illness, death and property loss from any activity; (2) release, waiver and hold-harmless of the club, the owner and anyone acting for them from any and all claims, to the fullest extent allowed by law, plus an indemnity if the member's conduct causes a claim; (3) no guaranteed number of events per month, and some months may have none; (4) events are planned by Captains, who are members, not employees, contractors or agents of the club, and the club does not control, supervise, vet or insure them or their games; (5) events, times and locations can change or be cancelled at any moment, including last minute, with no refund, credit or liability for travel or time lost; (6) the club does not screen, background-check or verify members, and does not verify age, gender, health, fitness, athletic ability, mile time or anything else stated on the site, quiz or by other members, and takes no ownership of or responsibility for who members are or how they behave; (7) members play at their own risk, must be medically able to take part, and are responsible for their own insurance; (8) no liability for other members' acts, for parks, fields or facilities, or for weather, traffic or equipment; (9) the club is not liable for lost, late or failed emails, texts or notifications; (10) governing law Texas, venue in the owner's county, severability, and acknowledgment that the member read it and signed freely. Full clause checklist built from trampoline-park, paintball, youth/adult league and Texas waivers: docs/WAIVER-CHECKLIST.md (give it to the attorney). Needs a Texas attorney: a waiver cannot remove every kind of liability (gross negligence and some minor or third-party claims may stay), and enforceability depends on clear wording. Also review insurance (general liability, event and Captain coverage) and whether to operate through an LLC, and add the waiver version to Terms and the join flow the same way Terms v7 is tracked.
- [ ] **[AGENT]** Owner Events tab in /admin: see every scheduled event (all Captains, past and upcoming, with sport, time, place, host, RSVP and waitlist counts, status) and edit or cancel any of them even when the owner is not the Captain. Edits made by the owner notify RSVPed members the same way a Captain's edits do, and are marked as owner changes. Owner-only route, same session check as the other /admin routes.

## Standing rules

1. No real payments, live-mode writes, or deleting resources without explicit owner approval.
2. Never print or commit secrets (Stripe keys, webhook signing secrets, bypass keys, `DATABASE_URL`). Env var values are never read; only names are checked.
3. The owner merges PRs unless he says otherwise.
4. Run `node --check` on every changed `api/` and `lib/` file and `node --test tests/*.test.mjs` before pushing.
5. Garden Cheat Codes accounts are off limits until instructed.

## Vercel cost rules (owner is on on-demand billing)

- Every push to any branch builds a preview; every merge to `main` builds production. Batch work into few commits and PRs.
- **Docs-only changes:** the project's Ignored Build Step (`git diff --quiet HEAD^ HEAD -- . ':(exclude)docs' ':(exclude)README.md'`) skips builds when a commit only touches `docs/` or `README.md`. Do not rely on `[skip ci]` in commit messages: it did NOT stop a build on PR #16. Keep docs changes in their own commits/PRs. Changing that setting is a project-settings write (no build cost).
- Do not redeploy, promote, or create deployments unless needed. Prefer reads (deployments, runtime logs) over writes.
- The sandbox webhook points at one existing Preview deployment (`mansfield-athletic-club-ei12c9m2x-...vercel.app`) to avoid extra builds. If that deployment is removed or the webhook code changes, repoint it to a current Preview deployment whose Preview env has the sandbox signing secret.
- The `staging` branch exists but has no build of its own while it matches `main`.

## Git workflow notes

- `gh pr create` is blocked in the agent environment; use `gh api repos/rootedinresearch/mansfield-athletic-club/pulls`.
- Push new branches with `-u`. The clone's fetch refspec must be `+refs/heads/*:refs/remotes/origin/*`.
- Commit messages end with the attribution lines the session provides.

## How to update this file

When you finish an item: tick it, add the date and one line of evidence (log line, row id, PR number), update **Last updated**, and include the change in your PR. If a new task appears, add it in the right section. Keep this file short; put long evidence in `payments-handoff.md`.
- [x] **[OWNER]** Sandbox cancel test completed (owner confirmed 2026-12-01): member cancel email and [TEST] owner email both received.
- [x] Bot protection on `/api/signup` (hidden honeypot field, 3s minimum fill time, 8 attempts per hour per hashed IP). The `signup_attempts` table is created automatically: `vercel-build` runs `scripts/setup-services.mjs` on every Vercel build (confirmed in the production build log after #28/#29). No manual step.
- [ ] **[OWNER]** Badass Badge, profile photos, Captain ring and public roster (PR pending merge). Members upload a circle photo in their account; the public `/roster` page lists only members who opt in (first name + last initial). Captains get a blue ring and a "Captain" tag. Owner awards the Badass Badge at `/admin` (needs `OWNER_ALERT_EMAIL` set in Production; the login link is emailed there). New columns and tables are created automatically on build. Consider reviewing photos periodically.
- [ ] **[OWNER]** Member schedule redesign (PR pending merge): week strip with day dots, one day's pickups at a time, cards with status (Available / Going / Full), Captain and attendee photos, tap for details (Captain, map, notes, attendees) and a Reserve / Cancel button. Captains can set an optional **Spots** limit when posting; the server enforces it (409 "This session is full."). New `events.capacity` column is added automatically on build.
- [ ] **[OWNER]** Member Home tab, bottom navigation (Home / Schedule / Account), light and dark mode, accessibility pass (PR pending merge). Goal is the club rule: 2 moves a week, 8 a month. A "move" is a day the member was checked in at a pickup or tapped "I worked out today" (one per day, undoable). New table `member_workouts` is created automatically on build. Theme choice is stored per device. Automated axe-core checks (WCAG 2.2 AA) passed with 0 violations on Home, Schedule, pickup details and Account in both themes; a human screen-reader pass is still recommended before launch.

## Schedule: month calendar, subs and waitlist (PR pending)
- Schedule tab has a "Show full calendar" month grid; gold dots mark days with pickups; tapping a day selects it. Below the selected day, "Later this week" (or "Coming up") lists the next pickups.
- Captains can set **Sub spots** (alternates who step in if someone no-shows). When a game is full the button becomes "Join as sub", then "Join waitlist". Order is players, subs, waitlist, each in sign-up order.
- A cancel promotes automatically (sub to player, waitlist to sub). Captain roster shows (sub)/(waitlist) tags; "going" counts players only.
- Schema applies on build: `events.sub_spots`, `event_rsvps.role`.
- Not built yet: email/notification when someone is moved up; Captain upgrade call-out ($7/mo add-on) awaiting Greg's choice of flow.

## Captain upgrade (one tap, PR pending)
- Non-Captain members see "Host your own pickups" on the Schedule tab. Confirm charges the full Captain price today ($7, or $84 for annual members, no proration), then adds the Captain price to their subscription with no proration so every renewal includes it (monthly next bill = membership + $7).
- Server: `lib/captain-upgrade.mjs`, route `POST /api/account?action=captain-upgrade`. Draft invoice, pay on the subscription's saved card, void on decline, then `subscription_items` add. If the card is charged but the add fails, the owner is emailed with the invoice id.
- Fixed 2026-12-01: Stripe's finalize endpoint is `/finalize` (the code used `/finalize_invoice` and every upgrade failed). Owner then ran a real sandbox upgrade click-through on 2026-12-02 and it works (charges today, adds to renewals). Declined-card test (card 4000 0000 0000 0341) not yet run. No live charges until "go live."
- Not built: removing Captain on its own (cancel membership today removes everything), refund handling.

## Captain tab (PR pending)
- Captain tools moved off Schedule into their own bottom-nav tab. The tab only appears for members who are Captains (new Captains land on it right after upgrading). Schedule stays clean for everyone.
- Social feed: not started. Options to decide later: build a simple in-club feed (post, photo, reactions) in our own database, or link out to a private group (GroupMe, WhatsApp, Discord, Facebook group) to avoid building and moderating one.
## Give up Captain (PR pending)
- Account > Membership & Billing now has "Give up Captain" (keeps the membership) next to "Cancel entire membership". Captain ends immediately: the Captain price is removed from the subscription with no proration or refund, their hosted future games stay on the calendar, flagged "Needs a Captain", and RSVPs are kept (no cancellation emails).
- Upgrade call-out wording: button "Make me a Captain"; blurb ends "You can give up your Captain status at any point in your Account."
- Decision (owner, 2026-12-02): Captain ends immediately, no refund, even though the period is paid.

## Demo events (owner admin)
- `/admin` has a "Demo events" card: loads six sample games over the coming week for a Captain you name, each marked `[DEMO]` in the notes, no emails sent. "Remove demo events" deletes them and their RSVPs.
- **Before launch:** tap "Remove demo events". Pins and place names are approximate; check them before showing anyone.

## Search (SEO, minimal)
- Decision (owner, 2026-12-02): growth is paid ads (Meta display and retargeting); SEO stays a light, free background effort.
- Search Console verification file served at `/googlee818e94c5fb0885a.html` (rewrite in `vercel.json` to `assets/google-verify.txt`, because `cleanUrls` would redirect a real .html file). `robots.txt` and `sitemap.xml` added.
- Owner steps after merge: click Verify in Search Console, submit `sitemap.xml`, request indexing for `/` and `/join`.
- Post-launch: research doc "MAC: DFW Pickup Games Search and SEO Plan" (Claude Docs). Optional Mansfield page `/pickup-games-mansfield-tx`; Keyword Planner CSV to replace the volume estimates; paid-first plan (audience, budget, 7-day review).

## Meta Purchase value (PR pending)
- Purchase now sends `value` (first full period price before discounts: $7.99, $14.99, $79.99, $163.99), `currency: USD`, `content_name`, `content_ids` (plan), custom `charged_today`, and eventID = Stripe Checkout Session id. No personal data.
- Decision: value is the plan price, not the amount charged today, so the free first month ($0 or $7 charged) does not zero out the conversion value Meta optimizes on. Refunds in the 14-day window are not subtracted.
- Computed server-side in `purchaseValue()` (lib/stripe-checkout.mjs), returned by `/api/checkout-status`. Lead is unchanged (fires on /join form submit).

## Owner can make any member a Captain (merged)
- `/admin` Members: each paid member has "Make Captain" / "Remove Captain" (disabled and labeled "Captain (paid)" when they pay for the add-on). Stored in new column `captain_granted` (added by `vercel-build`); it is OR-ed into `captain_active` on every Stripe subscription sync, so a grant is not wiped by webhooks. Removing a grant leaves Captain on only if they pay for the add-on. A granted Captain is not billed and does not show `club_captain`.
- Route: `admin-captain` (POST, owner session, `{id, on}`).

## Parked (owner, 2026-12-02): everything else waits; ads and post-launch list only
- [ ] **[AGENT]** Remove the specific meetup time (2:30 PM) from the site copy (index.html about lines 374 and 392); ads already say no time.
- [ ] **[AGENT]** Privacy page: one sentence disclosing the Meta Pixel (and add it to the attorney list).
- [ ] **[AGENT]** First-draft waiver for the attorney to mark up (see the waiver item and docs/WAIVER-CHECKLIST.md).
- [ ] **[AGENT]** Optional Mansfield page `/pickup-games-mansfield-tx` and Arlington / Grand Prairie copies (see the SEO plan doc); Keyword Planner CSV to replace the volume estimates; paid-first plan (audience, budget, 7-day review).
- [ ] **[AGENT]** SEO and AI-search (GEO) audit across Mansfield, Arlington and Grand Prairie: robots.txt allow-list for search and AI crawlers, `/llms.txt`, JSON-LD (SportsOrganization, Offer, FAQPage), FAQ answer blocks, unique titles and meta, Open Graph, internal links, sitemap `<lastmod>`. Full prompt and repo notes: `docs/POSTLAUNCH-SEO-GEO.md`. Sitemap currently shows "Discovered - currently not indexed" in Search Console.
- [ ] **[OWNER]** Day 7 of the ads: pause the weakest ad; check cost per Lead and cost per paid member.
- [ ] **[OWNER]** Optional later: Meta Sales campaign optimizing for Purchase once volume exists; Conversions API (server-side) if attribution looks thin.
- [ ] **[OWNER]** Idea, post-launch (2026-12-05): scale Mansfield Athletic Club into a multi-city network under "Pickup Games Near Me" (one app, each club a database row, zip-code search with a map of clubs within about 15 miles, coming-soon waitlists, add-on clubs at roughly $5 to $6 each, SEO pages per city and sport). Plan and open decisions: `docs/PLATFORM-IDEAS.md`. Do not start until Mansfield is proven.
- [ ] **[OWNER]** Idea, post-launch (2026-12-05): a couples dinner club on the same model (monthly subscription, couples matched to dinners, each rates the dinner and the other couple afterwards). Notes: `docs/PLATFORM-IDEAS.md`. Do not start until the pickup club is proven.
- Done 2026-12-02: Search Console verified by HTML tag, sitemap submitted; Meta Purchase sends value (verified in Test Events: 7.99, USD, eventID = Stripe session id).

## Lead email log in /admin
- /admin Leads: the Email button sends the finish-your-signup follow-up (with the Stripe Checkout link) from the club inbox (`AGENTMAIL_INBOX_ID`, default pickupgames@agentmail.to). Replies land in that inbox.
- Every attempt is logged in table `lead_emails` (added by `vercel-build`): date and time, from, to, subject, full text, status (sent, failed, not sent) and error. Each lead shows "Emailed N times, last <date time>", and the Sent button shows exactly what went out. Sending again asks for confirmation, and a second send within 60 seconds is refused.
- Each lead shows whether they opted in to SMS (`sms_consent`, with the time). The site only records the opt-in; it does not send texts.
- Route `admin-lead-emails` (GET, owner session). The send route is `admin-email-lead`.

## Club waitlist (/waitlist)
- Public page `/waitlist` (linked in the footer, in the sitemap): first name, email, zip, and which club they want: coed, women's, or a men's club in a zip we do not serve (any zip outside Mansfield). Optional note. No payment, no SMS.
- Stored in table `waitlist_signups` (added by `vercel-build`; one row per email, interest and zip). Honeypot field and 10 tries per hour per IP.
- /admin has a Waitlist tab: totals by interest, top zips, searchable list. Use the zip counts to pick the next city.
- Routes: `waitlist-join` (POST, public) and `admin-waitlist` (GET, owner session).
- Not built yet: emailing the waitlist when a club opens; zip-code map search (see docs/PLATFORM-IDEAS.md).


## Referral program (PR pending)
- Every paying member gets ONE code (format MAC-XXXXXX), created the first time they open the Invite tab in the portal. It is a Stripe promotion code that 10 friends can use (max 10 redemptions, first-time customers only).
- Free-month rules (per city): the first 20 on the roster get the first month free (the Starting Lineup coupon). Referral friends use that coupon while it lasts, so referrals count toward the 20. Every member's 10 referral free months are honored even after the 20 are gone: each member's code has a second Stripe code on a separate uncapped referral coupon ($7.99 off once, base membership only), created automatically on first use. Checkout tries the Starting Lineup code first, then the fallback. For a new city, give that city its own Starting Lineup coupon (see docs/PLATFORM-IDEAS.md).
- A friend arrives on `/join?ref=CODE`. The code is saved on their signup and auto-applied at checkout on the MONTHLY plan (first month free, Captain add-on still charged). Annual plans get no referral discount. It replaces the founding auto-discount, it does not stack.
- A use counts when the friend's payment completes (`recordCheckout`), once per friend, never the member's own code, never an 11th. At 10 uses the member gets a $23.97 (3 x $7.99) credit on their Stripe customer balance, once (database claim plus Stripe idempotency key). Failures show in /admin with a Retry credit button.
- Member view: portal Invite tab (code, progress bar, Copy link, Share on Facebook, ready-to-post message, "I just joined" share). Owner view: /admin Referrals tab (members, code, uses, credits, recent redemptions with friend name and email).
- Facebook: apps cannot post to groups or pages for a member, so the buttons open Facebook's share dialog with the member's link and copy the post text to paste. Open Graph tags added to `/` and `/join`.
- Limits: a friend who types the code into Stripe's own promo box instead of using the link gets the discount but is not counted.
- Personal referral email (`lib/referral-email.mjs`): each member gets their own link, code, friends joined so far and what is left. Owner sends it from /admin Referrals ("Email members who have not had it", once per member, 10 per tap; creates missing codes first). Members also get it automatically when a friend's payment completes ("3 of 10") and at 10 (reward). Column `referral_codes.status_emailed_at` marks who has had the first one.
- Stripe check (2026-12-14, read-only, live Mansfield Athletic Club account): 7 members have codes, each with a base code on `mac_starting_lineup_live_v1` (7 of 20 used, valid) and a `-F` fallback on `mac_referral_first_month_live_v1` (valid, uncapped). All 14 promotion codes active, max 10 uses, first-time customers only, 0 redeemed. Not tested: an actual checkout with a code.
- Before going live: sandbox test of a full 10-friend run.

## Admin: Events and Emails tabs (PR #78)
- Events tab: every game on the schedule in any status (approved, pending, cancelled...), with captain, RSVP count and notes; filter by status, search by sport, place or captain. Read-only: approving or declining still happens from the emailed review link.
- Emails tab: edit the subject and text of the lead follow-up (Leads tab Email button) and the welcome email sent after payment. Placeholders: {{first}}, {{link}} (lead follow-up), {{deadline}} (welcome). Live preview, Send a test to my email (owner address only), Reset to the original. A saved version replaces the built-in copy; edited emails are plain text with an on-brand wrapper, so the fancy built-in welcome layout returns on Reset.
- Fixed: a stray apostrophe in the admin script from the first referral commit stopped the whole admin page from loading on the preview.

## Referral invite email (admin Emails tab)
- Two templates for sending a member their code by hand: "Referral invite" (10 ready wordings in a dropdown, pick one and Save to make it the default) and "Referral social post" (the text for Facebook and Instagram). Pick a member under "Fill in for a member" to fill in their name, code and link.
- Buttons: Copy message (gold), Copy subject, Open in my email app (addressed to the member), Share on Facebook (opens the share window with their link and copies the post text), Share on Instagram (copies the text and opens Instagram; no website can pre-fill Instagram).
- "Create codes for members who do not have one" makes codes for paying members who have not opened their Invite tab yet.

## Wording: "free 1-month trial"
- Referral and email copy now calls the free first month a "free 1-month trial" (portal Invite tab, join page referral banner, the 10 invite wordings, the social post, the lead follow-up email). The founding-offer copy on the join page checkout notes still says "free month"; change it the same way when the landing page copy is next edited.

## Quiz tracking and login reminders
- Any man who takes the quiz qualifies. Every other answer, the age window and the mile answer are saved on the signup (`quiz_answers`, `meets_profile`, `quiz_reasons`, `age_at_signup`) so we can report on who falls outside the target profile before deciding whether to tighten it. Admin Leads and Members show a per-person line and a summary count.
- Members who paid but never set a password get up to two reminders (about day 2 and day 5) from the daily cron, each with a fresh 7-day link. Admin Members has a Resend setup link button for anyone marked "No account yet". An expired setup link now sends people to the "Forgot your password?" form.
## Parked for after launch (added 2026-12-05)
- **Host revenue share:** hosts earn a share of per-game revenue (owner keeps 40%) as the incentive to schedule games, instead of charging hosts a higher monthly fee. Needs Stripe Connect (Express, destination charges), attendance-based split of membership revenue, a host agreement, and attorney/tax review. Revisit after launch.
- **Terms v8 (2026-12-05-v8):** drafted by Claude, not reviewed by an attorney. Have a Texas attorney review the waiver (express negligence, conspicuousness), limit of liability and venue (Tarrant County) before relying on it.
- **Magic-link player login:** replace password login for players (tokens, sessions and mailer already exist). Not built yet.

## Minimal lead intake (done) and profile completion (TODO)
- Done: the join form now requires only name, email and the Terms checkbox (plus the quiz). Mobile number, date of birth and sport picks sit in a collapsed "Add more details (optional)" block. Missing phone is stored as blank, missing date of birth as null, missing sports as "All Pickup Competitions". SMS consent is ignored without a phone.
- TODO (build later): after payment, require the member to complete their profile (mobile number, date of birth, sports, SMS opt-in) before they can use the portal. Also have the mile-proof SMS step and reminder emails handle members who have no phone on file, and show "missing profile fields" on the admin Members list.

## Frictionless join page: promo box, one-line Terms, evidence log
- Join page: collapsed "Have a promo code?" under Club Captain (checks `/api/account?action=promo-check`, shows first month $7.99 to $0, then pre-applies the code on the Stripe page because Stripe hides its own promo field when a discount is already applied). A `?ref=` link prefills and applies the member code.
- Any free first month (Starting Lineup, free promo code, referral code) now also makes the first month of Club Captain free, using a Captain-only coupon `mac_captain_first_month_free_v1` that is created on first use. The base offer's 20-redemption cap is unchanged. Annual plans get no offers.
- Terms on the form are now one checkbox linking to /terms (Terms v9). Server logs on `roster_signups`: `terms_accepted_at`, `terms_version`, `terms_ip`, and `terms_evidence` JSON (user agent, language, referer, page URL, timezone, screen, client and server timestamps). `promo_code` stores the typed code.
- Starting Lineup card is green and framed as the founding Mansfield roster.
- Admin: "Create codes for members who do not have one" now always includes admin accounts. One 10-use code per member (unique index); more codes per person would need a schema change.

## Admin rebuilt as a CRM (Dec 5)
- `/admin` now has a sidebar: Dashboard, People, Emails, Referrals, Events, Tools.
- People merges waitlist, leads and members into one searchable list with stage filters (All, Leads, Members, Captains, Admins, Waitlist). Tapping a person opens a detail drawer with every action (badge, Captain, admin, resend setup link, follow-up email and history, delete).
- Dashboard shows counts, the join-form-to-paid funnel, leads still to email, members without a login, and waitlist zips.
- Portal admins can now make or remove other admins (before, only the emailed owner link could, so the button failed for portal logins).
- No API routes changed apart from `admin-set-admin` auth.

## Promo + Club Captain checkout fix (Dec 5, awaiting approval to deploy)
- Root cause: Stripe Checkout accepts ONE discount per session. The old code sent two (the code plus a Captain coupon); Stripe rejected the request, the code ignored the failure and fell through to a plain full-price session.
- Fix: one discount always. With Captain, referral codes use a per-member `MAC-XXXXXX-C` variant (same limits) on a coupon covering membership and Captain; the automatic founding offer uses a combined coupon capped at the same 20 spots; typed Stripe codes are used as-is only if their coupon covers Captain, otherwise /join shows a clear error.
- A validated offer Stripe will not honor now returns an error to /join (422) instead of a full-price checkout. The retry endpoints (/api/checkout, /api/pay) now carry the saved code, and a resubmission keeps the latest plan, Captain and code choices.
- /join: Annual shows only the monthly-only warning; Monthly restores code, tag and total. A code in use opens its box in green, with a Remove code link. Founding copy now says it is automatic (first 20, no code) and that a code replaces it.

## Dec 11, 2026 — simpler checkout, early lead capture
- Quiz result screen now asks for name + email ("Claim my spot"). `POST /api/account?action=quiz-lead` (lib/lead-api.mjs) saves a qualified lead to `roster_signups` immediately and emails the owner. `/api/signup` later completes the same row (same request id); paid rows are never rewritten.
- Meta `Lead` now fires at that capture. Checkout start fires `InitiateCheckout` (was `Lead`).
- Checkout page: name/email hidden when already captured (Change link), Monthly only by default (Annual under "Pay yearly instead"), Captain checkbox and FAQ removed (Captain is added from the member account after joining), promo box only shows when a referral code is in the link, "14-day refund" dropped from the trust line, banner says "free 1-month trial".
- Open: the intro paragraph above the quiz still mentions a game-day text list and weekend afternoon meetups. Games are emailed and no meetup time goes in copy; edit when copy is next touched.

## Dec 11, 2026 (later) — capture before result, schedule delivery, sports picker
- Name + email are now asked as the LAST quiz step, before the result is shown. The same step asks how the member wants the schedule of upcoming pickup games: Email, Text or Both (Text/Both ask for a mobile number and an SMS consent box). Saved in `roster_signups.schedule_delivery` (new column, added by setup-services) and shown in the new-lead email. The site stores the preference; it does not send texts itself.
- Non-qualified visitors skip the lead save; their name/email prefill the waitlist form.
- Nav: MEETUPS is now SCHEDULE and PICKUP LINEUP is now SPORTS on every page.
- Home page: each of the 15 sports opens a picker (View the schedule / Schedule a game). Both go to `/join?sport=...&intent=view|host`; a banner on /join explains what joining unlocks and links to member login. Scheduling a game requires Club Captain.
- Still stale: the "Weekend afternoon meetups ... 75 minutes" section on the home page (#meetups) and the intro paragraph on /join (4 options sent to Greg).

## 2026-12-11 — Open to everyone + guided chat
- Quiz is now 4 steps: zip code, "Did you play sports?" (High school, college, club or military), "Can you run a 13-minute mile?", "Do you want a free trial before your membership begins?". No gender or age gate; any valid 5-digit zip qualifies; other answers are recorded only.
- Home page: removed "Men 30s & 40s" and the founding-member box. Sports renamed (Flag Football, Soccer, Sand Volleyball, Disc Golf, Mountain Biking / Cycling, etc.).
- Chat widget: four guided steps (Discover, Value, Offer, Join); prompts return after every answer; visitor can jump steps or type freely.
- Still open: /pickup-games-mansfield-tx page and server-side free-month logic still mention the first-20 offer.

## 2026-12-11 — 30-day free trial for everyone
- Default monthly checkout now creates a real Stripe subscription trial (`trial_period_days`). Length: env `TRIAL_DAYS` (unset = 30, `0` = off and fall back to the capped Starting Lineup coupon, 1 to 90 = days). To shrink the trial later: set `TRIAL_DAYS` in Vercel (Production) and redeploy. No code change needed.
- Promo codes and referral links keep their own free first month and never stack with the trial. Annual plans have no trial.
- No refunds after the trial; cancel anytime, access ends at the end of the billing period (terms v11).

## 2026-12-11 — Confirmation page, app install, mile proof
- Confirmation page: one "Check your email for your login link" card; "Download The App" (home-screen web app via manifest.webmanifest, start /portal); optional "How to become a verified Badass" (collapsed).
- App icon: default is concept A (MAC monogram). Concepts A/B/C live in assets/icons (concept-*.svg); swap by re-rendering icon-192/512, icon-maskable-512 and apple-touch-icon from the chosen SVG.
- Mile proof: members upload in portal > Account (`proof-upload`); table `mile_proofs` is created on first use; owner gets an email and an admin banner ("N mile proofs waiting") with approve (awards badge) / reject. Admin can enlarge any member photo; admin list now shows photos (it was blank before). Portal home photo refreshes after saving.
- Preview with no analytics: /join?checkout=success&preview=1 (&captain=1).

## Game group chat and Games tab (PR: game group chat)
- Built and tested locally (231 unit tests, real Postgres, 390px browser run). See docs/pickup-events.md "Games tab and group chat".
- Migration runs on the next Vercel build (`scripts/setup-services.mjs`, idempotent).
- Needs the existing external pinger on `/api/cron-digest?job=reminders` for 15-minute chat digests.
- Nav bar is now dark (gold badges need contrast). Invite card moved to the Account tab.
- No lint or typecheck scripts exist in this repo. Web push is a TODO.

## Lead email series and Funnel view (PR pending)
- /admin has a Funnel tab: every lead (not paid, last 40 days) with a horizontal badge bar, one badge per series email: sent (green check and date), next ("in 3 days"), later ("Day 9"), skipped, and a final Joined badge. Plus the on/off switch.
- The series: 5 emails at 1 hour, day 2, day 5, day 9 and day 14 after the join form (`lib/lead-series.mjs`, wording editable in Emails as "Lead series 1 to 5"). It stops when the lead pays, unsubscribes, or the series ends. Quiz-qualified leads only.
- **It ships OFF.** Nothing is sent until the owner turns it on in Funnel. Review the five emails first (email 1 reuses the existing follow-up wording, including the 30-day free trial line).
- Sent by the same pinger job as chat digests (`/api/cron-digest?job=reminders`) and the daily cron, live site only, up to 25 per run, at least ~20 hours between a lead's emails. Steps overdue by more than 72 hours are skipped, so switching it on does not flood older leads.
- Every email has an unsubscribe link (page with a confirm button; `roster_signups.series_unsubscribed_at`) and the club address line. New: `lead_emails.series_step`, `lead_series_settings`.
- Open: confirm the postal address line and the wording of emails 2 to 5 before turning it on.

## 2026-12-14 — Trial-ending and renewal reminders
- `lib/charge-reminders.mjs`, run by the cron (the 5-minute `?job=reminders` ping and the daily run). One email 3 days before a free trial ends (`CHARGE_REMINDER_DAYS`, 1 to 14) with the date and amount of the first payment, and one email 7 days before an annual renewal. Monthly renewals after the first payment get none (Stripe receipt covers them).
- New `roster_signups` columns: `trial_ends_at`, `renewal_amount_cents`, `trial_reminded_at`, `renewal_reminded_for`. Filled by checkout and by the Stripe webhook; trial members who joined earlier are looked up from Stripe, 20 per run.
- Each reminder is claimed in the database before sending and released if the send fails.
- Terms (Refund Policy) and the FAQ now state the 3-day and 7-day notices. `tests/charge-reminders.test.mjs` fails if the text and the code drift apart.
- **Owner:** in Stripe, add `customer.subscription.trial_will_end` to the webhook endpoint's events (optional, it only refreshes trial dates sooner). If you change `CHARGE_REMINDER_DAYS`, update the "3 days" wording in `terms.html` and `lib/faq.md`.

## 2026-12-17 — Founding offer removed in code (branch, not merged)
- Owner decision: no more automatic "first 20 founding members get the first month free." Every monthly membership gets the standard 30-day free trial (`TRIAL_DAYS`, default 30); annual plans have no trial. `TRIAL_DAYS=0` now means full-price monthly checkout, not a founding-coupon fallback.
- Code-only scope: the founding auto-apply branch in `lib/stripe-checkout.mjs` is deleted, and sandbox setup no longer creates/validates a founding coupon. Existing Stripe coupons, promotion codes, discounts and subscriptions are untouched, and promo/referral free-month behavior is unchanged (separate owner decision still open). Referral codes still sit on the starting-lineup coupon.
- Still open: `terms.html` §01 still mentions the Starting Lineup twenty redemptions — owner/legal wording change, not edited here. Branch `claude/remove-founding-offer`; do not merge until the owner says "publish."
