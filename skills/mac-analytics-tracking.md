---
name: mac-analytics-tracking
description: "MAC tracking and reporting: UTM naming, the events the site already sends, where to read them, and the weekly report format (reach first, then comments, clicks, joins). Adapted from marketingskills analytics and conversion-tracking."
---

# MAC analytics and weekly report

Adapted from the `analytics` and `conversion-tracking` skills in [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills) (MIT, see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)). Read [mac-brand.md](mac-brand.md) first. **This skill never changes tracking or site code.** If something is broken, write it up and hand it to Claude through `agents-workgroup`. Don't put analytics IDs, ad account IDs or spend in this public repo.

## Principles
- Track for decisions, not data. The decision this week: which angle gets more Mansfield men to see it, react, click, and join?
- State the **baseline and date range** with every number. A number without one is unverified.
- Compute, do not eyeball. Use summed counts, not averages of rates.
- Match windows: compare the same posting slot, format, paid or organic, and post age.
- A platform number is the platform's. A reviewed number is yours. Label which is which.

## What to measure, in order
1. **Reach** (Facebook Page insights, Ads Manager).
2. **Comments**, reviewed: remove spam, the team's own, and coordinated filler. Record how many were removed. Do not call anyone a bot from a generic compliment.
3. **Clicks** to /join (link clicks in Meta, `cta_click` and page views in GA4).
4. **Joins:** qualifier completed (`sign_up` / Meta `Lead`), checkout started (`begin_checkout`), paid (`purchase`).

## UTM standard
Every link in a post or ad goes to /join (or another site page) with:
`?utm_source=<facebook|instagram|text|email|group>&utm_medium=<paid|organic|referral|email|sms>&utm_campaign=<slug>&utm_content=<post or ad id>`
- `utm_campaign` examples: `mac-launch`, `mac-leads-202612`.
- `utm_content` for organic posts: `YYYYMMDD-slot-angle` (example `20261215-0900-standard`). For ads: the ad name (example `standard_01`).
- Lowercase, hyphens or underscores, no spaces, no names. The site stores `utm_source` and `utm_campaign` with the signup. `utm_medium` and `utm_content` show in GA4 only.

## Events the site already sends (from the code, 2026-12-08)
| Event | Fires when |
|---|---|
| `cta_click` | a main button on the home page is clicked |
| `quiz_start`, `quiz_answer` | the qualifier is begun, each answer |
| `contact_step_start` | the details step is opened |
| `age_outside_profile` | date of birth outside 30 to 49 |
| `promo_applied` | a promo code is applied |
| `sign_up` (method `roster_form`) | the roster form is submitted |
| `begin_checkout` | checkout is opened |
| `purchase` | payment is confirmed; includes the plan's value |
| `waitlist_join` | the waitlist form is submitted |
| `contact_inquiry` | the contact widget is submitted |
Meta Pixel: `PageView`, `Lead` (form submit), `Purchase` (payment confirmed, value and currency), custom `WaitlistJoin`.
GA4 is installed on every public page.
Per `docs/LAUNCH-STATUS.md`: `sign_up` and `begin_checkout` were marked as key events on Dec 2; `purchase` was to be marked after the first live purchase. Real payments were still off at that time. `TODO(Greg): confirm the purchase event is a key event and payments are live.`

## Known tracking gaps (recommendations, not changes)
- The Meta Pixel fires only `Lead` and `Purchase` as conversion events. Account creation after payment is not tracked in Meta (noted in `docs/LAUNCH-STATUS.md`).
- Pixel events can take up to 30 minutes to appear. Check Events Manager "Test Events" before a conclusion.
- Verify a conversion by doing it (test mode) and watching the event arrive. Do not trust a dashboard alone.
- A Privacy page sentence disclosing the Meta Pixel was a listed to-do. `TODO(Greg or Claude).`

## Where to read numbers
| Number | Where | Who pulls it |
|---|---|---|
| Reach, comments, post clicks | Facebook Page insights, Meta Business Suite | Muse or Greg |
| Spend, reach, link clicks, Leads, cost per Lead | Meta Ads Manager | Muse or Greg |
| Sessions by source, key events | GA4 | Greg (or an agent he signs in) |
| Roster size, paid joins, source | admin People list, database | Greg or Claude |
GrokBot cannot log in to any of these. Someone pastes or exports the numbers; GrokBot checks the math and writes the report.

## Weekly report (every Monday, one page)
```
MAC weekly marketing report: <date range> (baseline: <prior week or launch date>)
1. Reach: total, per post (best 3, worst 3), paid vs organic.
2. Comments: raw, excluded (spam/team/filler) and why, reviewed. Notable real questions (themes only, no names).
3. Clicks to /join: Meta link clicks vs GA4 sessions by utm_source and utm_content. Note any gap.
4. Joins: qualifier starts, completions, checkouts begun, paid. Founding spots left.
5. What won and why (with the numbers). What lost.
6. One change for the next batch. One thing to keep.
7. Data problems and unverified numbers.
8. Needs Greg: decisions, approvals.
```
Rules: no number without a source and a window; no conclusion from fewer than about 30 visits or a handful of reactions (call it an early signal); never include member names, emails or phone numbers.

## Change log
- 2026-12-08: first version by GrokBot (MAC Marketing).
