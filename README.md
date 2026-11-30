# Mansfield Athletic Club (76063) — Vercel + GitHub Deployment Package

## Included Files
- `index.html`: Production-ready landing page with sandbox preview scripts stripped out and a response-checked `/api/signup` endpoint for the Founding Roster form.
- `google-apps-script.gs`: Ready-to-deploy Google Apps Script webhook that logs every Facebook ad signup (`?utm_source=facebook`) directly into a Google Sheet tab named `Founding Roster`.
- `vercel.json`: Static hosting configuration for Vercel.

## 1. Connect the Google Sheet Lead Webhook (2 Minutes)
1. Create a new Google Sheet (e.g., **Mansfield Athletic Club — Founding Roster**). Keep the sheet private.
2. Open **Extensions -> Apps Script**, replace the default code with the contents of `google-apps-script.gs`, and save.
3. Select `setup` in the function selector and click **Run**. Review and approve the Google authorization request. This stores the spreadsheet ID for web-app requests and creates the **Founding Roster** tab. Do not run `doPost` manually.
4. Click **Deploy -> New deployment**, choose **Web app**, set **Execute as** to `Me` and **Who has access** to `Anyone`, and click **Deploy**. This makes the signup receiver public, not the spreadsheet contents; anonymous callers can submit rows.
5. The supplied public Web App URL is configured in `api/signup.mjs`. If you replace the Apps Script deployment, update the receiver constant with its public `/exec` URL (not the editor's `/dev` test URL). Never put Google credentials or tokens in the HTML.
6. Merge the site change to `main` to deploy it. Submit one clearly labeled test signup from the website and confirm that the row appears in **Founding Roster** before sending real traffic.

The frontend posts to the same-origin Vercel Function `/api/signup`, which forwards to Apps Script and reads its JSON response after redirects. Success is shown only for `{status:"ok"}`. Google access, deployment, write, and network failures return a visible error and preserve the form instead of silently confirming a local-only signup. Do not log submitted contact data. The handler strips query parameters from the recorded page URL and never returns Google's HTML/error details. A timeout is ambiguous: check the sheet before resubmitting. Google authorization, `setup()`, and web-app deployment still require the sheet owner's account. The first successful test row must be confirmed in the private sheet. The footer Ad Test Stats link is removed; the remaining local stats code is not shared analytics. The public receiver has basic input checks, formula escaping, and a write lock but no spam prevention; Apps Script quotas still apply.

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
Run `node --test tests/signup.test.mjs`. Receiver tests mock Google responses; they do not replace a live signup test.
