# Campus Pickup Series

Siloed community pages, one per college campus. Each has its own page, nav and spirit colors, and feeds the same roster table and the same `/admin` dashboard. They do not link into the Mansfield club.

**Live:** `/campus` (series hub, plus "bring it to your campus" requests) and `/campus/arlington`.

## Rules
- No school names, logos, mascots or marks anywhere. Campuses are named by city and themed by color only. Every page carries the "independent, not affiliated" line. `tests/campus.test.mjs` fails the build if a school name appears.
- Roster is free interest-only for now: no Stripe, no waiver, no events. Ages 18 and older (checkbox). Needs attorney review of the waiver and terms before games or payments start (see WAIVER-CHECKLIST.md).

## Where things live
| Thing | Where |
| --- | --- |
| Pages | `campus.html`, `campus-arlington.html` (served via `vercel.json` rewrite) |
| Styles / theme | `assets/campus.css` (one `html[data-campus="slug"]` block per campus) |
| Form script | `assets/campus.js` (any `form[data-campus-form][data-campus]`) |
| API | `lib/campus-api.mjs`: `campus-join` (public), `admin-campus` (owner) via `/api/account?action=` |
| Validation, campuses, sports | `lib/campus.mjs` |
| Table | `campus_signups` (created by `npm run vercel-build`; filter `environment = 'production'`) |
| Dashboard | `/admin` People: "Campus" filter, tile, and a line on the dashboard. Delete works. |

## Add a campus
1. Add it to `CAMPUSES` in `lib/campus.mjs`.
2. Add a theme block in `assets/campus.css` (colors only).
3. Copy `campus-arlington.html` to `campus-<slug>.html`; change title, description, canonical, JSON-LD, copy, form `data-campus`.
4. `vercel.json`: add the `/campus/<slug>` rewrite and `/campus-<slug>` redirect.
5. Add the card to `campus.html`, the URL to `sitemap.xml` and `llms.txt`, and the page to `tests/seo.test.mjs`.
6. Make a share image like `assets/og-campus-arlington.jpg`.

## Open items
- [OWNER] Decide when campus games go live and who hosts them (Captains per campus is not built; events are still Mansfield-only).
- [OWNER] Counsel review before collecting payment or running games.
- [AGENT] Owner email alert on each new campus signup (not built; check /admin).
