# SEO standard (every site built from this template ships with this)

Ads drive launch; this is the free, compounding channel. A new site on a `*.vercel.app` address starts with zero trust and shows "Discovered - currently not indexed" in Search Console for days to weeks. Do all of the below **before the first ad runs**, so indexing starts early.

## 1. What ships in the template (the "SEO baseline")

| Item | Rule | Where |
| --- | --- | --- |
| Title | Unique per page, 40 to 60 characters, primary keyword plus brand | `<title>` |
| Meta description | Unique per page, 145 to 160 characters, says who it is for, where, and the offer | `<meta name="description">` |
| Canonical | Absolute URL, clean path (`/join`, never `/join.html`; `cleanUrls` is on) | `<link rel="canonical">` |
| Open Graph + Twitter | `og:title/description/url/image`, `twitter:card` | `<head>` |
| JSON-LD | Home: `SportsOrganization` (or `LocalBusiness`) with `areaServed`, `makesOffer` prices that match the site, `WebSite`, `FAQPage`. Each landing page: `WebPage` + its own `FAQPage` | `<script type="application/ld+json">` |
| Visible FAQ | Every `FAQPage` question must also be visible on the page (details/summary is fine) | page body |
| `robots.txt` | Allow `Googlebot`, `Bingbot`, `OAI-SearchBot`, `GPTBot`, `ClaudeBot`, `PerplexityBot`, `Google-Extended`; repeat the `Disallow` lines (`/admin`, `/portal`, `/api/`) in every group (a named group replaces the `*` group); `Sitemap:` line | repo root |
| `sitemap.xml` | Every public page, each with `<lastmod>`; update the date when a page changes | repo root |
| `llms.txt` | Two-sentence definition, key facts (who, where, sports/products, rules, pricing, contact), links to every public page | repo root |
| Internal links | Every public page links to every landing page in its footer with descriptive anchor text | footer |
| Search Console | Property verified with the HTML tag (not the file method), sitemap submitted, "Request indexing" on `/` and `/join` and each new landing page | owner step |
| Test | `tests/seo.test.mjs` fails the build if any rule above is broken | `npm test` |

Facts in titles, schema, FAQ, `llms.txt` and the page copy must match the site exactly (prices, rules, offer limits). Never invent an address, phone number, rating or review. Use the service area instead.

## 2. Keyword research protocol (do this at brief time, before writing landing pages)

Goal: find what real people type, in what words, for the product and the cities in the brief. Output is a report an agent can build pages from. Example: `docs/seo/keyword-research-2026-12-05.md`.

### The concept
- **"{activity} near me"** is a search with local intent. Google decides "near" from the searcher's location, so no city has to be typed. To appear, the page must prove location: city names in the copy, `areaServed` in the schema, and (later) a Google Business Profile with a service area.
- **"{activity} {city}"** is the same intent with the city typed. It is easier to win because the page can name the city.
- **Autocomplete (the suggestions under the search box)** are real, frequent searches. If Google suggests a phrase, people type it. If it suggests nothing for a phrase, demand is tiny; do not build a page for it.
- **Pages beat keywords.** One page per clear intent (sport x place), each with different content. Do not clone a page with only the city swapped; Google treats that as thin and may not index it.
- Autocomplete shows demand, not volume. Add real volumes from Google Keyword Planner or, after indexing, from Search Console (Performance > Queries).

### Method
1. **Seeds.** Build a matrix: each product/sport x each modifier. Modifiers: `near me`, each city and state code, the metro (DFW), audience words (`for men`, `for adults`, `over 30`), format words (`league`, `pickup`, `club`, `group`, `drop in`).
2. **Pull suggestions.** In a browser, open `https://suggestqueries.google.com/complete/search?client=firefox&hl=en&gl=us&q=<seed>` (URL-encoded) and read the list, or type the seed in the Google search box and note the dropdown. Suggestions adapt to the searcher's location, so run it from a browser in the target area. Also record "People also ask" and "Related searches" at the bottom of the results page.
3. **Classify each phrase.** Intent: join/play, find a league, find a court/field, learn (how to), shop (noise). Location: near me, city, metro, none. Mark noise (for example "pickup" also means pickup trucks).
4. **Gap check.** Phrases with no suggestions are low demand. Phrases whose suggestions point at another city mean the searcher's location decides the result; you need the location signals in section 1.
5. **Page map.** Tier 1 = phrases with clear intent and several suggestions. Write one row per page: URL, primary keyword, secondary keywords, intent, notes.
6. **After indexing.** Replace guesses with Search Console queries and impressions every month; update the report and the page map.

## 3. Page rules for landing pages built from the report
- URL is the primary keyword in kebab case (`/pickup-games-mansfield-tx`).
- H1 contains the primary keyword; the first paragraph is a plain two-sentence answer an AI assistant can quote.
- Unique content: local detail the brief supports, the sports/products that apply, who it is for, how it works, price, FAQ (4 or more questions people actually ask).
- Add the page to `sitemap.xml` (with `lastmod`), `llms.txt`, the footer links and `tests/seo.test.mjs`.
- Run `npm test`, then request indexing in Search Console.

## 4. Owner steps (cannot be automated from the repo)
1. Search Console: add a URL-prefix property, verify with the HTML tag, submit `sitemap.xml`, Request indexing for each public page (there is a daily quota; do the most important first).
2. Get real links to the site: Google Business Profile (service-area business), the Facebook Page, Nextdoor, local groups, the local chamber of commerce.
3. Move to a custom domain when the brand is proven; keep the old address as a permanent redirect.

## 5. Brief additions
Add to `SITE-BRIEF.md`: primary city and neighboring cities, the 5 to 10 products or sports to rank for, audience words people use, and any words the brand must never use.
