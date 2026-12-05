# Go-live playbook (empty repo to first ad)

Do the phases in order. **[OWNER]** = only the owner can do it (accounts, dashboards, keys, decisions). **[AGENT]** = the build agent. Update `docs/LAUNCH-STATUS.md` as you go.

## Phase 0: Setup
- [ ] **[OWNER]** Fill in `docs/SITE-BRIEF.md`.
- [ ] **[OWNER]** Create the new GitHub repo from this template; create the Vercel project from it (Framework: Other). Connect Neon and AgentMail integrations so `DATABASE_URL` and `AGENTMAIL_API_KEY_MAC` are injected.
- [ ] **[OWNER]** Create a Stripe account for the new business and one sandbox. Paste the sandbox key into Vercel as `STRIPE_SECRET_KEY` (all environments).
- [ ] **[OWNER]** Vercel Settings > Git > Ignored Build Step: `git diff --quiet HEAD^ HEAD -- . ':(exclude)docs' ':(exclude)README.md'` so docs-only commits do not build.
- [ ] **[AGENT]** Create `docs/LAUNCH-STATUS.md` with the task list below and the where-things-live table.

## Phase 1: Rebrand (one PR, or a few batched)
- [ ] **[AGENT]** Apply the REBRAND-MAP: copy, brand variables, images, quiz, plans, emails. Remove dropped modules with their tests, tables and routes.
- [ ] **[AGENT]** Create the sandbox catalog with `scripts/setup-stripe-sandbox.mjs`. Record IDs in `docs/payments-handoff.md`.
- [ ] **[AGENT]** `npm test` passes; every `api/` and `lib/` file passes `node --check`; pages checked at 430px width.

## Phase 2: Sandbox verification
- [ ] **[OWNER]** Add the sandbox webhook endpoint (4 events) pointing at one Preview deployment; paste its signing secret into the Preview environment as `STRIPE_WEBHOOK_SECRET`.
- [ ] **[OWNER]** Run a sandbox signup with Stripe test card `4242 4242 4242 4242`, and again with the declined card `4000 0000 0000 0002`. Confirm the welcome email, owner alert (tagged `[TEST]`), roster row, portal login, billing card, cancel and undo cancel.
- [ ] **[OWNER]** Check the Stripe-return behavior: tap Back from Stripe and confirm the form keeps the quiz pass and details.
- [ ] **[AGENT]** Fix what fails. Re-run tests. Mark items done only after the owner confirms.

## Phase 3: Hardening
- [ ] **[AGENT]** Terms and Privacy final text; counsel review by the owner.
- [ ] **[AGENT]** Accessibility pass (keyboard, labels, contrast); owner does a screen-reader spot check.
- [ ] **[OWNER]** Decide open items such as the SMS wording question for counsel. Leave non-blocking ones for after launch.

## Phase 4: Go live
- [ ] **[OWNER]** Create the live catalog (agent can do it on the owner's explicit approval): same product, prices, coupon and add-on as sandbox. Put the live IDs in `lib/membership-plans.mjs`.
- [ ] **[OWNER]** Create the live webhook (4 events). Reveal its signing secret (Developers > Webhooks > the endpoint > Signing secret; on a phone use dashboard.stripe.com in a browser) and set `STRIPE_WEBHOOK_SECRET` for **Production only**. Set `LIVE_STRIPE_SECRET_KEY` for Production only.
- [ ] **[OWNER]** Say "go live". Then **[AGENT]** re-reads the live prices, coupon and webhook (read-only) and reports.
- [ ] **[OWNER]** Set `LIVE_PAYMENTS_ENABLED=1` for **Production only**, then redeploy Production once (env changes do not apply until a redeploy).
- [ ] **[OWNER]** Make one real signup (use the founding coupon for $0, or a real card). **[AGENT]** confirms in live Stripe: checkout complete, subscription active, webhooks delivered.
- [ ] **[OWNER]** Run Clear test members in `/admin` keeping only the real signup; remove demo data.

## Phase 5: Analytics and first ads
- [ ] **[OWNER]** GA4: confirm `sign_up` and `begin_checkout` events and mark them as key events. `purchase` may need a day after the first live purchase before it can be marked.
- [ ] **[OWNER]** Meta: create the Pixel (use the Chrome prompt in the template docs), verify the domain, create the Facebook Page. **[AGENT]** adds the Pixel base code to the home and join pages; Purchase and Lead events fire from the existing hooks. **[OWNER]** then checks Test Events after one real signup: the Purchase row must show `value`, `currency` USD and the Stripe session id as event id (see LESSONS-LEARNED, Meta Pixel and ads).
- [ ] **[AGENT]** SEO baseline per [SEO-STANDARD.md](SEO-STANDARD.md): unique titles and descriptions, canonicals, Open Graph, JSON-LD, visible FAQ, `llms.txt`, bot allow-list in `robots.txt`, sitemap `lastmod`, footer links; `tests/seo.test.mjs` must pass. Run the keyword research protocol (autocomplete) and build the landing pages from the report. Do this before the first ad.
- [ ] **[AGENT]** Search Console: `robots.txt` and `sitemap.xml` ship in the template; replace the domain in both (sitemap lists `/`, `/join`, `/about`, `/contact`). **[OWNER]** at search.google.com/search-console adds a URL-prefix property for the live URL, picks the HTML tag method and pastes the `<meta name="google-site-verification" ...>` line to the agent. **[AGENT]** puts it in `index.html` just before `</head>` (one PR, batched). **[OWNER]** after the deploy: Verify, submit `sitemap.xml`, Request indexing for `/` and `/join`. SEO is a free background effort; ads drive growth.
- [ ] **[AGENT]** Ads are built and run in **Muse** (the owner's ad tool), not by the agent. The agent writes the ad copy, renders the images, and hands the owner a ready Muse prompt (start from [MUSE-PROMPT.md](MUSE-PROMPT.md)). The owner presses Publish in Muse; the agent never publishes ads.
- [ ] **[AGENT]** Write three ads (one idea each) in the brief's tone. Every link ends with `?utm_source=facebook&utm_medium=paid&utm_campaign=<slug>&utm_content=<ad>`.
- [ ] **[OWNER]** Launch: Leads objective, local audience, $10 to $15 a day for 7 days. Check daily for 3 days. After 7 days pause the weakest ad.

## After launch (owner's call)
Customer portal button for Stripe, proof upload and review queue, game-day notifications, member chat, owner dashboard, revoking any temporary bypass keys, cleaning up unused Stripe sandboxes.
