---
name: mac-referrals
description: "MAC's member referral program: how the codes work today, where members share, copy for friend invites, what to measure. Adapted from marketingskills referrals."
---

# MAC referrals

Adapted from the `referrals` skill in [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills) (MIT, see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)). The program is already built into the site. This skill is about how to talk about it and measure it. Read [mac-brand.md](mac-brand.md) first. Do not change program rules from a marketing task.

## How it works today (from `lib/faq.md` and the site)
- Every member gets a personal code (looks like `MAC-XXXXXX`) and a referral link from the member portal ("Share 10 free trials").
- A friend who uses it gets a **free first month**. The code covers Club Captain too if the friend adds it. Monthly plans only, one free-month offer per checkout (a code replaces the automatic founding free month; they do not stack).
- Each code works for up to **10 friends**. When all 10 have joined and paid, the member gets **3 more months free**.
- Friends open the member's invite link and the code is applied automatically. They take the same qualifier and sign the waiver at sign-up. There is no drop-in without joining.
- The `/share` page writes a ready-made message and has buttons for Facebook, Instagram, text and copy. Facebook and Instagram do not allow a site to fill a post, so the message is copied and the member pastes it.
- Admin members get codes too. The owner can send members invite emails (10 wording options exist in `lib/email-templates.mjs`).

## The loop
Trigger (the member gets their welcome email and logs in) -> share (portal, `/share`, a text to a friend) -> friend qualifies and joins with the code -> reward at 10 paid friends.

## Why it fits MAC
The product is a roster of peers. A man joins because he trusts another former athlete. Referral copy should sound like one man vouching for another.

## Copy rules
- Same brand rules as all copy ([mac-copywriting.md](mac-copywriting.md)). A referral post still opens `How it works:` and closes with `See if you qualify:` and the link. Use the member's referral link as the link only when the member posts it. Marketing posts use the plain /join link with UTM.
- Say "free first month" for a friend and "3 months free" for the member only when all 10 have joined and paid. Do not shorten that to "3 months free for any friend".
- Never imply a member earns cash. It is free time.
- Never post or reuse a real member's code in marketing.

## Ideas to test (all need Greg's yes)
1. A Page post explaining the loop in plain words: "Each member can give 10 friends a free first month."
2. A "bring one friend" ask in the welcome email, one email only.
3. A Captain-hosted game with a "bring a guy from your old team" angle. Each guest still has to join first.
4. A nudge to members who have not shared yet, after they have attended a game. (Tie to a real RSVP, not just login.)
Hypothesis format: "If we ask after the first game, share rate beats asking at signup."

## Measure
- Members who shared (opened `/share` or copied a code) / members.
- Referred joins / total joins. Paid referred joins.
- Codes with at least 1 paid friend; codes that reached 10.
- Abuse checks: many signups on one code in one day, or friends who cancel inside the refund window. Report to Greg; do not act.
`TODO(Greg or Claude): the share and code-use counts live in admin and the database; ask for an export. Do not copy member data into this repo.`

## Open points for Greg
- Does a code that reaches 10 still need a real person check? The FAQ describes it as automatic.
- Referral program terms: confirm the public terms page matches the FAQ (a site change, not a marketing change).

## Change log
- 2026-12-08: first version by GrokBot (MAC Marketing).
