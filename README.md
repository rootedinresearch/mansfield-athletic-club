# Mansfield Athletic Club (76063) — Vercel + GitHub Deployment Package

## Included Files
- `index.html`: Production-ready landing page with sandbox preview scripts stripped out and a `GOOGLE_SHEET_WEBHOOK_URL` hook built into the Founding Roster form.
- `google-apps-script.gs`: Ready-to-deploy Google Apps Script webhook that logs every Facebook ad signup (`?utm_source=facebook`) directly into a Google Sheet tab named `Founding Roster`.
- `vercel.json`: Static hosting configuration for Vercel.

## 1. Connect the Google Sheet Lead Webhook (2 Minutes)
1. Create a new Google Sheet (e.g., **Mansfield Athletic Club — Founding Roster**). Keep the sheet private.
2. Open **Extensions -> Apps Script**, replace the default code with the contents of `google-apps-script.gs`, and save.
3. Select `setup` in the function selector and click **Run**. Review and approve the Google authorization request. This stores the spreadsheet ID for web-app requests and creates the **Founding Roster** tab. Do not run `doPost` manually.
4. Click **Deploy -> New deployment**, choose **Web app**, set **Execute as** to `Me` and **Who has access** to `Anyone`, and click **Deploy**. This makes the signup receiver public, not the spreadsheet contents; anonymous callers can submit rows.
5. The supplied public Web App URL is configured in `index.html` as `GOOGLE_SHEET_WEBHOOK_URL`. If you replace the Apps Script deployment, update that constant with its public `/exec` URL (not the editor's `/dev` test URL). Never put Google credentials or tokens in the HTML.
6. Merge the site change to `main` to deploy it. Submit one clearly labeled test signup from the website and confirm that the row appears in **Founding Roster** before sending real traffic.

The frontend currently uses a `no-cors` request and cannot read the receiver's response. Its confirmation screen alone is not proof of Google Sheets delivery; verify the test row in the sheet. The on-page ad stats are browser-local, not shared analytics. The public receiver has basic input checks, formula escaping, and a write lock but no spam prevention; Apps Script quotas still apply.

## 2. Activity carousel and stock-photo preview

The hero has five slides with previous/next, direct slide selection, and play/pause controls. It advances every six seconds, pauses on hover/focus or a hidden tab, and starts paused for reduced-motion preferences. Manual slide selection pauses playback. `assets/carousel.js` and `assets/carousel.css` require no build step.

These are **illustrative stock photos**, not club members or photos of Mansfield events. The preview approximates the requested activities; ages 35–45, exact team sizes, cedar species, and weighted vests are not verified. The wooded-trail image replaces the mountain scene but does not depict a verified Cedar Hill weighted-vest session. Replace these with approved custom photos for the precise brief.

Photo sources ([Pexels license](https://www.pexels.com/license/)):
- Trail running: [RUN 4 FFWPU](https://www.pexels.com/photo/men-running-on-a-trail-at-a-marathon-race-18408908/).
- Outdoor basketball: [PNW Production](https://www.pexels.com/photo/four-men-playing-basketball-on-playground-beside-bridge-8980684/).
- Sand volleyball: [Efrem Efre](https://www.pexels.com/photo/men-playing-beach-volleyball-17969765/).
- Ultimate frisbee: [Jean-Daniel Francoeur](https://www.pexels.com/photo/men-playing-football-on-stadium-17119330/).
- Wooded-trail / ruck illustration: [CRISTIAN CAMILO ESTRADA](https://www.pexels.com/photo/trail-runners-enjoying-a-forest-race-32132278/).

Photos are loaded from Pexels' image CDN; blocked image requests show a fallback in the carousel. Update the corresponding image URLs and accurate alt text in `index.html` to replace them. The old hero and ruck images are excluded from `DEFAULT_IMAGES` so browser-local edits cannot restore the original barbell or mountain photos over these replacements.

## 3. Push to GitHub & Deploy on Vercel
1. Create a new GitHub repository (e.g., `mansfield-athletic-club`) and upload `index.html`, `vercel.json`, and `images/` (if used).
2. In your Vercel dashboard, click **Add New -> Project** and import your `mansfield-athletic-club` GitHub repository.
3. Keep **Framework Preset** set to **Other** (leave Build Command and Output Directory blank) and click **Deploy**.
4. Point your Facebook ads to `https://<your-vercel-domain>/?utm_source=facebook&utm_campaign=launch_76063`.
