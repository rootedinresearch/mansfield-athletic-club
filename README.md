# Mansfield Athletic Club (76063) — Vercel + GitHub Deployment Package

**Building another site like this one?** See [docs/template/README.md](docs/template/README.md): a fill-in brief, agent prompt, rebrand map, go-live playbook and lessons learned.

**START HERE:** [docs/LAUNCH-STATUS.md](docs/LAUNCH-STATUS.md) is the living task list to the first sale. Read it first and update it as you work.

**Current operational status:** see [Payments handoff and go-live checklist](docs/payments-handoff.md) (December 1, 2026), including sandbox test results, verified webhook delivery, live catalog IDs, and branch merge audit. Real payments remain unactivated.

**Captain accounts:** see [docs/captain-accounts.md](docs/captain-accounts.md) for the login flow and owner-only manual steps.

## Included Files
- `index.html`: Production-ready landing page with sandbox preview scripts stripped out and a database-backed `/api/signup` endpoint for the Founding Roster form.
- `google-apps-script.gs`: Legacy Google receiver, no longer used.
- `vercel.json`: Static hosting configuration for Vercel.

## 1. Signup database and project inbox

Neon Free stores roster entries. AgentMail Free provides a project inbox. Welcome-email sending is implemented (see guard rails below); autonomous replies are not enabled. The most recent checkout email delivery has not been independently verified. Integrations inject `DATABASE_URL` and `AGENTMAIL_API_KEY_MAC` on Vercel. Never place these in browser code or Git.

`npm run vercel-build` creates the `roster_signups` table if absent, finds or creates the named AgentMail inbox using a stable client ID, and writes only its public email address to generated `assets/contact.json`. It fails rather than publishing a deployment without a working schema/inbox. Preview and production database connections are provided by Neon; rows include an environment marker. Preview verification writes sample rows only.

The same-origin `/api/signup` validates required fields, email format, membership-rule confirmation, and a UUID submission ID. Parameterized inserts return a receipt only after Neon acknowledges the write. Repeated requests with the same ID return the existing receipt without duplicating the signup. Query parameters are stripped from page URLs. No public roster-read endpoint is exposed; browse the table through your authenticated Neon/Vercel database console. Database credentials stay server-only. This endpoint has basic validation, not full bot protection; add rate limiting/CAPTCHA before large ad campaigns.

Google Sheets is no longer called. `google-apps-script.gs` remains only as a legacy file; no existing Google data is migrated or deleted. The existing form's device-local stats are not a shared roster.

## 2. Activity images

The six-slide hero carousel uses the supplied images in `assets/`, in order:
1. `park running.jpg` — trail running; also used on the running membership/game cards.
2. `3v3 basketball.jpg` — outdoor basketball; also used on the brotherhood and basketball game cards.
3. `sand volleyball.jpg` — sand volleyball.
4. `ultimate frisbee.jpg` — ultimate frisbee.
5. `cedar hill 3.jpg` — weighted-vest rucking; also used on the Cedar Hill Ridge Ruck card.
6. `baseball.jpg` — softball; removed from the lineup card.

All six images are served from this repository; spaces in URLs are percent-encoded. Replaced image slots do not hydrate old saved image overrides, so returning browsers see the supplied images. These images are user-provided illustrations; no claim is made that they depict actual club members or a verified location.

The carousel keeps previous/next controls, without numbered selectors or a visible pause/play button. It advances every six seconds, pauses on hover/focus or a hidden tab, and starts paused for reduced-motion preferences. Keyboard focus or hover pauses playback; Space on the focused carousel toggles cycling. The remaining gym photos are unchanged.

## 3. Push to GitHub & Deploy on Vercel
1. Create a new GitHub repository (e.g., `mansfield-athletic-club`) and upload `index.html`, `vercel.json`, and `images/` (if used).
2. In your Vercel dashboard, click **Add New -> Project** and import your `mansfield-athletic-club` GitHub repository.
3. Keep **Framework Preset** set to **Other** (leave Build Command and Output Directory blank) and click **Deploy**.
4. Point your Facebook ads to `https://<your-vercel-domain>/?utm_source=facebook&utm_campaign=launch_76063`.

## Checks
Run `node --test tests/signup.test.mjs`. Unit tests mock database writes; a deployed preview submission verifies the real database.

