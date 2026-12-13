# Pickup events, RSVPs and member portal (phase 2)

Every paid member (including the first-20 Starting Lineup, who pay $0 on the first invoice) gets a personal login at **/portal** (`/captain` redirects there). Captains also get scheduling tools.

## What members and Captains can do
- **Portal:** profile and plan, upcoming pickups with I'm in / I'm out, notification setting, and (Captains) a form to schedule a game: sport, date/time, location name, map pin (Leaflet + OpenStreetMap, no API key), notes. Captains can cancel their games; members who RSVP'd are emailed.
- **Approval:** new Captain games are `pending`. The owner gets an email (to `OWNER_ALERT_EMAIL`) with a review link (`/review?token=...`) showing the game and Approve / Reject buttons. Set `AUTO_APPROVE_EVENTS=1` to turn approval off (games post and notify immediately).
- **Notifications (email only):** each member chooses real time, daily digest, or weekly digest (Mondays). Real time = emailed when a game is approved. Daily/weekly = a digest of approved games (next 14 days) they haven't been emailed yet. A daily Vercel cron (13:00 UTC) sends digests and retries any failed real-time sends. Each email has a per-member **I'm in** link.
- **RSVP links:** signed (HMAC over event + member). The link opens a page; the click is a POST, so mail scanners can't RSVP for someone.
- **Public:** `/events` (linked in the site footer) shows only sport and a headcount. Day, time, location and notes are never sent to non-members; the server only returns them to a logged-in paid member or a valid signed link.

## Access rules
Portal access requires `payment_status = 'paid'`. Billing webhooks set past_due/canceled, which ends access and deletes sessions. Scheduling also requires `captain_active`.

## Environment variables (Vercel)
| Name | Required | Purpose |
| --- | --- | --- |
| `OWNER_ALERT_EMAIL` | yes | Your inbox: new-member alerts and event review emails |
| `CRON_SECRET` | yes | Any long random string; Vercel sends it to the cron route. Without it the digest cron refuses to run |
| `AUTO_APPROVE_EVENTS` | no | `1` skips owner approval |
| `EVENT_LINK_SECRET` | no | Signing secret for RSVP links (defaults to a value derived from `DATABASE_URL`) |
| `SITE_URL` | no | Public domain used in emailed links |

## Manual steps (owner; cannot be done by an AI agent)
- [ ] Add `CRON_SECRET` (and `OWNER_ALERT_EMAIL`) in Vercel for Production and Preview.
- [ ] Merge the Captain accounts PR first (this PR builds on it), then this one.
- [ ] Sandbox test: pay as a member, set a password, log in; as a Captain post a game, approve it from the email link, confirm the member email arrives and I'm in updates the count on `/events`.
- [ ] Optional: a custom sending domain improves delivery; the club AgentMail address is used today.

## Limits to know about
- Vercel Hobby allows 12 serverless functions and one cron run per day; this project uses 11 functions and one daily cron.
- Digest and real-time sends are batched (5 at a time) inside serverless time limits; unsent ones are retried by the next daily run.
- Not built yet: an owner dashboard of RSVPs (data is in `event_rsvps`), editing an event after posting, text messages, CAPTCHA/MFA.


## Host emails and Start now
- Whenever a member says they are in or out of a game, the host gets an email: who changed, plus the whole roster (in, subs, waitlist), with a one-tap login link that opens that event in their portal (`/portal?token=...&mode=magic#ev-ID`; single use, 12 hours). Code: `lib/host-notify.mjs`.
- 15 minutes before a game the host gets "Starts in 15 minutes" with the roster. `GET /api/cron-digest?job=reminders` (header `Authorization: Bearer $CRON_SECRET`) sends any due reminders. Vercel Hobby crons are daily only, so an external pinger must call it every 5 minutes. Table `event_host_reminders` makes each event send once. The daily cron also runs it as a backstop.
- Hosts can tap "Email me this roster" on any of their games (`action=roster-email`).
- "Start now" in Captain tools posts a game that starts this minute (`startNow: true`). Times up to 5 minutes in the past are accepted, and a time 15 minutes ahead is valid. Owner-created games post without review. Started games stay visible to members for 3 hours.

## Games tab and group chat (PR: game group chat)

- "Events" is now "Games" everywhere members see it. `/events` redirects to `/games`; `/rsvp` is a redirect stub. The portal Games tab lives in `assets/games.js` and `assets/games.css`; hash routes are `#games`, `#g-<id>` and `#g-<id>-chat`.
- RSVP is one tap, no confirmation: "Reserve", then "Cancel reservation" (5-second Undo toast). A full game shows "Join waitlist". Waitlist, sub and promotion logic is unchanged.
- Chat: any signed-in paid member can read; only a reserved, waitlisted or sub member, that game's Captain, or an admin can post. Cancelling keeps old messages and removes posting. Read-only 7 days after the game (`CHAT_READONLY_AFTER_DAYS` in `lib/chat-core.mjs`). 1000 characters max, 10 posts a minute per member.
- Tables (created by `scripts/setup-services.mjs`): `game_messages`, `game_chat_reads`, `game_chat_prefs` (all | mentions | mute). Extra columns beyond the spec: `game_messages.kind` (user | system) and `game_chat_prefs.emailed_at` (digest claim).
- Routes (all in `/api/events?action=`): `chat-get` (`since`, 204 when none), `chat-post`, `chat-read`, `chat-unread` (`counts=1`), `chat-prefs` (GET/PUT), `chat-delete` (DELETE), `chat-pin` (PATCH). Admin: `admin-chat-messages`, `admin-chat-delete`, `admin-chat-pin` under `/api/account`.
- Unread: counts other people's posts after `greatest(last read, my reservation time)`, only for games I hold a spot in. `mentions` mode counts @mentions and replies to me. `mute` counts nothing. System lines and deleted posts never count.
- Email (AgentMail, magic-link login): immediate to reserved members for @mentions, replies and Captain/admin posts; `all` mode also gets a digest at most every 15 minutes per game. Never the author, never muted. Digests run inside the existing `GET /api/cron-digest?job=reminders` call, so the external pinger that hits it every ~5 minutes also sends them. The daily Vercel cron runs them too.
- TODO (not in this PR): web push notifications. In-app badges and email only for now.
- Past rows now show the average rating to every member. The "again" count stays host-only.
