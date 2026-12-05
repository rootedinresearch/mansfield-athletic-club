# Post-launch: local SEO and AI-search (GEO) audit

Parked by the owner on 2026-12-04. Do not start until the ads have run and settled (see "Parked" in LAUNCH-STATUS.md). The owner's prompt is below, unchanged. The notes right after it say how it applies to this repo.

## Notes for the agent (how this repo differs from the prompt)
- The site is static HTML on Vercel (`index.html`, `join.html`, `about.html`, `contact.html`), not a framework app. There is no `sitemap.ts`, no SSR and no `npm run build` page output. The pages are already plain HTML, so the "SSR" check is mostly confirming nothing important is injected by JavaScript. Put `llms.txt` in the repo root (served at `/llms.txt`).
- Keep `Disallow` for `/admin`, `/portal` and `/api/` for every bot. Only add explicit `Allow: /` blocks for the search and AI crawlers named in the prompt.
- Add `<lastmod>` to `sitemap.xml` and resubmit it in Search Console afterwards. Remember `cleanUrls` is on (canonicals use `/join`, not `/join.html`).
- No JSON-LD exists yet on any page. Offer prices in JSON-LD must match the site: $7.99 per month, $79.99 per year, Captain add-on $7 per month or $84 per year, first month free for the first 20 members.
- Copy rules still apply: say "ultimate frisbee" (never just "ultimate"), do not name a specific meetup time (the 2:30 PM removal is its own parked item), and do not word anything like a secretive meetup. The mile standard is 13:00.
- Do not invent a street address or phone number for the LocalBusiness schema. Use the service area (Mansfield, Arlington, Grand Prairie) and the Agent Mail contact address already on the site.
- Do not change prices, checkout or tracking. Run `npm test` and check every page in a browser before opening the PR.
- Deliver a PR with the summary table the prompt asks for. The owner merges.

## Owner's prompt

Audit and optimize the **Mansfield Athletic Club** web application (`mansfield-athletic-club.vercel.app`) for both traditional local search (Google) and AI answer engines / LLM retrieval (ChatGPT Search, Perplexity, Claude, Google AI Overviews) across **Mansfield, Arlington, and Grand Prairie, Texas (DFW)**.

### Business & Positioning Context
- **Brand:** Mansfield Athletic Club — a membership-based competitive pickup-sports and fitness club for former male athletes ages 30–49 in Mansfield, Arlington, and Grand Prairie, TX.
- **Core Value Prop:** Spontaneous, drop-in pickup games and competitive runs (basketball, ultimate frisbee, sand volleyball, softball, flag football, trail running, Strava segment challenges, weighted-vest rucks, etc.) at local parks and courts without rigid multi-week league schedules—backed by clear fitness/community standards (sub-13:00 mile benchmark, two weekly solo workouts, no fragile egos).
- **Pricing & Offer:** $7.99/month or $79.99/year (Club Captain add-on $7/month or $84/year; first month free for the first 20 members).
- **Current Indexing State:** `sitemap.xml` is verified in Google Search Console with 4 discovered URLs, currently in `Discovered - currently not indexed` status.

### Step 1: Audit All 4 Sitemap Pages & Technical Crawlability
Inspect the repository to locate `sitemap.xml` / `sitemap.ts`, `robots.txt`, and all 4 routes included in the sitemap:
1. **Search & AI Crawler Access (`robots.txt`):** Ensure `robots.txt` explicitly allows `Googlebot`, `Bingbot`, `OAI-SearchBot`, `GPTBot`, `ClaudeBot`, `PerplexityBot`, and `Google-Extended`, and points cleanly to `sitemap.xml`.
2. **SSR & Semantic HTML:** Confirm all 4 routes render full text, headings (`<h1>`–`<h3>`), and links in initial server/static HTML (not empty client-side JS shells, since many AI crawlers do not execute heavy client-side JavaScript).
3. **Canonical & Sitemap Hygiene:** Check for accidental `noindex` tags, mismatched canonical URLs, or missing `<lastmod>` dates in `sitemap.xml`.

### Step 2: Add LLM-Specific Discovery & Entity Structure (GEO)
1. **Create `/public/llms.txt` (or dynamic `/llms.txt` route):** Write a clean, structured Markdown summary designed specifically for AI agents and LLMs containing:
   - Concise 2-sentence definition of Mansfield Athletic Club and the problem it solves (spontaneous adult pickup sports in Mansfield/Arlington/Grand Prairie without league commitments).
   - Bullet list of all sports offered, geographic coverage (Mansfield, Arlington, Grand Prairie, DFW), membership rules (men 30–49, sub-13:00 mile benchmark, two weekly workouts), pricing tiers, and direct URLs to each of the 4 pages.
2. **Rich JSON-LD Schema:** Add valid structured data (`SportsOrganization` / `LocalBusiness`, `Offer` pricing schema, and `FAQPage` schema) in `<script type="application/ld+json">` so both Google and AI parsers extract exact facts without guessing.
3. **Citable "Answer Blocks":** Include crisp, factual, declarative paragraphs and an FAQ section answering high-intent questions (e.g., *"Where can men play competitive pickup basketball and rec sports in Mansfield, TX?"*, *"How does Mansfield Athletic Club work without leagues?"*, *"What are the fitness requirements and membership cost?"*) so AI models can quote your exact facts cleanly.

### Step 3: Optimize Local DFW Metadata & Internal Links
1. **Unique Title Tags & Meta Descriptions:** Write distinct `<title>` tags (50–60 chars) and `<meta name="description">` tags (145–160 chars) for each of the 4 pages anchored to Mansfield, Arlington, Grand Prairie, and DFW pickup sports.
2. **Open Graph & Twitter Cards:** Configure `og:title`, `og:description`, `og:url`, and `og:image` across all routes.
3. **Internal Linking:** Ensure all 4 pages link cleanly to one another via descriptive anchor text in navigation and footer links so crawlers reach every page in 1 click.

### Step 4: Build & Summarize
1. Implement the changes across the route files, metadata configs, `robots.txt`, `sitemap`, and `llms.txt`.
2. Run the production build (`npm run build` or equivalent) to verify zero errors.
3. Output a summary table of all changes made across the 4 pages plus `/llms.txt` and `robots.txt` so I can review before deploying to Vercel.
