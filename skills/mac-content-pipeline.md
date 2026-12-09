---
name: mac-content-pipeline
description: "The rolling 14-day content loop for MAC: generate, make artwork, approve, schedule, report, feed winners back. Who does each step and where Greg says yes."
---

# MAC 14-day content pipeline

Status: **proposal.** Greg has not yet chosen how posts are approved. Until he does, agents may draft and prepare, and may not schedule or publish anything. The open decision is on TASKS.md in the private `agents-workgroup` repo.

Inspired by the loop and calendar-batching ideas in the `social`, `content-strategy` and `marketing-loops` skills of [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills) (MIT, see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)).

## The loop
Always stay 14 days ahead. 2 posts a day at 9:00 AM and 4:00 PM Central = 28 posts per batch.

| # | Step | Owner | Output | Greg's yes? |
|---|---|---|---|---|
| 1 | **Generate the batch.** Posts and an image prompt for each, from [mac-social-content.md](mac-social-content.md), [mac-copywriting.md](mac-copywriting.md) and [mac-image-prompts.md](mac-image-prompts.md). Check against [mac-brand.md](mac-brand.md). | GrokBot | a batch sheet: date, slot, pillar, angle, text, link with UTM, image file name, image prompt, alt text | no (draft only) |
| 2 | **Make the artwork.** One image per post. Reject anything that breaks the photo rules. | Gemini (as Greg set it up), or GrokBot | image files named per the convention | no |
| 3 | **Approve.** Greg reviews the batch. | Greg | a plain-words yes in chat | **yes, required** |
| 4 | **Schedule in Facebook.** Enter approved text and images in Meta's scheduler at the planned slots. Instagram only after access is fixed. | Muse, or Greg in Meta Business Suite. GrokBot has no Meta access | scheduled posts | needs step 3 |
| 5 | **Verify.** Open the scheduled list, check count, times, links, images. Fix mistakes. | Muse or Greg | a short note of what was checked | no |
| 6 | **Report.** Weekly (Monday): reach first, then comments, clicks, joins. Use the report format in [mac-analytics-tracking.md](mac-analytics-tracking.md). | GrokBot, from numbers Muse or Greg pastes or exports | a one-page report | no |
| 7 | **Feed winners back.** Propose edits to `mac-brand.md` ("What has worked") and the next batch. | GrokBot proposes, Greg agrees | a pull request | **yes** to change the brand skill |

## Approval options for Greg (his call, not the agents')
- **A. One approval per batch.** Greg says yes to the 14-day batch once. That yes covers every post in the batch exactly as shown. A new batch needs a new yes. Recommended middle path.
- **B. Approval per post.** Safest, slowest.
- **C. Auto-publish what matches the brand skill.** Needs Greg to amend SAFETY.md rule 4 himself. A script or agent still must not be able to change the brand skill and post in the same step. Keep step 7 behind Greg's yes.
Under every option: ads, boosts, replies to real people, and anything that spends money still need Greg's yes.

## Batch sheet columns
`date | slot (0900 or 1600 CT) | pillar | angle | post text | link with UTM | image file | image prompt | alt text | status (draft, approved, scheduled, live) | approved by and when`

## Rules
- If the free-month spots run out, pause the sentence and tell Greg before the next batch.
- Never schedule a post that names a game time, day or place.
- Never reuse a failing batch. Fix the cause in the skill first.
- If Muse or Greg change a scheduled post, record it in the batch sheet. The sheet is the source of truth.
- Keep customer and member data out of the sheet and out of this repo.
- `TODO(Greg): where does the batch sheet live (Google Sheet in his Drive is the likely home)? Do not put it in this public repo.`

## Change log
- 2026-12-08: first version by GrokBot (MAC Marketing).
