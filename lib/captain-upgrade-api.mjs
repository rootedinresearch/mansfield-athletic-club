// POST /api/account?action=captain-upgrade : the one-tap Captain add-on. Mounted by lib/account-api.mjs.
import { neon } from '@neondatabase/serverless';
import { currentMember } from './captain-api.mjs';
import { upgradeToCaptain, removeCaptain } from './captain-upgrade.mjs';
import { retrieveSubscription } from './stripe-checkout.mjs';
import { syncSubscription } from './subscription-sync.mjs';
import { sendMail } from './mailer.mjs';
import { ownerRecipients } from './owner-alert.mjs';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const sqlc = () => neon(process.env.DATABASE_URL);

async function captainUpgrade(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const body = await request.json().catch(() => ({}));
  if (body.confirm !== true) return reply({ status: 'error', message: 'Please confirm.' }, 400);
  const sql = sqlc();
  const row = (await sql`SELECT id, stripe_customer_id, stripe_subscription_id FROM roster_signups WHERE id = ${me.member_id}`)[0];
  const r = await upgradeToCaptain(row).catch(() => ({ ok: false, code: 'error', message: 'Something went wrong. You were not charged. Try again, or email us.' }));
  if (r.alert) {
    const to = ownerRecipients(process.env);
    if (to.length) await sendMail({ to, subject: 'Captain upgrade needs attention',
      text: `Member ${row.id} was charged for Captain (invoice ${r.alert.invoiceId}) but the add-on was not added to subscription ${r.alert.subscriptionId}. Add the Captain price to the subscription or refund the invoice.` }).catch(() => {});
  }
  if (!r.ok) return reply({ status: 'error', code: r.code, message: r.message }, r.code === 'card_declined' ? 402 : r.code === 'charged_not_added' ? 502 : 409);
  // Entitlement comes from the subscription itself; the webhook does the same, this just makes it instant.
  const sub = await retrieveSubscription(row.stripe_subscription_id).catch(() => null);
  if (sub) await syncSubscription(sql, sub).catch(() => console.error('Captain sync failed'));
  await sql`UPDATE roster_signups SET club_captain = true, captain_active = true WHERE id = ${row.id}`;
  return reply({ status: 'ok', already: r.already === true, chargedCents: r.chargedCents || 0 });
}

// Give up Captain (keeps the membership). Takes effect now. Games they host stay on the calendar, flagged as needing a Captain.
async function captainGiveUp(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const body = await request.json().catch(() => ({}));
  if (body.confirm !== true) return reply({ status: 'error', message: 'Please confirm.' }, 400);
  const sql = sqlc();
  const row = (await sql`SELECT id, stripe_customer_id, stripe_subscription_id FROM roster_signups WHERE id = ${me.member_id}`)[0];
  const r = await removeCaptain(row).catch(() => ({ ok: false, code: 'error', message: 'Something went wrong. Nothing was changed. Try again, or email us.' }));
  if (!r.ok) return reply({ status: 'error', code: r.code, message: r.message }, 409);
  await sql`UPDATE roster_signups SET club_captain = false, captain_active = captain_granted WHERE id = ${row.id}`;
  const sub = await retrieveSubscription(row.stripe_subscription_id).catch(() => null);
  if (sub) await syncSubscription(sql, sub).catch(() => console.error('Captain sync failed'));
  const open = await sql`SELECT count(*)::int AS n FROM events WHERE created_by_account_id IN (SELECT id FROM captain_accounts WHERE roster_signup_id = ${row.id}) AND status = 'approved' AND starts_at > now()`.then(r => r[0]?.n || 0).catch(() => 0);
  return reply({ status: 'ok', gamesNeedingCaptain: open });
}

export const captainUpgradeRoutes = { 'captain-upgrade': ['POST', captainUpgrade], 'captain-give-up': ['POST', captainGiveUp] };
