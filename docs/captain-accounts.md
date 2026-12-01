# Captain accounts (phase 1: accounts + access control)

Captains are members who pay for the Club Captain add-on. They will schedule pickup games (sport, map pin, time, notes) that appear on the public page after owner approval (phase 2, not built yet). Phase 1 is accounts, login, password reset and keeping access in step with billing.

## Automatic flow
1. Member pays (Captain add-on included). `recordCheckout` marks `captain_active = true`, creates a `captain_accounts` row without a password, and emails a one-time **create your Captain account** link (valid 7 days) from the club inbox. Claimed once via `roster_signups.captain_invited_at`; released on failure so Stripe retries.
2. The `/join` confirmation page shows a Captain section next to the mile-screenshot steps (only for paid Captains).
3. They set a password at `/captain`, then log in. Password reset: `/captain` > Forgot password > emailed one-hour link. Setting a password signs out all sessions.
4. Billing sync: Stripe `customer.subscription.updated` / `.deleted` update `subscription_status`, `payment_status` and `captain_active`. A Captain who cancels, fails to pay, or drops the add-on loses access and their sessions are deleted.

## Security notes
- Passwords: scrypt with per-password salt (Node crypto). 10 to 200 characters.
- Sessions: random 256-bit token, only its SHA-256 stored; HttpOnly, Secure, SameSite=Lax cookie, 14 days. POSTs reject cross-origin requests.
- Login lockout: 8 failed attempts per email per 15 minutes. Reset requests are throttled (3 per hour per account). Forgot-password always returns the same message.
- Not yet: CAPTCHA, per-IP rate limiting, MFA.

## Manual steps (owner; cannot be done by an AI agent)
- [ ] In Stripe (sandbox, and later live) edit the webhook destination to also send **`customer.subscription.updated`** and **`customer.subscription.deleted`**. Without these, cancellations will not revoke Captain access.
- [ ] After merging, confirm the Vercel build created the `captain_*` tables (the build fails loudly if the SQL is wrong).
- [ ] Run a sandbox checkout with Captain: confirm the account-setup email arrives, set a password at `/captain`, log in, then cancel the sandbox subscription and confirm login is refused.
- [ ] Optional: set `SITE_URL` in Vercel Production to the public domain so emailed links use it (default is the vercel.app URL).
