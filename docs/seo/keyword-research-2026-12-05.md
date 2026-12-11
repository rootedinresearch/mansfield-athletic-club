# Keyword research: Mansfield Athletic Club (pickup sports, Mansfield / Arlington / Grand Prairie, TX)

Collected 2026-12-05 from Google autocomplete (`suggestqueries.google.com`, `hl=en`, `gl=us`) in the owner's Chrome in the DFW area, about 45 seed searches. Method: [../template/SEO-STANDARD.md](../template/SEO-STANDARD.md) section 2. This report shows **what people type, not search volume**. Suggestions follow the searcher's location (for example "adult flag football near me" suggested "adult flag football arlington tx" first). Next data step is Search Console Performance > Queries after the site is indexed, and Keyword Planner for volumes.

Hand this file to the page-building agent with the prompt in [AGENT-PROMPTS.md](AGENT-PROMPTS.md).

## 1. The concept in one minute
- "X near me": local intent. Google picks "near" from the searcher's location, so the page must prove location (city names in copy, `areaServed` schema, later a Google Business Profile).
- "X {city}": same intent, city typed. Easier to win; one page per sport x place with different content.
- Autocomplete = real, frequent searches. No suggestions = tiny demand, skip it.
- Our edge: most results are leagues (sign up, pay, season). We sell drop-in pickup for former athletes 30-49. Pages should capture the "league / near me" searcher and show the no-commitment alternative.

## 2. Findings by sport (exact suggestions seen)

### Pickup basketball (highest-volume family)
- near me: "pickup basketball near me", "...for adults", "...reddit", "pick up basketball near me indoor", "...today", "...open now", "...app", "men's pickup basketball near me", "pick up basketball games near me"
- adult: "adult pickup basketball near me", "adult basketball pickup games", "basketball team for adults near me", "adult pickup basketball ymca"
- men: "mens pickup basketball near me", "men's pickup basketball league", "men's basketball pickup games near me"
- metro: "pickup basketball dfw", "pickup basketball in dallas"
- courts: "outdoor basketball courts near me" (+ "with lights", "free", "open now", "park"), "basketball court mansfield tx", "basketball gym mansfield tx"
- no suggestions: "pickup basketball mansfield"

### Adult flag football
- "adult flag football near me" -> "adult flag football arlington tx" (first), "...2026", "men's flag football near me", "adult flag football leagues near me", "adult coed flag football near me", "...tournaments near me", "...teams near me"
- metro: "adult flag football dfw", "adult flag football dallas tx", "adult flag football league dfw"
- Mansfield: "flag football mansfield tx" is mostly youth/girls ("girls flag football mansfield tx", "i9 flag football mansfield", "gridiron flag football mansfield"). Adult intent exists in Arlington/Dallas, not Mansfield-specific.

### Ultimate frisbee
- "ultimate frisbee near me" -> "ultimate frisbee dallas", "ultimate frisbee fort worth", "...for adults", "ultimate disc near me", "ultimate frisbee league near me", "pickup ultimate frisbee near me", "ultimate frisbee teams near me"
- metro: "ultimate frisbee dfw" -> "...fort worth", "...dallas". "ultimate frisbee arlington" returns Virginia/Massachusetts, so add "TX".
- Brand rule: write "ultimate frisbee" (never just "ultimate"). "ultimate disc" is a real variant; owner decides whether to use it.

### Adult softball (league intent, strong local signals)
- "adult softball league mansfield tx" (only suggestion for "adult sports mansfield tx"), "softball fields mansfield tx", "softball tournament mansfield tx"
- "adult softball leagues arlington tx", "adult softball grand prairie tx", "grand prairie adult sports", "adult softball leagues dfw"
- near me: "adult softball near me", "co ed softball near me", "mens softball near me", "adult softball leagues near me (2026, coed, women)"
- Our angle: softball without a season-long league commitment.

### Sand volleyball
- "sand volleyball near me" -> "...free", "...for adults", "...league", "beach volleyball near me (adult)"
- "sand volleyball arlington tx", "sand volleyball courts arlington". "sand volleyball mansfield" only suggests "scoring" (low local demand).

