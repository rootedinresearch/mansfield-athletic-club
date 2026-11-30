# Mansfield Athletic Club (76063) — Vercel + GitHub Deployment Package

## Included Files
- `index.html`: Production-ready landing page with sandbox preview scripts stripped out and a `GOOGLE_SHEET_WEBHOOK_URL` hook built into the Founding Roster form.
- `google-apps-script.gs`: Ready-to-deploy Google Apps Script webhook that logs every Facebook ad signup (`?utm_source=facebook`) directly into a Google Sheet tab named `Founding Roster`.
- `vercel.json`: Static hosting configuration for Vercel.

## 1. Connect the Google Sheet Lead Webhook (2 Minutes)
1. Create a new Google Sheet (e.g., **Mansfield Athletic Club — Founding Roster**).
2. Open **Extensions -> Apps Script**, replace the default code with the contents of `google-apps-script.gs`, and click **Save**.
3. Click **Deploy -> New deployment**, choose **Web app**, set **Execute as** to `Me` and **Who has access** to `Anyone`, and click **Deploy**.
4. Copy the generated Web App URL (`https://script.google.com/macros/s/.../exec`).
5. Open `index.html`, find `const GOOGLE_SHEET_WEBHOOK_URL = '';`, and paste your URL inside the quotes.

## 2. Optional: Swap in Your 5 Custom Images
Create an `images/` folder in this repo, place your saved images (`c5209249.jpeg`, `e876d11e.jpeg`, `e82383f9.jpeg`, `760380be.jpeg`, `b4224626.jpeg`) inside it, and update the `DEFAULT_IMAGES` URLs near the bottom of `index.html` to `./images/<filename>`.

## 3. Push to GitHub & Deploy on Vercel
1. Create a new GitHub repository (e.g., `mansfield-athletic-club`) and upload `index.html`, `vercel.json`, and `images/` (if used).
2. In your Vercel dashboard, click **Add New -> Project** and import your `mansfield-athletic-club` GitHub repository.
3. Keep **Framework Preset** set to **Other** (leave Build Command and Output Directory blank) and click **Deploy**.
4. Point your Facebook ads to `https://<your-vercel-domain>/?utm_source=facebook&utm_campaign=launch_76063`.
