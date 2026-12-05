# Rebrand map: what to change, where

Legend: **Rewrite** = change the content. **Keep** = reusable as is. **Module** = club-only feature; keep or remove per the brief.

## Names
Pick a slug (the club used `mac`). Stripe object IDs, lookup keys and cookies use it, for example `mac_membership_live_v1`, `mac_starting_lineup_live_v1`, cookie `mac_captain`, `mac_owner`, sessionStorage key `mac_signup_draft`, portal metadata `mac_portal=mac_member_portal_v1`. Change them together: `grep -rn "mac_" lib api scripts tests *.html`.

Naming trap: the table and routes called `captain_accounts`, `captain-login` and friends hold **every paid member's login**, not only Captains. The word is a club leftover. Keep the internal names to avoid churn and change only what members see. (Rename later only as its own PR.)

## Pages
| File | Action |
| --- | --- |
| `index.html` | Rewrite hero, rules, meetup or feature cards, FAQ, pricing copy, slide order and images. Keep the analytics, CTA tracking and carousel scripts. First hero slide gets `fetchpriority="high"`, the rest `loading="lazy"`. |
| `join.html` | Rewrite quiz questions, rules text, plan labels. Keep draft saving (`mac_signup_draft`), the Stripe-return handling, SMS checkbox behavior. |
| `about.html`, `contact.html` | Rewrite. |
| `terms.html`, `privacy.html` | Rewrite with counsel. Bump `TERMS_VERSION` in code when terms change. |
| `portal.html`, `assets/portal.css`, `assets/theme.js` | Keep. Retheme through CSS variables only. Remove tabs for dropped modules (Schedule, Captain). |
| `admin.html` | Keep the Members and Leads tabs (Leads = unpaid form submissions with a follow-up email link). Keep member list, Clear test members. Replace or drop the Badge card and the Demo events card. |
| `cancel.html` | Rewrite copy. |
| `robots.txt`, `sitemap.xml` | Replace the domain (`mansfield-athletic-club.vercel.app`). Keep the Disallow lines for `/admin`, `/portal`, `/api/`. Add new public pages to the sitemap. |
| `llms.txt`, every page `<head>` (title, description, canonical, `og:*`, JSON-LD), `tests/seo.test.mjs` | Rewrite for the new brand, cities, sports/products and prices; keep the structure. See [SEO-STANDARD.md](SEO-STANDARD.md). |
| `pickup-games-mansfield-tx.html` | Example keyword landing page. Replace with pages from the new site's keyword report; keep the sitemap, footer links and tests in step. |
| `index.html` `<head>` | Replace the `google-site-verification` meta tag with the new owner's token (Search Console, HTML tag method). |

## Code
| File(s) | Action |
| --- | --- |
| `lib/qualify.mjs` | Rewrite: quiz criteria, age range, ZIP/market. |
| `lib/membership-plans.mjs` | Rewrite: product, price IDs, lookup keys, coupon ID for sandbox and live. Keep the live/sandbox switch logic exactly. |
| `lib/stripe-checkout.mjs`, `payment-complete.mjs`, `subscription-sync.mjs`, `api/stripe-webhook.mjs`, `api/checkout*.mjs` | Keep. Change product IDs and add-on handling only if the add-on is dropped. |
| `lib/stripe-checkout.mjs` `purchaseValue()` | Keep. Update the fallback plan table if prices change. Feeds the Meta and GA4 Purchase value. |
| `lib/billing.mjs`, `cancellations.mjs`, `account-api.mjs`, `auth.mjs`, `profile*.mjs`, `home*.mjs` | Keep. Rewrite visible strings. |
| `lib/welcome-email.mjs`, `account-emails.mjs`, `owner-alert.mjs`, `mailer.mjs` | Rewrite copy, sender name, subject lines. |
| `lib/events-*.mjs`, `event-email.mjs`, `demo-events.mjs`, `api/events.mjs`, `api/cron-digest.mjs`, `review.html`, `rsvp.html`, `roster.html`, `events.html`, `assets/map-places.js` | **Module: pickup events.** Remove together with `vercel.json` cron, tests and tables if not needed. |
| `lib/captain-upgrade*.mjs`, `captain-*.mjs` add-on parts | **Module: paid add-on tier.** Needs Stripe add-on prices. Remove with `club_captain` and `captain_active` columns' use. |
| `lib/profile.mjs`, `assets/avatar.js` badge parts | **Module: badge.** Swap for the new product's recognition feature or drop. |
| `scripts/setup-services.mjs` | Keep. It creates tables and the AgentMail inbox each build. Remove tables of dropped modules. |
| `scripts/setup-stripe-sandbox.mjs` | Rewrite: creates the sandbox product, prices, coupon and add-on for the new site. |
| `vercel.json` | Keep `cleanUrls`. Keep the cron only if events or digests stay. |
| `tests/*.test.mjs` | Update fixtures. Delete tests for dropped modules. Everything left must pass. |
| `README.md`, `docs/*` | Replace club docs with the new site's; keep `docs/template/`. |

## Environment variables (names only; never commit values)
Required: `DATABASE_URL` (Neon), `AGENTMAIL_API_KEY_MAC`, `AGENTMAIL_INBOX_ID`, `STRIPE_SECRET_KEY` (sandbox key everywhere until go-live), `STRIPE_WEBHOOK_SECRET`, `OWNER_ALERT_EMAIL`, `SITE_URL`, `EVENT_LINK_SECRET`.
Go-live only: `LIVE_STRIPE_SECRET_KEY`, `LIVE_PAYMENTS_ENABLED=1` (Production only), and the live webhook's own `STRIPE_WEBHOOK_SECRET` in Production.
Optional: `CRON_SECRET` (events digest), `FOUNDING_MODE`, `AUTO_APPROVE_EVENTS`, `WELCOME_EMAIL_DISABLED`, `WELCOME_EMAIL_ALLOWLIST`, plus price overrides (`STRIPE_MONTHLY_PRICE_ID`, `STRIPE_ANNUAL_PRICE_ID`, `STRIPE_FOUNDING_COUPON_ID`, add-on lookup keys). Live mode ignores price overrides on purpose.

## Stripe objects to create (sandbox first, then the same in live)
1. Product "`<Name> Membership`" with monthly and annual recurring prices.
2. Optional add-on product with monthly and annual prices, found by lookup key.
3. Optional coupon: `percent_off=100`, `duration=once`, `max_redemptions=N`, restricted to the base product.
4. Webhook endpoint `https://<domain>/api/stripe-webhook` with events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `customer.subscription.updated`, `customer.subscription.deleted`. Sandbox and live endpoints have different signing secrets.
5. Billing Portal configuration (card updates and invoices only). The app finds or creates it by metadata.

## Database tables (created by `vercel-build`)
Core: `roster_signups` (every signup and member; filter `environment = 'production'`), `captain_accounts`, `captain_tokens`, `captain_sessions`, `captain_login_attempts`, `signup_attempts`, `owner_tokens`, `owner_sessions`, `membership_cancellations`. Events module: `events`, `event_rsvps`, `event_notifications`, `member_workouts`.
