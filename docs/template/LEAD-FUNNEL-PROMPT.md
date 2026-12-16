# Lead funnel template prompt

Reusable prompt to rebuild the MAC **Admin > Funnel** page and the automatic lead email series for another product. Paste everything below the line into a build agent on the new repo, fill in the `{{BRACKETS}}`, and hand it to the agent.

Reference implementation in this repo: `lib/lead-series.mjs` (state, sender, unsubscribe, owner view), `lib/lead-api.mjs` (lead capture), `lib/events-api.mjs` (`lead-unsubscribe*` routes and the daily cron hook), `lib/email-templates.mjs` (the five emails), `admin.html` (the "lead funnel" block, search for `badgeCells`).

## How opt-out works today (email)

- Every series email carries a **Stop these emails** link in the footer. It is an HMAC-signed link (`leadUnsubToken`). The link only opens a confirm page (GET). The change happens on a button press (POST), so mail scanners and link previews cannot unsubscribe anyone.
- The POST sets `roster_signups.series_unsubscribed_at = now()`.
- The sender query (`runLeadSeries`) skips any row where `series_unsubscribed_at IS NOT NULL`, and `seriesState` returns status `unsubscribed` with `next: null`. So nothing further is ever queued for that lead. Signing up again does not clear the flag (the signup upsert does not touch it).
- It also stops on payment (`paid`), on `qualified = false`, after email 5, or after 40 days.
- On the Funnel page the lead's sub-label reads "Unsubscribed" and the top summary counts it. **Gap:** the five badge cells for that lead still show their old projected dates. The template below fixes this by greying the remaining badges and showing a red "Opted out" chip so it is obvious the journey ended there.
- The unsubscribe covers the lead series only. Receipts, member reminders and owner alerts are separate sends and are not affected.

## How it would work for text messages

The same pattern, with stricter rules because texting is regulated (TCPA, carrier 10DLC rules):

1. **Consent first.** Texts only go to leads with `sms_consent = true` (the join form already captures this, unchecked by default, with a timestamp in `sms_consent_at`). Keep the exact consent wording and a timestamp as evidence.
2. **Opt-out is a reply, not a link.** Every text includes "Reply STOP to opt out". An inbound webhook from the SMS provider (Twilio, RingCentral and similar) receives replies. STOP, STOPALL, UNSUBSCRIBE, CANCEL, END and QUIT set `sms_opted_out_at = now()` and send one confirmation text. START or UNSTOP clears it. HELP gets the help text. Providers such as Twilio also block sends to a number that replied STOP at their end, but your own flag is still the source of truth for the Funnel page.
3. **Separate from email.** A lead can opt out of texts and keep emails, or the reverse. Store `sms_opted_out_at` next to `series_unsubscribed_at`. A "stop everything" option sets both.
4. **Same state machine, one lane per channel.** `seriesState` gets a `channel` argument. Text steps live in their own list (for example 3 texts instead of 5 emails), logged in a `lead_messages` table with `channel`, `step`, `status`, `sent_at`, so the dedupe claim before sending works the same way.
5. **Quiet hours.** Send only 9am to 8pm in the lead's local time (the club uses Texas time). The daily cron becomes an hourly one for the text lane, or you pin a send hour.
6. **Funnel page.** Each lead row gets a second badge row (or a toggle) for texts: 💬 icons per step, a green check when sent, grey when skipped, and the red "Opted out (STOP)" chip with the date when they reply STOP. The summary adds "N texted, N opted out of texts".
7. **Never text without a stored phone in E.164 format, and never reuse a number someone opted out on for a different list.**

---

## The prompt (paste from here)

You are adding a **lead funnel** to {{PRODUCT NAME}}: an owner-facing "Funnel" page that shows where every lead is in the communication journey, plus the automatic series that moves them along. Model it on the reference implementation in `docs/template/LEAD-FUNNEL-PROMPT.md` and the files it names (`lib/lead-series.mjs`, `admin.html` funnel block). Make as few decisions as possible; anything marked DEFAULT is decided.

### Inputs (fill in)

- Product and brand: {{name, one-line offer, brand colors, accent color}}
- Who is a lead: {{DEFAULT: anyone who submitted the signup form and has not paid}}
- What counts as converted: {{DEFAULT: first successful payment}}
- Steps (DEFAULT is 5 emails over 14 days; give each a short badge label (1 to 2 words) and one emoji icon):

