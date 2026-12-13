# Campus Pickup Series

Siloed community pages, one per college campus. Each has its own page, nav and spirit colors, and feeds the same roster table and the same `/admin` dashboard. They do not link into the Mansfield club.

**Live:** `/campus` (series hub, plus "bring it to your campus" requests) and `/campus/arlington`.

## Rules
- No school names, logos, mascots or marks anywhere. Campuses are named by city and themed by color only. Every page carries the "independent, not affiliated" line. `tests/campus.test.mjs` fails the build if a school name appears.
- Paid: 14-day free trial (card required), then $4.99/month or $19.99/year, via Stripe Checkout. Prices are created on first use by lookup key (`campus_monthly_v1`, `campus_annual_v1`) in whichever Stripe account the key points at; the live account is only touched when `LIVE_PAYMENTS_ENABLED=1` on Production (same go-live switch as MAC).
- Signup is 3 steps: name + email ("Where do we send the games?"), connection + sports, plan + three required acknowledgements (18+, access/permission responsibility, Terms). Step 1 saves a lead so abandoned signups show in /admin. Acceptance and terms version are stored (`terms_accepted_at`, `terms_version`).
- Terms live at `/campus/terms` (version in `lib/campus.mjs`, `TERMS_VERSION`). **Draft: needs attorney review before live payments** (release, indemnity, limit of liability, auto-renewal wording, operator name).
- Webhook: `api/stripe-webhook.mjs` routes events whose `metadata.kind === 'campus'` to `lib/campus-billing.mjs`; everything else is unchanged MAC logic.
- Not built yet: members scheduling and booking games (events are still Mansfield-only). Do not advertise it on the page until it exists.

## Where things live
| Thing | Where |
| --- | --- |
| Pages | `campus.html` (/campus), `campus/arlington.html` (/campus/arlington; clean URLs, no rewrite) |
| Styles / theme | `assets/campus.css` (one `html[data-campus="slug"]` block per campus) |
| Form script | `assets/campus.js` (any `form[data-campus-form][data-campus]`) |
| API | `lib/campus-api.mjs`: `campus-join` (public), `admin-campus` (owner) via `/api/account?action=` |
| Validation, campuses, sports | `lib/campus.mjs` |
| Table | `campus_signups` (created by `npm run vercel-build`; filter `environment = 'production'`) |
| Dashboard | `/admin` People: "Campus" filter, tile, and a line on the dashboard. Delete works. |

## Add a campus
1. Add it to `CAMPUSES` in `lib/campus.mjs`.
2. Add a theme block in `assets/campus.css` (colors only).
3. Copy `campus/arlington.html` to `campus/<slug>.html`; change title, description, canonical, JSON-LD, copy, form `data-campus`.
4. Add the card to `campus.html`, the URL to `sitemap.xml` and `llms.txt`, and the page to `tests/seo.test.mjs`.
5. Make a share image like `assets/og-campus-arlington.jpg`.

## Open items
- [OWNER] Decide when campus games go live and who hosts them (Captains per campus is not built; events are still Mansfield-only).
- [OWNER] Counsel review of /campus/terms before live payments.
- [OWNER] Stripe: add the campus webhook events to the existing endpoint if not already sent (checkout.session.completed, customer.subscription.updated/deleted are already subscribed for MAC).
- [AGENT] Campus event scheduling/booking with any location and the access acknowledgement on each event.
- [AGENT] Owner email alert on each new campus signup (not built; check /admin).
