# Payments handoff — December 1, 2026

## Branch and publication audit

Audit baseline: `main` commit `cea2fc110daa7602431576be202285458cf7f72d`.

All seven prior application PRs (#1–#7) are merged. Each PR head is a Git ancestor of this main commit. All Git branches represented across the project's 49 deployment records were accounted for:

| Branch | PR | Result |
| --- | --- | --- |
| fix/extract-static-site | #1 | Merged |
| update/club-photos | #2 | Merged |
| fix/verified-sheet-signups | #3 | Merged |
| feat/intake-quiz-welcome-stripe | #4 | Merged |
| feat/promo-codes | #5 | Merged |
| feat/refund-policy-v4 | #6 | Merged |
| feat/monthly-annual-checkout | #7 | Merged |

Historical preview/deployment records are not unmerged Git work. No branches, deployments or resources were deleted. Test-only CLI deployments have no Git branch changes to merge. Do not promote the isolated catalog/audit deployments: they are not the public website.

This documentation update is a new PR and needs its own merge. It does not change checkout behavior or turn on real payments.

## Current payment state

- Public application uses sandbox checkout. Do not enable real payments without explicit approval and a verified live configuration.
- Neon is the roster source of truth (`roster_signups`); filter `environment = 'production'` to exclude preview tests.
- Project inbox: `mansfield-athletic-club-76063@agentmail.to`. Welcome email delivery for the latest completed checkout was not independently verified.
- Prices: base $7.99/month or $79.99/year. Captain is a separate recurring add-on: +$7/month or +$84/year, totals $14.99/month or $163.99/year.
- THE STARTING LINEUP: “Twenty guys. The original roster. Where Mansfield Athletic Club began.” Base monthly first invoice only; Captain remains payable. Annual excluded. No coupon expiration was configured.
- DOB uses MM/DD/YYYY in the form and ISO YYYY-MM-DD in storage. Quiz Back/forward/restart fixes are merged.

## Sandbox evidence

Tests used citron-engine account `acct_1UhXtuGixHxSNN9B`, test credentials only.

### Automated provider/payment tests (03:34–03:38 UTC)

Actual app-created Checkout sessions had the expected totals. Separately created sandbox subscriptions paid their initial invoices with Stripe's test payment method:

| Plan | First invoice | Result |
| --- | ---: | --- |
| Starting Lineup monthly base | $0.00 | Paid |
| Starting Lineup monthly + Captain | $7.00 | Paid |
| Annual base | $79.99 | Paid |
| Annual + Captain | $163.99 | Paid |

Independent Neon readback confirmed four labeled preview rows as paid with matching periods/Captain flags and subscription IDs. These test rows remain identifiable by campaign `mac-sandbox-20261201-0332`; they are not real customers. All four API-created test subscriptions were canceled, test customers deleted, and generated Checkout sessions expired. Two sandbox coupon redemptions were consumed; the live offer was untouched.

Payment-recording tests used simulated completed Checkout objects backed by these real sandbox invoices. Handler-level signature tests returned 200 on duplicate signed envelopes and 400 for invalid signatures. These tests were not Stripe network deliveries.

A declined-payment test using `pm_card_chargeCustomerFail` returned HTTP 402 / `card_declined`; no active subscription was created and the test customer was deleted.

### Browser and real Stripe webhook delivery

The browser quiz/contact/monthly+Captain flow created a $7 test Checkout session. The preview browser could not operate the external hosted Stripe page. The owner subsequently reported completing a hosted sandbox checkout.

At **2026-12-01 04:02:56.203 UTC** (**November 30, 10:02:56 PM CST**), Vercel request logs recorded an actual Stripe-user-agent POST to `/api/stripe-webhook` with **HTTP 200** on the configured sandbox test preview. The handler rejects invalid signatures before processing, so this confirms end-to-end network delivery and signature acceptance.

This 200 alone does not prove the latest member row or email delivery. The owner's latest signup/payment record, welcome email, 3DS behavior, and cancellation-return UI still need independent confirmation. The user-completed test subscription was not canceled by the agent; inspect/cancel it in the sandbox when finished.

The webhook test preview has a hostname-specific Deployment Protection exception. It is publicly accessible. This exception is not a project-wide protection disable; review/remove it after sandbox testing is complete. Preview webhook destination must point to the exact deployment that has its matching Preview signing secret.

## Live catalog prepared, not activated

Verified live account: `acct_1UhgxU2d7IaqsvTi`, business name Mansfield Athletic Club, charges and payouts enabled at inspection. It is distinct from Garden Cheat Codes and citron-engine.

| Setting | Live value |
| --- | --- |
| Membership product | `mac_membership_live_v1` |
| Monthly Price ID | `price_1UhhaK2d7IaqsvTiw7GOpLJb` |
| Annual Price ID | `price_1UhhaK2d7IaqsvTiiO0WlxQs` |
| Captain product | `mac_captain_live_v1` |
| Captain monthly Price ID | `price_1UhhaL2d7IaqsvTi8i1XR25B` |
| Captain annual Price ID | `price_1UhhaL2d7IaqsvTi6l0EruXD` |
| Captain monthly lookup key | `mac_captain_monthly_live_v1` |
| Captain annual lookup key | `mac_captain_annual_live_v1` |
| Starting Lineup coupon | `mac_starting_lineup_live_v1` |

Live coupon: 100% off once, restricted to base product, 20 fresh live redemptions, no expiry. The application must additionally enforce monthly-only use. Sandbox redemptions do not carry into this live allowance.

The live integration is connected Production-only under the `LIVE_` prefix. Existing application code reads `STRIPE_SECRET_KEY`, not `LIVE_STRIPE_SECRET_KEY`; connection alone does not activate live checkout. Other prefixed sandbox integrations also exist—do not select credentials by resource name alone.

Owner saved `STRIPE_WEBHOOK_SECRET` separately for Production (live destination) and Preview (sandbox destination). Values must remain private and must not be copied to Git, logs, or chat. Presence alone does not establish the live signing secret is correct; actual live delivery is not verified.

## Remaining activation checklist

> Superseded: the current, maintained task list is [LAUNCH-STATUS.md](LAUNCH-STATUS.md). This section is kept for history.

1. Independently confirm the owner's completed sandbox subscription, corresponding Neon row and email delivery. Clean up that test subscription when finished.
2. Verify live Stripe account identity again before any switch. Leave Garden Cheat Codes untouched.
3. ~~Configure application credential selection~~ **Code done (live-switch PR):** the app uses the live key only when `VERCEL_ENV=production` AND `LIVE_PAYMENTS_ENABLED=1` AND `LIVE_STRIPE_SECRET_KEY` is a live key. Otherwise it stays on sandbox (Preview never uses live; a live key in `STRIPE_SECRET_KEY` outside enabled Production is refused). In live mode the live Price IDs, Captain lookup keys and coupon are hardcoded (env overrides ignored), and each checkout verifies the price is live-mode with the right amount/product and that the coupon is 100%-once and restricted to the base product (monthly-only is enforced by never attaching it to annual). **Real charges stay OFF until the owner sets `LIVE_PAYMENTS_ENABLED=1` in Production (step 6).**
4. Confirm the live webhook destination targets the public site's `/api/stripe-webhook` and subscribes to `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Validate the Production signing secret without exposing it.
5. Deploy the actual application without moving public domains first; inspect billing mode, prices, coupon scope and handler readiness. Catalog/audit deployments must never be promoted.
6. Obtain explicit go-live approval before changing customer-facing checkout to real charges. Then publish and verify delivery/roster consistency.
7. Add stronger anti-abuse controls before large ad campaigns. Review subscription lifecycle handling beyond initial checkout (renewal failures, cancellations and refunds); initial-payment status alone is not a complete membership entitlement system.

## Manual steps (cannot be done by an AI agent; owner must do in Vercel/Stripe)

These need dashboard access that coding agents do not have. Check each off here when done.

### New-member owner alert (code merged in PR #9)

On each paid, qualified signup the app emails the owner the member's details (name, email, phone, DOB, plan, Captain, founding offer, source, Stripe IDs) from the AgentMail inbox. Test/preview signups are tagged `[TEST]` in the subject. It sends once per member (`owner_notified_at`). With no `OWNER_ALERT_EMAIL` set, nothing is sent.

- [ ] In Vercel (Settings > Environment Variables) add `OWNER_ALERT_EMAIL` = `greg.hladik@gmail.com` for **Production and Preview** (comma-separate to add more recipients).
- [ ] Redeploy the latest deployment so the variable applies.
- [ ] Run one sandbox checkout on Preview and confirm a `[TEST]` alert reaches that inbox (check spam; first message from the AgentMail sender may be filtered).
- [ ] Before going live, confirm the Production alert arrives for a real signup (no `[TEST]` tag).

Other owner-only items remain in the activation checklist above (live credentials, webhook secret validation, go-live approval).
