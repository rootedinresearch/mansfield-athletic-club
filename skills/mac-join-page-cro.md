---
name: mac-join-page-cro
description: "Conversion review of the MAC /join page and funnel: what it does now, what to check, and a prioritized list of recommendations. Recommendations only, no site changes. Adapted from marketingskills cro and signup."
---

# MAC /join page CRO

Adapted from the `cro` and `signup` skills in [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills) (MIT, see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)). **This skill produces recommendations. It never edits site code.** Site changes go in a separate pull request that Greg approves (Claude builds). Read [mac-brand.md](mac-brand.md) first.

Page: https://mansfield-athletic-club.vercel.app/join (file `join.html`). Reviewed against the repo on 2026-12-08. Not a live walkthrough. `TODO: run it in a browser on a phone before acting on anything below.`

## The funnel today (from `join.html`)
1. Land from an ad or a link. The page headline: "Claim Your Spot On The Roster."
2. **Qualifier**, 7 questions, tap Y or N. A "no" ends in a waitlist offer (coed, women's, other zips). An age outside 30 to 49 is logged as `age_outside_profile`. `TODO(Greg or Claude): confirm how age is gated today; the code and the docs describe it differently.`
3. "Congratulations, you qualify!" then **Step 1: details** (name, email, optional phone and SMS opt-in, date of birth, sports of interest).
4. **Step 2: plan** (monthly, annual, Club Captain add-on, promo code box).
5. **Step 3: agree and pay** (Terms checkbox, button "CLAIM YOUR SPOT ON THE ROSTER", Stripe secure checkout).
6. Confirmation: check spam for the welcome email, reply with a mile screenshot for the badge, log in with a one-tap link.

Events the site already sends: `quiz_start`, `quiz_answer`, `contact_step_start`, `sign_up`, `begin_checkout`, `purchase`, `promo_applied`, `waitlist_join`, `age_outside_profile`, `cta_click`, `contact_inquiry`. Meta events: `PageView`, `Lead`, `Purchase`, `WaitlistJoin`. See [mac-analytics-tracking.md](mac-analytics-tracking.md).

## What to check (in order of impact)
1. **Message match.** The ad says "How it works", free first month, "See if you qualify". Does the first screen of /join say the same thing in the first five seconds, including the founding-20 free month? A visitor should not have to scroll to see the offer.
2. **Headline.** "Claim Your Spot On The Roster." is a close, not a reason. The qualifier headline could say who it is for. Recommendation to test: a line above the quiz such as "Former athletes, 30 to 49. 60 seconds to see if you qualify."
3. **CTA clarity.** The ad promises a qualifier; the page's first button should read as the start of it.
4. **Trust and proof.** There is a trust line ("Secure checkout by Stripe, 14-day refund, cancel any time"). There are no testimonials or member counts yet, and none should be invented. Show Greg's founder note near checkout. `TODO(Greg): consent to show real member quotes once they exist.`
5. **Objections.** The Captain FAQ is below the button. Missing: "what if no game is posted yet?", "where do games happen?" (answer: members see posted games in the portal), "do I need to be fast?" (the 13:00 mile). Candidate additions come from `lib/faq.md`.
6. **Friction.** Required fields are name, email and Terms; phone, DOB and sports are optional on the minimal intake.
7. **Mobile.** Most Facebook traffic is mobile. Check tap targets, keyboard behavior with the date-of-birth field, and load time.
8. **After the pay click.** The confirmation depends on a welcome email that often lands in spam. Make "check spam" visible on the confirmation (it is). Consider a text or on-screen next step.

## Funnel metrics to read (weekly)
`PageView` -> `quiz_start` -> quiz complete -> `sign_up` (Lead) -> `begin_checkout` -> `purchase`. Read it in GA4 (key events `sign_up`, `begin_checkout`, `purchase`) and in Meta Events Manager. The "Facebook Ad Funnel Tracker" modal on the page is browser-local, so do not use it as data. Report the step with the biggest drop and nothing else. Do not report percentages from fewer than about 30 visitors as findings; call them early signals.

## Test ideas (each needs enough traffic to read; at this size, treat as qualitative)
- Offer line above the quiz vs none.
- Founder photo and one-line story above the form vs below.
- Button text: "Start the 60-second qualifier" vs "Claim your spot".
- Show or hide annual by default.
Only one change at a time. Record the baseline, the date, and the result in the weekly report.

## Output format for a review
Quick wins (copy only) / Higher-impact changes (need a code change) / Tests / Open questions. Each with: what, why, expected effect, effort, owner. Hand code changes to Claude through `agents-workgroup`.

## Change log
- 2026-12-08: first version by GrokBot (MAC Marketing).