## Intake v2: DOB, qualifier quiz, welcome email, Stripe
- **DOB + quiz**: form sends `dob` and `quiz` answers; stored in `roster_signups.date_of_birth`, `quiz_answers` (JSONB), `qualified`. Edit criteria in `lib/qualify.mjs` (defaults from site copy: men, Mansfield area, former athletes, ages 30–49, sub-13:00 mile, 2x/week). Non-qualifiers are still saved (`qualified = false`) but get no welcome email or checkout.
- **Welcome email**: `lib/welcome-email.mjs` sends from the AgentMail project inbox (`AGENTMAIL_INBOX_ID`, default `pickupgames@agentmail.to`) on each new qualified signup; members reply with their screenshot within 14 days. `WELCOME_EMAIL_DISABLED=1` turns it off; `WELCOME_EMAIL_ALLOWLIST` (e.g. `you@gmail.com,@yourdomain.com`) restricts recipients (use on Preview). `@example.com` addresses are never emailed. Sent time is in `welcome_emailed_at`.
- **Stripe**: `/api/checkout` (button shows on the confirmation only when configured). Env: `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID` (monthly recurring price). Monthly memberships start with a 30-day free trial (`TRIAL_DAYS`, default 30); annual plans have no trial. The automatic first-20 founding free month is retired — no checkout auto-applies a founding coupon. Promo/referral codes are unchanged.

## Intake v3 flow (quiz → contact/DOB/terms → save → Stripe → confirmation)
1. `/api/signup` validates (terms required), then INSERTs the row first (`payment_status = 'pending'` when Stripe is configured, else `'none'`), storing `terms_accepted`, `terms_accepted_at`, `terms_version`.
2. Qualified + Stripe configured: creates a Checkout Session (subscription, with the monthly free trial or a promo/referral discount) and the browser redirects. `stripe_checkout_session_id` is stored.
3. success_url `/join?checkout=success&session_id=...` calls `/api/checkout-status`, which marks the row `paid` (+ customer/subscription ids, `paid_at`) and sends the welcome email once. `/api/stripe-webhook` (needs `STRIPE_WEBHOOK_SECRET`; events `checkout.session.completed`, `checkout.session.async_payment_succeeded`) does the same server-side.
4. cancel_url `/join?checkout=cancel` returns to the form with a "payment not completed" note; resubmitting reuses the saved request ID (no duplicate row).
5. Without `STRIPE_SECRET_KEY` + `STRIPE_PRICE_ID`, the welcome email is sent on signup and the confirmation page shows immediately.
6. The sign-up flow lives on `/join` (join.html); the homepage "See If You Qualify" CTA and nav "Join Roster" link there. Optional SMS opt-in (`sms_consent`, `sms_consent_at`) sits under the phone field; full Terms at `/terms`.
7. Promo codes: typed on `/join` and applied server-side; when no trial/discount applies, monthly Checkout also sets `allow_promotion_codes=true`. Stripe can't combine a discount with the promo field.

## Monthly and annual sandbox checkout

The join form offers $7.99 USD/month and $79.99 USD/year (upfront, automatically renewing). Billing period is validated server-side and stored in `billing_period`. Checkout uses server-selected Price IDs, never a client-supplied amount or price. Monthly memberships start with a 30-day free trial; there is no automatic founding coupon. Annual sessions have neither a trial, a discount, nor a promotion-code field.

The supplied sandbox product and price IDs live in `lib/membership-plans.mjs` and are enabled only with test keys. Builds with test credentials verify both active prices against product, currency, amount and interval, and set up the Captain product/prices. They no longer create or validate a founding coupon; existing sandbox coupons and promotion codes are left untouched. No live Stripe objects are created. Webhook delivery still requires `STRIPE_WEBHOOK_SECRET`; do not confuse a return-page status check with verified webhook delivery.

## Club Captain

Captain is a separate Stripe product with matching recurring intervals: +$7/month or +$84/year. Totals are $14.99/month or $163.99/year. Captain checkouts do not allow manual promotion codes, to prevent unrelated coupons discounting the add-on; a typed/referral code that covers Captain is applied server-side. Existing coupons, promotion codes, discounts and subscriptions are not changed by the founding-offer removal.
