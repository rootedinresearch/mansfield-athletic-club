# Cookie-notice choice rate (first-party, aggregate)

The notice is opt-out (PR #141): GA4 and Meta load on page load, and visitors who click Opt out are never seen by either tool. So GA4/Meta cannot measure the opt-out rate. We count the notice ourselves.
Event names are kept stable for the KPI sheet: `consent_accept` = clicked **Got it** (keeps tracking), `consent_reject` = clicked **Opt out**.

## What is counted
`assets/consent.js` sends three event names to `POST /api/account?action=consent-event`:
- `banner_shown`: once per **landing** view (empty or external referrer). Clicking around the site is not re-counted.
- `consent_accept` / `consent_reject`: once, on the click.

Each request carries only `event`, page path, `mobile|desktop`, `utm_source`. No cookies are sent (`credentials: 'omit'`), nothing is written to the device, and the server stores no IP, user agent or ID.

## What is stored
Table `consent_counts` (created by `scripts/setup-services.mjs`): one counter row per
`hour x event x path x device x source group x environment`, with `n`.
Source group: `paid_social` (utm_source facebook/fb/instagram/ig/meta), `other` (any other utm_source), `none`.
Path is limited to the public pages; anything else is stored as `other`.

## Formulas (rates are among banner views, not all visitors)
- accept rate (Got it) = accepts / banner_shown
- reject rate (Opt out) = rejects / banner_shown
- no-choice rate = 1 - accept - reject (floored at 0)

Returning visitors who already chose never see the banner, and visitors sending Global Privacy Control get no banner, so neither is counted. A visitor who ignores the banner on the landing page and clicks on a later page adds an accept with no extra banner_shown, so rates can drift slightly high.

## Read it daily
Signed in as owner/admin, open:
- JSON: `/api/account?action=admin-consent&days=30`
- CSV for the KPI sheet: `/api/account?action=admin-consent&days=30&format=csv`

Columns: `date,page,segment,banner_shown,accepts,rejects,accept_rate_pct,reject_rate_pct,no_choice_rate_pct`.
`page` is `ALL` or a path; `segment` is `ALL`, `paid_social` or `other`. For the sheet use rows where `page=ALL`
(segment `ALL` for the total, `paid_social` for ads). Days are America/Chicago. Production traffic only.

Raw SQL equivalent:
```sql
SELECT (hour AT TIME ZONE 'America/Chicago')::date AS day,
       sum(n) FILTER (WHERE event='banner_shown')   AS banner_shown,
       sum(n) FILTER (WHERE event='consent_accept') AS accepts,
       sum(n) FILTER (WHERE event='consent_reject') AS rejects
FROM consent_counts WHERE environment='production' GROUP BY 1 ORDER BY 1 DESC;
```
