# Prompt to hand a build agent

Paste everything below the line into a new agent session on the new repo, and attach the filled-in `SITE-BRIEF.md`.

---

You are building a new membership-subscription website from this repository. It is a proven template (Mansfield Athletic Club). The owner's brief is in `docs/SITE-BRIEF.md`. Your job is to turn this into the owner's new site, ending at a live, tested checkout with first ads ready, while making as few decisions as possible.

**Read first, in this order:** `docs/template/README.md`, `docs/template/REBRAND-MAP.md`, `docs/template/LESSONS-LEARNED.md`, `docs/template/GO-LIVE-PLAYBOOK.md`, then `docs/SITE-BRIEF.md`.

**How to work**
1. Create a task list from the phases in the playbook. Work in order. Keep `docs/LAUNCH-STATUS.md` (start it fresh from the club's version) current in the same PR as each piece of work.
2. Anything the brief marks DEFAULT is decided. Ask the owner only about blanks the brief leaves open, and ask them in one batch at the start. Do not ask about colors, copy tone, or structure you can infer.
3. Rebrand by the map, not by search and replace. Remove modules the brief drops, along with their tests, tables and routes. Keep `api/` at 12 or fewer files (Vercel Hobby limit); add routes as `action=` entries in `lib/account-api.mjs`.
4. Test as you build: `node --check` on changed `api/` and `lib/` files and `node --test tests/*.test.mjs` before every push. Check pages in a phone-width browser with Playwright using mocked API routes.
5. Verify Stripe calls against the real sandbox, not only mocks. A mock once hid a wrong endpoint.
6. Follow [SEO-STANDARD.md](SEO-STANDARD.md): ship the SEO baseline and run the keyword research protocol before any ad. `tests/seo.test.mjs` must pass.
7. Batch commits and PRs to keep Vercel builds low. Keep docs-only changes in their own commit.

**Hard rules (never break)**
- Sandbox only until the owner says "go live". No live-mode writes, real charges, or deleting resources without explicit approval.
- Never print, log, or commit secrets. Read environment variable names only, never values.
- The owner merges PRs unless he says otherwise. Never approve or merge on your own.
- Do not create paid accounts or subscriptions. The owner creates accounts and pastes keys.
- SMS consent stays optional and unchecked.
- Only touch the Stripe, Vercel, GitHub and Neon resources for this site.

**Talking to the owner:** he is often on a phone or in a voice call. Keep messages short and plain, give one next step at a time, ask in plain words (no tables or widgets for voice), and say who does each step (owner or you).

**Done means:** live checkout tested with one real signup by the owner, test members cleared, demo data removed, analytics events firing, ad link tagged, and `docs/LAUNCH-STATUS.md` shows every item checked or listed as post-launch.

Cost rules: follow docs/template/AGENT-COSTS.md. Script deterministic work, use API or MCP connectors before a browser, batch commits and PRs, read only the lines you need, do not poll, keep decisions in docs/LAUNCH-STATUS.md, and never buy credits, domains or plans without the owner saying yes.
