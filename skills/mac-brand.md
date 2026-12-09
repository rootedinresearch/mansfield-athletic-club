---
name: mac-brand
description: "Source of truth for Mansfield Athletic Club marketing. Photo style, copy rules, posting cadence, what to measure, and facts that must stay true. Read first before any post, ad, image, email or text."
---

# MAC brand skill (source of truth)

Mansfield Athletic Club (MAC) is a men's pickup sports club in Mansfield, TX (76063) for former competitive athletes in their 30s and 40s. It launched in early December 2026 as a test to see whether men want it. Site: https://mansfield-athletic-club.vercel.app. Join page: https://mansfield-athletic-club.vercel.app/join.

This file codifies what Greg decided in the first week so any agent can follow it without asking. If another file in this folder disagrees with this one, this one wins. If something here disagrees with Greg's latest plain-words instruction, Greg wins and this file gets updated.

Nothing goes live without Greg's plain-words yes (SAFETY.md in `agents-workgroup`). This file helps you draft and check. It does not approve anything.

## 1. Photo style
Every image, whether AI-generated, edited, or chosen:
- Photorealistic. Not illustration, not cartoon, not stock-looking studio shots.
- Natural light. Daylight, golden hour, overcast. No harsh flash, no neon gym lighting.
- Setting: a Mansfield, TX park (grass, trees, park court, trails, open field). Outdoor and local feeling.
- People: men in their 30s to 40s. Fit but real. Not 20-year-olds, not bodybuilders, not teenagers.
- **No text overlays** on the image. Words go in the post, not on the picture.
- **No logos** of any kind (no MAC logo, no brand logos on clothing or equipment).
- Show the activity: 3v3 outdoor basketball, 4v4 sand volleyball, ultimate frisbee, softball, pickup flag football, trail running, weighted-vest rucking.
- Never present a generated image as a photo of real members, a real event or a real location. No fake testimonials, no fake rosters. (The site already says its images are illustrations and are not claimed to show real members.)
- More detail: [mac-image-prompts.md](mac-image-prompts.md).

## 2. Copy rules
Every post and ad:
1. **Open with** `How it works:`
2. **Include the sentence** `The first month is free.` Use these exact words.
3. **Close with** `See if you qualify:` followed by the join link: https://mansfield-athletic-club.vercel.app/join (add the UTM tag from [mac-analytics-tracking.md](mac-analytics-tracking.md) for any link that goes in an ad or a scheduled post).
4. **Never mention 2:30pm** (or "2:30 PM", "2:30"). Do not name any specific meetup time, day, or place. Games are members-only and posted by Captains in the member portal. Say "weekend afternoons" at most.
5. Say **"ultimate frisbee"**, never just "ultimate".
6. Do not word anything like a secret meetup or a members-only club that hides things.
7. Voice: blunt, mature, no fluff, no juvenile slang. Short sentences. Talk like a former athlete talking to another one. See [mac-copywriting.md](mac-copywriting.md).
8. No claims about results, injuries, health outcomes or safety. No promises about how many men will show up.

Skeleton:
```
How it works: <1 to 3 short steps that match the real flow: take the 60-second qualifier, check out, get the one-tap login, tap "I'm in" on a posted game.>
<One line on who it is for and why it is different: former athletes, not beginners.>
The first month is free.
See if you qualify: https://mansfield-athletic-club.vercel.app/join
```

### Keep "The first month is free." true
The site says the first month is free **for the first 20 founding members, on monthly plans**, applied automatically at checkout while spots last. Annual plans do not get it. Before every batch is approved, check that spots remain.
- `TODO(Greg): how many of the 20 founding spots are left?` Stop using the sentence the day the 20th spot is taken, and tell Greg.
- `TODO(Greg): approve adding "for the first 20 founding members" to the sentence?` The exact short sentence is Greg's decision, so agents use it as written until he says otherwise. A free claim with no limit stops being true once the 20 spots are gone, so a limit in the same post is the safer wording.

## 3. Cadence
- 2 posts a day: **9:00 AM and 4:00 PM Central** (Mansfield local time).
- Always build 14 days ahead. See [mac-content-pipeline.md](mac-content-pipeline.md).
- Facebook first. Instagram gets the same posts once Greg has access to the account (see "Open items"). `TODO(Greg): confirm Instagram uses the same cadence.`

## 4. What to measure (in this order)
1. **Reach** first. Are Mansfield men seeing it?
2. **Comments** (real ones from real people, not spam or the team's own).
3. **Clicks** to /join.
4. **Joins** (qualifier completed, checkout, paid). Joins are what the test is for.

State the date range and baseline every time. A number with no baseline is unverified. Weekly report format is in [mac-analytics-tracking.md](mac-analytics-tracking.md).

## 5. Facts that must stay accurate
Use only what the site and `lib/faq.md` say. Current facts as of 2026-12-08:
- For: men around their 30s and 40s (the site age-gates 30 to 49) who played competitive sports (high school, college, club or military) and live or work in or near Mansfield. Also serves Arlington and Grand Prairie.
- Price: $7.99 per month or $79.99 per year. Club Captain adds $7 per month ($14.99 total, or $163.99 per year).
- Standards: show a sub-13:00 mile (screenshot from Strava, Apple Fitness or Garmin within 14 days of joining; earns the Badass Badge); stay active; be a good teammate.
- No leagues, no seasons, no season-long commitment. A game is real only once a Captain posts it.
- 14-day refund; cancel any time in the portal.
- Frequency of activity: **do not state it in any post.** The site says "twice a week" in places and "2x per month" in others. `TODO(Greg): pick one` (this conflict is on the TASKS.md board in `agents-workgroup`).
- Contact address: `TODO(Greg): pick the public address` (the FAQ says "Email Greg", `llms.txt` lists the AgentMail inbox).

## 6. What has worked
Empty. Fill this in from the weekly report, only after Greg agrees.
- (date) | winner | evidence with baseline | applies to

## 7. Open items for Greg
- Approval model for posts (batch yes, per-post yes, or auto-publish for posts that match this file): TASKS.md in `agents-workgroup`.
- Instagram access for @mansfieldathleticclub (the sign-up email is gone): TASKS.md in `agents-workgroup`.
- `TODO(Greg)` items above.

## Change log
- 2026-12-08: first version by GrokBot (MAC Marketing) from the rules Greg decided in the first week.
