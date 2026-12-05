import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCode, cleanRef, ensureReferralCodes, issueReward, recordReferralRedemption, CODES_PER_MEMBER, REWARD_CENTS } from '../lib/referrals.mjs';

// Tiny in-memory stand-in for the tagged-template sql client, keyed on the statement text.
function fakeDb() {
  const db = { codes: [], rewards: [], customer: 'cus_1', ref: 'MAC-AAAAAA', calls: [] };
  const sql = async (strings, ...v) => {
    const q = strings.join('?').replace(/\s+/g, ' ').trim();
    db.calls.push(q);
    if (q.startsWith('SELECT id, code, stripe_promotion_code_id FROM referral_codes')) return db.codes.filter(c => c.member_id === v[0]);
    if (q.startsWith('INSERT INTO referral_codes')) { if (db.codes.some(c => c.code === v[1])) return []; const row = { id: db.codes.length + 1, member_id: v[0], code: v[1], promo: null, redeemed_at: null }; db.codes.push(row); return [{ id: row.id }]; }
    if (q.startsWith('SELECT count(*)::int AS n FROM referral_codes WHERE member_id = ? AND redeemed_at IS NOT NULL')) return [{ n: db.codes.filter(c => c.member_id === v[0] && c.redeemed_at).length }];
    if (q.startsWith('SELECT count(*)::int AS n FROM referral_codes')) return [{ n: db.codes.filter(c => c.member_id === v[0]).length }];
    if (q.startsWith('UPDATE referral_codes SET stripe_promotion_code_id')) { db.codes.find(c => c.id === v[1]).stripe_promotion_code_id = v[0]; return []; }
    if (q.startsWith('UPDATE referral_codes c SET redeemed_at')) { const c = db.codes.find(x => x.code === db.ref && !x.redeemed_at && x.member_id !== v[0]); if (!c) return []; c.redeemed_at = 'now'; return [{ member_id: c.member_id }]; }
    if (q.startsWith('INSERT INTO referral_rewards')) { if (!db.rewards.length) db.rewards.push({ member_id: v[0], status: 'pending' }); return []; }
    if (q.startsWith("UPDATE referral_rewards SET status = 'pending'")) { const r = db.rewards[0]; if (r && ['pending', 'failed'].includes(r.status)) { r.status = 'pending'; return [{ id: 1 }]; } return []; }
    if (q.startsWith('SELECT stripe_customer_id')) return [{ stripe_customer_id: db.customer }];
    if (q.startsWith("UPDATE referral_rewards SET status = 'credited'")) { db.rewards[0].status = 'credited'; return []; }
    if (q.startsWith("UPDATE referral_rewards SET status = 'failed'")) { db.rewards[0].status = 'failed'; db.rewards[0].error = v[0]; return []; }
    throw new Error('unexpected sql: ' + q);
  };
  return { db, sql };
}
const env = { STRIPE_SECRET_KEY: 'sk_test_x' };
function stripeFake({ failCredit = false } = {}) {
  const log = [];
  const fetchImpl = async (url, opt) => {
    const path = url.replace('https://api.stripe.com/v1/', ''); const body = opt.body || '';
    log.push({ path, method: opt.method || 'GET', body, headers: opt.headers });
    const json = (ok, b) => ({ ok, json: async () => b });
    if (path.startsWith('coupons/') && (opt.method || 'GET') === 'GET') return json(true, { id: 'mac_referral_first_month_v1', valid: true });
    if (path === 'promotion_codes') return json(true, { id: 'promo_' + log.length });
    if (path.endsWith('/balance_transactions')) return failCredit ? json(false, { error: { message: 'nope' } }) : json(true, { id: 'cbtxn_1' });
    return json(false, {});
  };
  return { fetchImpl, log };
}

test('codes are well formed and cleanRef rejects junk', () => {
  for (let i = 0; i < 50; i++) { const c = makeCode(); assert.equal(cleanRef(c), c); }
  assert.match(makeCode(), /^MAC-[A-HJ-NP-Z2-9]{6}$/);
  assert.equal(cleanRef('mac-abcdef'), 'MAC-ABCDEF');
  for (const bad of ['', 'MAC-ABC', 'MAC-ABCDE0', "MAC-ABCDEF'; DROP", null, undefined, 5]) assert.equal(cleanRef(bad), '');
});

test('a member is topped up to exactly 10 codes, each a single-use Stripe promotion code', async () => {
  const { db, sql } = fakeDb(); const s = stripeFake();
  assert.equal(await ensureReferralCodes(sql, 7, env, s.fetchImpl), CODES_PER_MEMBER);
  assert.equal(db.codes.length, 10);
  assert.equal(new Set(db.codes.map(c => c.code)).size, 10);
  const promos = s.log.filter(l => l.path === 'promotion_codes');
  assert.equal(promos.length, 10);
  assert.ok(promos.every(p => p.body.includes('max_redemptions=1') && p.body.includes('first_time_transaction%5D=true')));
  await ensureReferralCodes(sql, 7, env, s.fetchImpl); // second call adds nothing
  assert.equal(db.codes.length, 10);
});

test('the reward is $23.97, credited once, with an idempotency key', async () => {
  assert.equal(REWARD_CENTS, 2397);
  const { db, sql } = fakeDb(); const s = stripeFake();
  assert.deepEqual(await issueReward(sql, 7, env, s.fetchImpl), { status: 'credited' });
  const credit = s.log.find(l => l.path.endsWith('/balance_transactions'));
  assert.match(credit.body, /amount=-2397/);
  assert.equal(credit.headers['Idempotency-Key'], 'mac-referral-reward-7');
  await issueReward(sql, 7, env, s.fetchImpl); // already credited: no second Stripe call
  assert.equal(s.log.filter(l => l.path.endsWith('/balance_transactions')).length, 1);
  assert.equal(db.rewards[0].status, 'credited');
});

test('a failed credit is recorded and can be retried', async () => {
  const { db, sql } = fakeDb();
  assert.equal((await issueReward(sql, 7, env, stripeFake({ failCredit: true }).fetchImpl)).status, 'failed');
  assert.equal(db.rewards[0].status, 'failed');
  assert.equal((await issueReward(sql, 7, env, stripeFake().fetchImpl)).status, 'credited');
});

test('the 10th paid redemption triggers the reward; own code never counts', async () => {
  const { db, sql } = fakeDb(); const s = stripeFake();
  for (let i = 1; i <= 10; i++) db.codes.push({ id: i, member_id: 7, code: i === 1 ? db.ref : 'MAC-ZZZZZ' + i, redeemed_at: i === 1 ? null : 'x' });
  assert.equal(await recordReferralRedemption(sql, { id: 'cs_1' }, 7, env, s.fetchImpl), null); // referrer paying with their own code
  const r = await recordReferralRedemption(sql, { id: 'cs_1' }, 99, env, s.fetchImpl);
  assert.deepEqual(r, { memberId: 7, redeemed: 10 });
  assert.equal(db.rewards[0].status, 'credited');
  assert.equal(await recordReferralRedemption(sql, { id: 'cs_1' }, 99, env, s.fetchImpl), null); // replay is a no-op
});