### Running / trail running / rucking
- "running group near me" -> "...for adults", "running groups near me for beginners", "running clubs near me"
- Mansfield: "run club mansfield tx", "running trails mansfield tx"
- "rucking near me" -> "rucking events near me (2026)", "rucking clubs near me", "rucking groups near me", "rucking vest near me". "rucking group dallas" has no suggestions.

### Generic pickup / adult sports
- "pickup games near me" -> "...soccer", "...basketball", "...football", "volleyball pick up games near me", "pick up baseball games near me", "futsal pickup games near me"
- "adult sports league near me" -> "adult sports leagues near me coed/women/within 5 mi", "adult recreation leagues near me", "adult sports teams near me"
- "adult sports near me" appears under softball queries.
- NOISE: "pickup sports near me" returns pickup trucks, sports cards, store pickup. Usable variants: "adult pick up sports near me", "pick up sports leagues near me".
- no suggestions: "mens sports club near me", "adult rec sports dfw" (only softball), "pickup soccer mansfield".

### Community / lifestyle
- "how to make friends as an adult man" -> "...reddit", "...as an older man", "how to make new friends as an adult man"
- "things to do in mansfield tx" -> "...for adults", "...this weekend", "...this weekend for adults", "...tonight", "...today for adults"

## 3. Recommended page map (build order)

| Priority | URL | Primary keyword | Secondary keywords | Intent | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | `/pickup-games-mansfield-tx` | pickup games Mansfield TX | pickup basketball near me, adult pickup sports near me, men's pickup sports | join/play | **Built 2026-12-05** |
| 2 | `/pickup-basketball-mansfield-tx` | pickup basketball Mansfield TX | adult pickup basketball near me, men's pickup basketball, 3v3 outdoor basketball DFW | join/play | To build |
| 3 | `/adult-flag-football-arlington-tx` | adult flag football Arlington TX | adult flag football DFW, men's flag football near me, pickup flag football | join/play | To build |
| 4 | `/ultimate-frisbee-dfw` | ultimate frisbee DFW | ultimate frisbee Dallas, Fort Worth, Arlington TX, pickup ultimate frisbee near me | join/play | To build |
| 5 | `/adult-softball-mansfield-tx` | adult softball Mansfield TX | adult softball leagues Arlington TX, Grand Prairie, no-league softball | find league (pickup angle) | To build |
| 6 | `/sand-volleyball-arlington-tx` | sand volleyball Arlington TX | sand volleyball near me for adults, beach volleyball adult DFW | join/play | To build |
| 7 | `/running-group-mansfield-tx` | run club Mansfield TX | running group near me for adults, Mansfield running trails, rucking groups near me | join/play | To build |
| 8 | `/things-to-do-in-mansfield-tx-for-adults` | things to do in Mansfield TX for adults | this weekend, tonight, make friends as an adult man | learn/discover | To build (blog style, club as one option) |

Do not build: "pickup basketball mansfield" alone, "mens sports club near me", "rucking group dallas" (no autocomplete demand). Add Grand Prairie and Arlington versions only when each has different, real content (otherwise it is a doorway page and may not index).

## 4. Page rules (summary; full rules in SEO-STANDARD.md)
- URL = primary keyword. H1 contains it. First paragraph is a plain two-sentence answer.
- Unique content per page; 4+ FAQ questions people actually ask; FAQ visible on the page.
- Add to `sitemap.xml` (`lastmod`), `llms.txt`, footer links and `tests/seo.test.mjs`.
- Facts must match the site: men 30-49, former athletes, sub-13:00 mile with proof within 14 days, two workouts a month on average, $7.99/month or $79.99/year, first month free for the first 20 (monthly only). No invented address, phone or reviews. No specific meetup time. Say "ultimate frisbee".

## 5. Open data gaps
1. Search volumes (Keyword Planner CSV).
2. Search Console queries once the site is indexed (check monthly).
3. Competitor check: who ranks for "pickup basketball near me" and "adult flag football arlington tx" (leagues, rec centers, Meetup, Facebook groups) and what their pages contain.
4. Google Business Profile: whether the club qualifies as a service-area business.
