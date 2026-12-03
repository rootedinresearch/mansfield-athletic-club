# Visual blueprint: how we build a site from this template

Two pictures. The first is the build, step by step, and who does each step. The second is a reference for how the finished site fits together.

## 1. How we build it, step by step (empty repo to first ad)

Gold boxes are the owner's steps. Dark boxes are the agent's. Dashed boxes are shared. Detail for each phase is in [GO-LIVE-PLAYBOOK.md](GO-LIVE-PLAYBOOK.md).

![Step-by-step build](blueprint/steps.png)

Rules that hold at every step:
- Sandbox payments only until the owner says "go live".
- The owner merges PRs. The agent never merges or approves.
- Never print or commit secrets; env var values are never read.
- Ads are built and published in Muse by the owner ([MUSE-PROMPT.md](MUSE-PROMPT.md)). The agent supplies copy, images and the prompt.
- Batch commits and PRs; docs-only changes skip builds.

## 2. How the finished site fits together (reference)

Gold boxes are our code. Dark boxes are outside services. The database box is Neon Postgres.

![Architecture](blueprint/arch.png)

Why it is shaped this way:
- Static pages plus a few serverless functions on Vercel. The Hobby plan allows 12 functions, so new endpoints are `action=` routes inside `lib/account-api.mjs` and `lib/admin-api.mjs`.
- Every form submission is saved first (`roster_signups`), so unpaid leads are visible in `/admin` even when the visitor never pays.
- Payment is confirmed twice, by the return page and by the Stripe webhook, and both are idempotent.
- Purchase value and event id for Meta come from the server, from the Stripe Checkout Session.

Sources for editing the pictures: `blueprint/steps.mmd` and `blueprint/arch.mmd` (Mermaid). Re-render with `mmdc -i <file>.mmd -o <file>.png -b "#08080A" -t dark -s 2`.
