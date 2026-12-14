# Agent prompts: Search Console + keyword research, and page building

Use Prompt A in a browser-capable agent (ChatGPT agent mode, Gemini, Muse/Dot) signed in to the owner's Google account. Use Prompt B in a code agent (Claude Code) on this repo, after Prompt A returns data.

## Prompt A: Search Console setup + keyword data (paste into ChatGPT or Gemini)

```
You are a careful SEO research assistant with a browser. Goal: (1) get my new site indexed by Google and (2) collect real search-term data to guide new landing pages. Do not change anything except where a step says so. Never enter passwords, never accept terms, never submit any form other than the Search Console actions named below.

SITE: https://mansfield-athletic-club.vercel.app/  (men's pickup sports club for former athletes 30-49 in Mansfield, Arlington and Grand Prairie, TX)
Public pages: /, /join, /pickup-games-mansfield-tx, /about, /contact

CONCEPT (so you understand the work):
- Google Search Console shows how Google sees the site: which pages are indexed, and after indexing, which search queries trigger it.
- "near me" searches use the searcher's location; "city" searches name the place. Autocomplete suggestions (the dropdown under the search box) are real frequent searches; no suggestions means almost no demand.

PART 1: Search Console (search.google.com/search-console, property https://mansfield-athletic-club.vercel.app/)
1. Sitemaps: confirm /sitemap.xml shows Success and 5 discovered pages (it was resubmitted with a new page). If it shows fewer, resubmit "sitemap.xml".
2. URL Inspection: for each public page above, paste the full URL in the top search bar. Record: "URL is on Google" or "URL is not on Google", the reason (for example "Discovered - currently not indexed"), last crawl date, and the detected canonical. If not indexed, click "Test live URL", then if the live test passes click "Request indexing". Stop when Google says the daily quota is exceeded and tell me which pages are left. Priority order: /, /join, /pickup-games-mansfield-tx, /about, /contact.
3. Page indexing report (left menu > Pages): record the counts and the reasons listed. If it says "Processing data", say so.
4. Performance report (left menu > Performance > Search results), last 28 days: if there is data, export Queries and Pages as tables (query, clicks, impressions, CTR, position). If empty, say "no data yet".

PART 2: Keyword data (in a normal Google search tab; I am in the Dallas-Fort Worth area, so results are local)
For each seed below, type it in the Google search box slowly, record every autocomplete suggestion shown, then press search and record "People also ask" questions and "Related searches" at the bottom. Do not click ads.
Seeds: pickup basketball near me; adult pickup basketball; mens pickup basketball; adult flag football near me; adult flag football dfw; ultimate frisbee near me; ultimate frisbee dfw; adult softball league mansfield tx; adult softball leagues arlington tx; sand volleyball near me; sand volleyball arlington tx; running group near me; run club mansfield tx; rucking near me; adult pick up sports near me; pickup games near me; adult sports league near me; things to do in mansfield tx for adults; how to make friends as an adult man.
Also, for the first 5 seeds, note the top 5 organic results and the local map pack results: name, type (league, rec center, Meetup, Facebook group, YMCA), and whether the page is local to DFW.

OUTPUT (one message, plain text tables, no commentary):
A. Indexing table: URL | indexed? | reason | last crawled | action taken.
B. Search Console queries table (or "no data yet").
C. Autocomplete table: seed | suggestions (comma separated).
D. People also ask + related searches table: seed | PAA questions | related searches.
E. Competitor table: seed | rank | name | type | local to DFW?
F. 5 bullet observations of anything surprising (for example suggestions that name a different city).
```

## Prompt B: Build the pages from the data (paste into Claude Code on the repo)

```
Read docs/template/SEO-STANDARD.md, docs/seo/keyword-research-2026-12-05.md and the new data below (Search Console queries, autocomplete, People Also Ask, competitor table).
Build the next landing pages from the page map, highest priority first (start with /pickup-basketball-mansfield-tx, /adult-flag-football-arlington-tx, /ultimate-frisbee-dfw). For each page: unique content (not a city-swapped copy), H1 with the primary keyword, a plain two-sentence answer paragraph, 4+ FAQ questions taken from People Also Ask where they apply to us, visible FAQ plus FAQPage JSON-LD, unique title (40-60 chars) and description (145-160), canonical, Open Graph, footer link from every public page, sitemap entry with lastmod, llms.txt entry, and tests in tests/seo.test.mjs.
Facts must match the site: men 30-49, former athletes, sub-13:00 mile with proof within 14 days, two workouts a month on average, $7.99/month or $79.99/year, first month free for the first 20 (monthly only). No invented address, phone, rating or meetup time. Say "ultimate frisbee". Do not change prices, checkout or tracking.
Run npm test (the 9 DB-dependent failures on main are known), check pages at phone width, open one PR, then update the "Status" column of the page map in the keyword report. After merge, tell me which URLs to Request indexing for in Search Console.

DATA:
<paste Prompt A output here>
```
