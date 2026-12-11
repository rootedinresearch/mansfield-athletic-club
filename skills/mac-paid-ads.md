---
name: mac-paid-ads
description: "Meta (Facebook and Instagram) paid ads for MAC: objective, structure, creative testing, UTM naming, review rhythm, kill and keep rules. Adapted from marketingskills ads and ad-creative."
---

# MAC paid ads (Meta)

Adapted from the `ads` and `ad-creative` skills in [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills) (MIT, see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)). Read [mac-brand.md](mac-brand.md) first. Every ad follows the same copy and photo rules as organic posts.

**Who clicks:** Muse (or Greg) in Meta Ads Manager. GrokBot has no Meta access. GrokBot writes the copy, prompts, naming and the review. **Nothing is published, boosted, resumed or funded without Greg's plain-words yes** (SAFETY.md rules 3 and 4). A budget change is spending. Ask first.

## Where things stand
Per the notes in `agents-workgroup`, Facebook and Instagram ads already exist and were built by Muse. Greg says the Instagram page is being fed by ads. `TODO(Greg or Muse): current campaigns, status, daily budget, and results with baseline dates.` Do not copy account IDs, spend or logins into this public repo.

## Objective and destination
- Objective: Leads (the site fires a Meta `Lead` event when the join form is submitted) and, as it matures, Purchase (fires when payment is confirmed with value $7.99, $14.99, $79.99 or $163.99).
- Destination: https://mansfield-athletic-club.vercel.app/join. The qualifier is the first step, so the landing page promise must match the ad ("See if you qualify").
- Pixel and domain: already installed per the site. Do not change tracking from a marketing task.

## Audience
- Geography: Mansfield 76063 and nearby. Arlington and Grand Prairie are served too. `TODO(Greg): radius or ZIP list.`
- Age: 30 to 49 (the site age-gates on 30 to 49). Men.
- Let creative do the targeting: the concept ("former athletes", "13-minute mile") filters. Broad interest stacks are not needed at this size.
- Exclude: existing members and paid joiners when a custom audience exists. `TODO(Muse).`

## Creative testing (concept first)
Testing order: concept/angle, then hook, then image, then body copy, then CTA.
Test angles are in [mac-copywriting.md](mac-copywriting.md). Start with 4 to 6 distinct concepts, one image each, same mandatory structure. Only one variable per test pair. Write the hypothesis so it can lose: "If the standard angle beats family-fit on cost per Lead, keep the standard hook."

Per ad, deliver:
- Concept name, angle, pillar.
- Primary text (starts `How it works:`, contains `The first month is free.`, ends `See if you qualify:` + link).
- Headline (short, no text overlay on the image).
- Description and CTA button (use "Learn more" or "Sign up"; `TODO(Muse): choose by what Meta offers for the Leads objective`).
- Image prompt and file name from [mac-image-prompts.md](mac-image-prompts.md).
- Destination URL with UTM (below).
- Hypothesis and what result kills it.

## Naming and UTM
- Campaign: `mac_<objective>_<yyyymm>` (example `mac_leads_202612`).
- Ad set: `<audience>_<placement>`. Ad: `<angle>_<nn>` (example `standard_01`).
- Link: `https://mansfield-athletic-club.vercel.app/join?utm_source=facebook&utm_medium=paid&utm_campaign=<campaign slug>&utm_content=<ad name>`. The site reads `utm_source` and `utm_campaign` and stores them with the signup. The repo's template doc uses the same pattern.

## Budget (rules, not numbers)
- Meta daily budgets average over the week. A day can run over the daily budget. Do not "correct" by pausing mid-day without Greg.
- The starting plan in the repo's template doc is a small daily budget for 7 days on the Leads objective. `TODO(Greg): approved daily budget and end date.`
- Never raise a budget, add a payment method or boost a post without Greg's yes.

## Review rhythm and decision rules
Weekly operating check (also see [mac-analytics-tracking.md](mac-analytics-tracking.md)):
1. Reach and frequency. If frequency climbs above about 3 in the first week, the audience is small. Tell Greg; the answer may be a wider radius.
2. Click-through and link clicks to /join.
3. Leads and paid joins by ad (from `utm_content`).
4. Cost per Lead and cost per paid join, with the date range and baseline.

Starter rules (adjust with real data; these are suggestions, not facts):
- Do not judge an ad before it has spent about two days or has at least roughly 1,000 impressions.
- If an ad has clicks but no Leads, check the landing page and the pixel before blaming the creative.
- If an angle loses twice against others, retire it. Log it in `mac-brand.md` with evidence after Greg agrees.
- Keep one proven control ad running while testing new ones.

## Compliance flags
- The free month is limited to 20 founding members. Say so when spots run low.
- No health claims, no before-and-after, no "guaranteed" language.
- Meta may require labeling for realistic AI images. Muse checks the current rule when building the ad.
- Ads that sound like a secret meetup get rejected by readers and by policy. Say plainly what it is.

## Change log
- 2026-12-08: first version by GrokBot (MAC Marketing).
