# Mansfield Athletic Club (76063) — Vercel + GitHub Deployment Package

## Included Files
- `index.html`: Production-ready landing page with sandbox preview scripts stripped out and a database-backed `/api/signup` endpoint for the Founding Roster form.
- `google-apps-script.gs`: Legacy Google receiver, no longer used.
- `vercel.json`: Static hosting configuration for Vercel.

## 1. Signup database and project inbox

Neon Free stores roster entries. AgentMail Free provides a project inbox; sending, notifications, and automatic replies are intentionally disabled. Integrations inject `DATABASE_URL` and `AGENTMAIL_API_KEY` on Vercel. Never place these in browser code or Git.

`npm run vercel-build` creates the `roster_signups` table if absent, finds or creates the named AgentMail inbox using a stable client ID, and writes only its public email address to generated `assets/contact.json`. It fails rather than publishing a deployment without a working schema/inbox. Preview and production database connections are provided by Neon; rows include an environment marker. Preview verification writes sample rows only.

The same-origin `/api/signup` validates required fields, email format, membership-rule confirmation, and a UUID submission ID. Parameterized inserts return a receipt only after Neon acknowledges the write. Repeated requests with the same ID return the existing receipt without duplicating the signup. Query parameters are stripped from page URLs. No public roster-read endpoint is exposed; browse the table through your authenticated Neon/Vercel database console. Database credentials stay server-only. This endpoint has basic validation, not full bot protection; add rate limiting/CAPTCHA before large ad campaigns.

Google Sheets is no longer called. `google-apps-script.gs` remains only as a legacy file; no existing Google data is migrated or deleted. The existing form's device-local stats are not a shared roster.

## 2. Activity images

The six-slide hero carousel uses the supplied images in `assets/`, in order:
1. `park running.jpg` — trail running; also used on the running membership/meetup cards.
2. `3v3 basketball.jpg` — outdoor basketball; also used on the brotherhood and basketball meetup cards.
3. `sand volleyball.jpg` — sand volleyball.
4. `ultimate frisbee.jpg` — ultimate frisbee.
5. `cedar hill 3.jpg` — weighted-vest rucking; also used on the Cedar Hill Ridge Ruck card.
6. `baseball.jpg` — softball; removed from the lineup card.

All six images are served from this repository; spaces in URLs are percent-encoded. Replaced image slots do not hydrate old saved image overrides, so returning browsers see the supplied images. These images are user-provided illustrations; no claim is made that they depict actual club members or a verified location.

The carousel keeps previous/next controls, without numbered selectors or a visible pause/play button. It advances every six seconds, pauses on hover/focus or a hidden tab, and starts paused for reduced-motion preferences. Keyboard focus or hover pauses playback; Space on the focused carousel toggles cycling. The remaining gym photos are unchanged.

## 3. Push to GitHub & Deploy on Vercel
1. Create a new GitHub repository (e.g., `mansfield-athletic-club`) and upload `index.html`, `vercel.json`, and `images/` (if used).
2. In your Vercel dashboard, click **Add New -> Project** and import your `mansfield-athletic-club` GitHub repository.
3. Keep **Framework Preset** set to **Other** (leave Build Command and Output Directory blank) and click **Deploy**.
4. Point your Facebook ads to `https://<your-vercel-domain>/?utm_source=facebook&utm_campaign=launch_76063`.

## Checks
Run `node --test tests/signup.test.mjs`. Unit tests mock database writes; a deployed preview submission verifies the real database.