| Step | Hours after signup | Badge label | Icon | Purpose |
| --- | --- | --- | --- | --- |
| 1 | {{1}} | {{Finish signup}} | {{🏁}} | {{Link back to checkout}} |
| 2 | {{48}} | {{What you join}} | {{📍}} | {{What the product is}} |
| 3 | {{120}} | {{Your team}} | {{🤝}} | {{Social proof or community}} |
| 4 | {{216}} | {{Still open}} | {{⏳}} | {{Urgency}} |
| 5 | {{336}} | {{Last note}} | {{👋}} | {{Ask why they did not join}} |

- Channels: {{email only (DEFAULT) | email + SMS}}
- Timezone and send hour: {{America/Chicago, 13:00 UTC daily cron (DEFAULT)}}
- Legal footer address and sender name: {{...}}

### Build

1. **Data.** Add to the signups table: `series_unsubscribed_at`, `sms_opted_out_at` (if SMS), and a `lead_emails` log table (`roster_signup_id`, `status` pending/sent/failed/skipped, `series_step`, `sent_at`, `subject`, `body_text`) with a unique index on (`roster_signup_id`, `series_step`) so a step can be claimed once. Add a one-row `lead_series_settings` table (`enabled`, `starts_at`).
2. **State logic (pure, tested).** One function `seriesState({lead, sent, now, enabled, startAt})` returns `{status, steps[], next}`. Statuses: `active`, `paused` (switched off), `joined`, `unsubscribed`, `done`, `not-eligible`, `too-old`. Each step is `sent`, `next`, `later` or `skipped`, with a projected `dueAt` and a "tomorrow / in 3 days" label. Rules: min gap of 20 hours between emails, a step overdue by more than 72 hours is skipped (so turning the series on never floods old leads), leads older than 40 days are not enrolled, the clock runs from the signup time, and the series never sends before `startAt`.
3. **Sender.** A daily cron calls `runLeadSeries`. It runs only in production and only when switched on, caps sends per run (25), claims each (lead, step) row as `pending` before sending, marks `sent` or `failed`, and retries failed rows next run. Turning the series on starts it tomorrow morning, never today.
4. **Opt-out (must ship, see "How opt-out works today").** Signed link in every email footer, GET shows a confirm page, POST records the opt-out. The sender and `seriesState` both honor it. Paying also ends the series. Show the opt-out date on the lead.
5. **Owner page.** A "Funnel" tab with: a status box ("Series is ON/OFF" with a Turn on/off button and a confirm dialog that explains what will happen), a one-line summary ("8 in the series, 14 emails sent, 0 joined after an email, 0 unsubscribed"), and the lead grid:
   - One row per lead: name in bold, a small status line ("In the series, signed up Dec 12"), then one badge per step, then a final 🏆 Joined badge.
   - Badge look: a circular icon with the step label under or beside it. Green ring and "✓ Dec 12" when sent. Amber ring and bold date ("tomorrow · Dec 17", "in 2 days · Dec 18") for the next due step. Dim grey ring and plain text ("in 5 days · Dec 21") for later steps. "skipped" in grey for skipped steps. A gold-filled 🏆 with "✓ Joined" for converted leads.
   - **Opted-out leads:** every unsent badge turns flat grey with a line-through date, and a red "Opted out Dec 14" chip replaces the next-due badge. Joined leads show all remaining steps as "not needed".
   - Rank order: active leads by soonest next email first, then joined, then everyone else. Dark theme matching the admin; the header row sticks; one-line rows; horizontal scroll on phones.
   - Hover or long-press on a lead shows name, email and status.
6. **Emails.** Store the copy as editable templates (`lead-series-1` to `-5`) so the owner can reword them in the existing Emails screen without a deploy. Variables: `{{first}}`, `{{link}}` (personal checkout link), `{{about}}`. Personal, short, plain text first, one button. Sign as the owner.
7. **Tests.** Unit tests for: due dates, min gap, stale skip, switch-on start tomorrow, paid stops, unsubscribe stops, tokens (valid, wrong id, wrong token), no double send, and a Playwright check of the grid with mocked API data at phone width and desktop width, including an opted-out lead and a joined lead.
8. **SMS (only if the inputs say so).** Follow "How it would work for text messages" above exactly. Do not send any text until the owner confirms the provider account, the registered sender number or brand (10DLC), and the consent wording.

### Hard rules

- Off by default. The owner turns it on. Nothing sends in sandbox or preview environments.
- No secrets in code, logs or PRs. Read env var names only.
- Never send to someone who opted out, paid, or was marked not eligible. When unsure, do not send.
- Do not change the live site's email or SMS settings without the owner saying yes.
- Open a PR and wait for the owner to review. Do not merge.

### Done means

The Funnel tab shows seeded test leads in every state (active, next due today, skipped steps, joined, opted out), unit and layout tests pass, one test email goes to the owner with a working unsubscribe that flips the test lead to "Opted out" on the page, and the series is left OFF.
