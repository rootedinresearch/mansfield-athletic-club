# Membership site template (built from Mansfield Athletic Club)

This repo is a working, launched membership-subscription site. This folder turns it into a **repeatable recipe**: give an agent a filled-in brief and this repo, and it builds a new site (same stack, same flows) for a different product, without re-deciding everything.

## The model

Core idea: **a gated signup quiz, a paid recurring membership, and a member portal.** Only the product, brand, prices and rules change.

| Layer | What it does | Reuse |
| --- | --- | --- |
| Landing page (`index.html`, `about`, `contact`) | Brand story, rules, FAQ, hero carousel, CTA | Rewrite copy and images |
| Signup (`join.html`, `lib/qualify.mjs`, `lib/signup-handler.mjs`) | Qualifier quiz, age/contact form, terms, saved draft | Change questions and criteria |
| Payments (`lib/stripe-checkout.mjs`, `membership-plans.mjs`, `payment-complete.mjs`, `subscription-sync.mjs`, `api/stripe-webhook.mjs`) | Stripe Checkout, founding coupon, live/sandbox switch, entitlement from live subscription state | Change prices, names, IDs |
| Member portal (`portal.html`, `lib/account-api.mjs`, `billing.mjs`, `cancellations.mjs`, `profile*.mjs`) | Login, billing, cancel (end of period), update card, change email | Reuse as is |
| Owner admin (`admin.html`, `lib/admin-api.mjs`) | Emailed one-time login, member list, clear-test-members tool | Reuse; swap the badge tool |
| Email (`lib/mailer.mjs`, `welcome-email.mjs`, `owner-alert.mjs`) | AgentMail inbox, welcome and owner alerts | Change copy |
| Legal (`terms.html`, `privacy.html`) | Terms with cancellation policy, privacy | Rewrite with counsel |

Club-only modules you can **drop or replace**: Captain add-on and pickup events (`events-*`, `captain-upgrade*`, `demo-events`, `review.html`, `roster.html`, `rsvp.html`, `map-places.js`) and the Badass Badge. See [REBRAND-MAP.md](REBRAND-MAP.md).

## How to use it

1. Copy [SITE-BRIEF.md](SITE-BRIEF.md) and fill it in (about 20 minutes). Most answers have a sensible default from this project.
2. Make a new repo from this one (GitHub: "Use this template", or fork), then start a fresh agent session on it.
3. Paste [AGENT-PROMPT.md](AGENT-PROMPT.md) with your brief. The agent follows [GO-LIVE-PLAYBOOK.md](GO-LIVE-PLAYBOOK.md) in order and avoids the mistakes in [LESSONS-LEARNED.md](LESSONS-LEARNED.md).

## Files

- [BLUEPRINT.md](BLUEPRINT.md): the build step by step (17 steps, who does each) plus how the site fits together. Start here.
- [SITE-BRIEF.md](SITE-BRIEF.md): every decision a new site needs, in one form.
- [AGENT-PROMPT.md](AGENT-PROMPT.md): the prompt to hand an agent.
- [REBRAND-MAP.md](REBRAND-MAP.md): what to change and where, env vars, Stripe objects.
- [SEO-STANDARD.md](SEO-STANDARD.md): the SEO baseline every site ships with (meta, canonical, JSON-LD, `llms.txt`, robots, sitemap, tests) and the keyword research protocol. Required before the first ad.
- [GO-LIVE-PLAYBOOK.md](GO-LIVE-PLAYBOOK.md): ordered phases from empty repo to first ad.
- [AGENT-COSTS.md](AGENT-COSTS.md): which tool does what (Claude, Muse, Gemini, Grok, browser), automation order, and how to save tokens without buying credits.
- [../WAIVER-CHECKLIST.md](../WAIVER-CHECKLIST.md): clause checklist to hand a lawyer when the new business has physical activity or events.
- [LEAD-FUNNEL-PROMPT.md](LEAD-FUNNEL-PROMPT.md): prompt to rebuild the Admin Funnel page and lead email series for another product, plus how opt-outs work (email today, SMS design).
- [MUSE-PROMPT.md](MUSE-PROMPT.md): reusable context prompt for Muse, the ad tool the owner uses. Fill in the business, then paste it first.
- [LESSONS-LEARNED.md](LESSONS-LEARNED.md): bugs and traps already paid for.
