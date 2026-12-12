// Owner-only permanent delete of one member, lead, waitlist or campus entry. Mounted by lib/account-api.mjs.
//   admin-delete  POST { kind: 'member'|'lead'|'waitlist'|'campus', id, confirm?, ignoreSubscription? }
// Without confirm it only reports what would be removed. A member whose Stripe subscription is still running is refused
// unless ignoreSubscription is true, because deleting here does NOT cancel billing in Stripe.
import { neon } from '@neondatabase/serverless';
import { ownerSession } from './admin-api.mjs';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const sqlc = () => neon(process.env.DATABASE_URL);
async function readBody(request) { try { return JSON.parse(await request.text()); } catch { return {}; } }

const SUB_RUNNING = row => Boolean(row.stripe_subscription_id) && !['canceled', 'incomplete_expired'].includes(row.subscription_status || 'active');

export async function deleteSignup(sql, id, { confirm = false, ignoreSubscription = false, wantPaid }) {
  const row = (await sql`SELECT id, full_name, email, payment_status, stripe_subscription_id, subscription_status FROM roster_signups WHERE id = ${id}`)[0];
  if (!row) return { status: 404, body: { status: 'error', message: 'Not found. It may already be deleted.' } };
  const paid = row.payment_status === 'paid';
  if (typeof wantPaid === 'boolean' && wantPaid !== paid) return { status: 409, body: { status: 'error', message: paid ? 'That person is a paid member now, not a lead.' : 'That person is not a paid member.' } };
  const hosted = (await sql`SELECT count(*)::int AS n FROM events WHERE created_by_account_id IN (SELECT id FROM captain_accounts WHERE roster_signup_id = ${id})`)[0].n;
  const rsvps = (await sql`SELECT count(*)::int AS n FROM event_rsvps WHERE roster_signup_id = ${id}`)[0].n;
  const subscription = SUB_RUNNING(row);
  const summary = { name: row.full_name, email: row.email, paid, hostedGames: hosted, rsvps, activeSubscription: subscription };
  if (confirm !== true) return { status: 200, body: { status: 'ok', preview: summary } };
  if (subscription && ignoreSubscription !== true) return { status: 409, body: { status: 'error', needsSubscriptionOk: true, preview: summary, message: 'This member still has an active subscription. Deleting here does not cancel billing in Stripe. Cancel it in Stripe first.' } };
  await sql`DELETE FROM events WHERE created_by_account_id IN (SELECT id FROM captain_accounts WHERE roster_signup_id = ${id})`;
  await sql`DELETE FROM event_rsvps WHERE roster_signup_id = ${id}`;
  await sql`DELETE FROM event_notifications WHERE roster_signup_id = ${id}`;
  await sql`DELETE FROM member_workouts WHERE member_id = ${id}`;
  await sql`DELETE FROM membership_cancellations WHERE member_id = ${id}`;
  await sql`DELETE FROM captain_accounts WHERE roster_signup_id = ${id}`;
  await sql`DELETE FROM roster_signups WHERE id = ${id}`;
  return { status: 200, body: { status: 'ok', deleted: summary } };
}

async function del(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const body = await readBody(request);
  const id = Number(body.id);
  if (!Number.isSafeInteger(id) || id < 1) return reply({ status: 'error', message: 'Bad request.' }, 400);
  if (body.kind === 'waitlist') {
    const row = (await sql`SELECT name, email FROM waitlist_signups WHERE id = ${id}`)[0];
    if (!row) return reply({ status: 'error', message: 'Not found. It may already be deleted.' }, 404);
    if (body.confirm !== true) return reply({ status: 'ok', preview: { name: row.name, email: row.email } });
    await sql`DELETE FROM waitlist_signups WHERE id = ${id}`;
    return reply({ status: 'ok', deleted: { name: row.name, email: row.email } });
  }
  if (body.kind === 'campus') {
    const row = (await sql`SELECT name, email FROM campus_signups WHERE id = ${id}`)[0];
    if (!row) return reply({ status: 'error', message: 'Not found. It may already be deleted.' }, 404);
    if (body.confirm !== true) return reply({ status: 'ok', preview: { name: row.name, email: row.email } });
    await sql`DELETE FROM campus_signups WHERE id = ${id}`;
    return reply({ status: 'ok', deleted: { name: row.name, email: row.email } });
  }
  if (body.kind !== 'member' && body.kind !== 'lead') return reply({ status: 'error', message: 'Bad request.' }, 400);
  const r = await deleteSignup(sql, id, { confirm: body.confirm, ignoreSubscription: body.ignoreSubscription, wantPaid: body.kind === 'member' });
  return reply(r.body, r.status);
}

export const deleteRoutes = { 'admin-delete': ['POST', del] };
