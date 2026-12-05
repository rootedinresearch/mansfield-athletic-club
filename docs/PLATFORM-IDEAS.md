# Post-launch ideas (parked, owner 2026-12-05)

Nothing here is started. Revisit once Mansfield Athletic Club has paying members and the ads have settled.

## 1. Pickup Games Near Me: many city clubs, one app
**Idea.** Each city has its own club ("Mansfield Athletic Club", "Aledo Athletic Club", and so on). The umbrella brand is "Pickup Games Near Me". A member enters a zip code, sees clubs within about 15 miles on a map, and picks the ones to be notified about. New cities are announced as "coming to Aledo, Fort Worth, Grand Prairie".

**Shape.**
- One codebase and one database, not a copy of the site per city. A club is a row: slug, city, name, map point, radius, sports, mile standard, price, status (live or coming soon), Captains. What is hardcoded for Mansfield today (76063, the 13:00 mile, copy) moves into that row.
- Hub at one domain with a folder per club (for example /mansfield-tx), so search strength builds on one site. Domain not chosen or checked yet.
- Zip search: zip to map point using the free Census zip-code dataset (no paid geocoding). Map: Leaflet with OpenStreetMap. Pins for clubs within about 15 miles; the member ticks the clubs they want.
- Coming-soon clubs collect a waitlist. Launch a city when about 20 people have signed up (same founding-roster idea). The waitlists show which city to open next.
- Same checkout for every club.

**Pricing idea.** One subscription for the home club ($7.99 now). Extra clubs as add-ons at roughly $5 to $6 each: a second Stripe item with a quantity, added in one tap from the account page (same pattern as the Captain upgrade). Test $5 first. Possible later cap or all-clubs price. Risk: members join many clubs and never attend, so track attendance per club.

**Data changes.** Member-to-club link table (with notify preference), events belong to a club, Captain becomes per club (today it is one global flag on roster_signups). Admin gets a club filter.

**SEO reality.** "Pickup basketball near me" is dominated by Google Maps, Meetup and Facebook, so number one for it is unlikely soon. The realistic win is long-tail pages (pickup volleyball Mansfield TX) built from real data: upcoming games, headcount, photos. Publish a sport-by-city page only when that club has real games; empty mass-generated pages tend to be ignored. Sitemap, JSON-LD and llms.txt generated per club. Paid ads drive the early growth; SEO compounds later.

**Build order.** 1) Prove Mansfield with the ads. 2) Move to a club-config model with no visible change. 3) Hub, zip search, map, coming-soon waitlists. 4) Paid extra clubs. 5) SEO page generator with a rule for when a page goes live. 6) New-city launch kit: add a row, generate the page, create the city ad set in Muse, submit the sitemap.

**Costs.** Stay on the free tiers already in use (Vercel, Neon, OpenStreetMap, Census data).

**Open decisions.**
- Is the hub open to everyone while individual clubs can be men 30 to 49 only? The name suggests it is broad.
- Domain: does the owner have it, or check availability.
- First cities after Mansfield (Aledo, Fort Worth, Grand Prairie, Arlington).
- More cities means more injury-liability exposure: attorney to review the waiver and the business structure before club number two.

## 2. Couples dinner club (same model, new audience)
**Idea.** A social dinner club for couples on a monthly subscription. The club matches couples with other couples for a dinner. Afterwards each couple rates the dinner and the other couple, so matches improve over time.

**Notes so far (not decided).**
- Same pieces as the pickup club: membership checkout, member accounts, events with RSVP and waitlist, notifications, admin. New pieces: matching, ratings, and a safety layer.
- Matching: pair couples by area, availability, and the ratings and preferences from past dinners. Ratings stay private to the club; show only an aggregate or a "good guest" flag, never a raw score to the other couple.
- Venue: who books the restaurant, who pays, and whether the club takes a cut or just charges the subscription. Undecided.
- Safety and trust: meeting strangers at a dinner needs verification, a way to report a bad experience, and the ability to remove a member. Attorney to review terms and liability.
- Test cheaply first: one city, a handful of couples, matched by hand with a form and the existing admin, before building any matching code.
- Rules that carry over from this project: free tiers only, no new subscriptions without the owner saying yes.
