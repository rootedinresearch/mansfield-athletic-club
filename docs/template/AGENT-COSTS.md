# Spend less on agents (no new fees, no extra credits)

Goal: build and run a site without raising what we pay or buying more credits. Use the right tool for each job, let work happen automatically where we can, and stop agents from re-reading or redoing things.

## 1. Which tool does what

| Tool | Use it for | Do not use it for |
| --- | --- | --- |
| **Claude (build agent)** | Code, PRs, tests, anything that needs the repo, Stripe or Vercel connectors, docs, long multi-step builds | Chatty brainstorming, one-off image or video generation, bulk ad variations |
| **Muse** | Building and running the ad campaigns (owner builds and publishes). Feed it [MUSE-PROMPT.md](MUSE-PROMPT.md) | Site code, payments |
| **Gemini** | Generating video and image assets (the 16:9 video ad came from it), quick research, summarizing long documents | Editing the repo or touching payments |
| **Grok** | Fast second opinions, social and trend checks, quick copy drafts. Owner to confirm exactly what it is used for | Anything needing the repo or accounts |
| **Claude in Chrome / built-in browser** | Steps that only exist in a dashboard (Meta Events Manager, Search Console, Stripe dashboard, Vercel settings) | Anything an API or MCP connector can already do |

Rule of thumb: the cheapest tool that can finish the job without a human re-doing it. If a free-tier assistant can draft it, draft it there and have Claude only apply and verify it. If Claude can do it through a connector (Stripe, Vercel, GitHub), do not send the owner to a dashboard.

## 2. Automation order (try top to bottom)

1. **Script it.** Anything deterministic (rendering ad images, creating the Stripe sandbox, running tests, generating the sitemap) is a script in the repo. Running a script costs almost nothing; asking an agent to redo it each time does not.
2. **API or MCP connector.** Stripe, Vercel, GitHub, Google Drive and the like. One call beats a browser session.
3. **Browser control by a prompt.** When only a dashboard has the setting, write one complete prompt (goal, exact steps, what to report back) and let Claude in Chrome run it. Never let a browser agent explore.
4. **Owner by hand.** Only for logins, payments, publishing ads, and decisions. Give one step at a time and say who does it.

## 3. Token savers that worked on this project

- **Keep the memory in the repo, not the chat.** `docs/LAUNCH-STATUS.md` holds decisions, open items and "where things live", so a fresh session starts from a short file instead of a long history. Update it in the same PR as the change.
- **Start fresh sessions on purpose.** Long chats get compacted and lose detail, and every turn re-reads the history. Finish a phase, write the status file, start a new session with the brief and the status file.
- **Read narrow.** Search for the exact string, then read only that range. Do not open whole large files or paste big tool output back into the chat.
- **Batch.** One PR for related changes, one deploy for several fixes. Every push builds a preview and every merge to `main` builds production. Docs-only changes should skip builds (Ignored Build Step).
- **Run tests locally before pushing.** A red CI run costs a whole round trip.
- **Do not poll.** Do not ask an agent to watch a PR or a campaign in a loop. Let GitHub notifications wake it, and check ads once a day by hand.
- **Reuse prompts.** Keep standing context (business, voice, rules) in `MUSE-PROMPT.md` and `AGENT-PROMPT.md` and paste it once at the start. Do not re-explain it every message.
- **Render once.** Generate ad images from one HTML template with Playwright; change the text, not the pipeline. Look at the result once, not after every tweak.
- **Ask one short question** only when a wrong guess is expensive; otherwise pick a default, say what you picked, and move on.
- **Hand work to cheaper tools.** Variation writing, rough copy, video and image generation, and summaries can come from the other assistants. Claude then checks facts, applies changes to the repo and runs the tests.

## 4. Do not raise the bill

- **Prefer free tiers and what we already pay for.** The template defaults to free `*.vercel.app` URL, Neon free tier and AgentMail free tier. No new subscription without the owner saying yes.
- **No extra credits.** If a tool says it is out of credits or messages, stop, finish the step by hand or in another tool, and note it in `LAUNCH-STATUS.md`. Do not buy a top-up to keep an agent running.
- **Vercel on-demand billing.** Avoid unnecessary deployments and previews: batch commits, skip builds for docs, do not leave watch loops running.
- **Ads spend is separate and capped:** $10 to $15 a day for 7 days at launch, owner presses Publish.
- **Agents never buy anything.** Domains, plans and credits need the owner's explicit OK.

## 5. A good hand-off between tools

Any time work moves from one tool to another, hand over: (1) the goal in one line, (2) the current state from `LAUNCH-STATUS.md`, (3) the exact output wanted, (4) what not to touch. Short, complete, copy-paste-ready.
