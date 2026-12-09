---
name: mac-email-sms
description: "MAC lead follow-up and member email and text drafting: what exists today, copy rules, sequences worth proposing. Drafts only; Greg approves every message to a real person. Adapted from marketingskills emails."
---

# MAC email and SMS

Adapted from the `emails` skill in [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills) (MIT, see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)). Read [mac-brand.md](mac-brand.md) first.

**Hard rules.** SAFETY.md (private `agents-workgroup` repo): do not email or message customers or leads without Greg's yes. Test mail goes only to Greg. Never put names, emails or phone numbers in this repo. Agents draft. Greg sends or approves each send.

## What exists today (from the code)
- **Welcome email** after sign-up, with a one-tap login link. Members are told to check spam. It asks for the sub-13:00 mile screenshot (reply to the email).
- **Lead follow-up** (people who started the form and did not pay). The admin has a default message in `lib/lead-outreach.mjs`: "Your spot on the Mansfield Athletic Club roster", signed Greg, with the /join link. Greg sends it from admin.
- **Invite emails** for members to share (10 wording options in `lib/email-templates.mjs`), plus an event email, a host email and reminders for games.
- **Text:** an optional SMS opt-in on the join form (unchecked by default). Rule: never pre-check it. Opt-out is "Reply STOP". `TODO(Greg): what SMS tool, if any, sends them.`
- **Sender:** the club inbox (AgentMail). `TODO(Greg): public contact address.`

## Copy rules
- Same voice as everything: blunt, mature, no fluff ([mac-copywriting.md](mac-copywriting.md)). One email, one job. Plain text beats designed email at this size.
- Posts must open with `How it works:`. **Emails and texts are one-to-one, so the opener is not required, but keep the facts and the offer rules**: the free month is for the first 20 founding members on a monthly plan; never mention 2:30pm or any specific game time; say "ultimate frisbee".
- Subject lines state the content in under about 50 characters.
- One link. For a lead who already took the qualifier, link to /join with the UTM tag (`utm_medium=email`).
- No guilt, no fake urgency. Say the real number of spots left, or say nothing.

## Sequences worth proposing (draft only; Greg decides)
1. **Lead nudge (qualified, did not pay).** Day 1 (a few hours after), day 3, day 7. Each one reason: (1) your spot is held, here is the link; (2) the first game or Captain news, only if true; (3) last note, the founding spots left.
2. **New member first week.** Day 0 welcome (exists). Day 2: how to RSVP and what a Captain is. Day 5: reply with your mile screenshot for the Badass Badge. Day 7: bring a friend (referral code).
3. **Inactive member.** After 30 days of no RSVP, one note from Greg asking what would make a game work for them. Real questions, not a discount.
4. **Cancel feedback.** The site already asks for a cancel reason. Do not add win-back discounts without Greg.
Metrics: delivery to inbox vs spam (test with Greg's own inboxes), opens are unreliable, so use clicks and paid joins.

## Checklist before you give Greg a draft
- [ ] Each fact is on the site or in `lib/faq.md`.
- [ ] No names, emails or phones from real people in the draft or the repo.
- [ ] The offer sentence matches what is true today (spots left).
- [ ] The unsubscribe or "reply STOP" language is present where required. `TODO(Greg or counsel): confirm legal requirements for marketing email and texts.`

## Change log
- 2026-12-08: first version by GrokBot (MAC Marketing).
