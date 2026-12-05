import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCode, cleanRef, ensureReferralCode, issueReward, recordReferralRedemption, CODES_PER_MEMBER, REWARD_CENTS } from '../lib/referrals.mjs';

// Tiny in-memory stand-in for the tagged-template sql client, keyed on the statement text.
function fakeDb() {
  const db = { codes: [], uses: [], rewards: [], customer: 'cus_1', refOwner: 7 };
  const sql = async (strings, ...v) => {
    const q = strings.join('?').replace(/\s+/g, ' ').trim();
    if (q.startsWith('SELECT id, code, stripe_promotion_code_id, stripe_fallback_promotion_id FROM referral_codes')) return db.codes.filter(c => c.member_id === v[0]).slice(0, 1);
    if (q.startsWith('INSERT INTO referral_codes')) { const row = { id: db.codes.length + 1, member_id: v[0], code: v[1], stripe_promotion_code_id: null, stripe_fallback_promotion_id: null }; db.codes.push(row); return [row]; }
    if (q.startsWith('UPDATE referral_codes SET stripe_promotion_code_id')) { db.codes.find(c => c.id === v[1]).stripe_promotion_code_id = v[0]; return []; }
    if (q.startsWith('UPDATE referral_codes SET stripe_fallback_promotion_id')) { db.codes.find(c => c.id === v[1]).stripe_fallback_promotion_id = v[0]; return []; }
    if (q.startsWith('SELECT c.id, c.member_id FROM roster_signups')) return v[0] === db.refOwner ? [] : [{ id: 1, member_id: db.refOwner }];
    if (q.startsWith('INSERT INTO referral_redemptions')) { if (db.uses.some(u => u.signup === v[1])) return []; const u = { id: db.uses.length + 1, code: v[0], signup: v[1] }; db.uses.push(u); return [{ id: u.id }]; }
    if (q.startsWith('SELECT count(*)::int AS n FROM referral_redemptions')) return [{ n: db.uses.filter(u => u.code === v[0]).length }];
    if (q.startsWith('DELETE FROM referral_redemptions')) { db.uses = db.uses.filter(u => u.id !== v[0]); return []; }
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
function stripeFake({ failCredit = false, couponUsed = 0 } = {}) {
  const log = [];
  const fetchImpl = async (url, opt) => {
    const path = url.replace('https://api.stripe.com/v1/', ''); const body = opt.body || '';
    log.push({ path, method: opt.method || 'GET', body, headers: opt.headers });
    const json = (ok, b) => ({ ok, json: async () => b });
    if (path.startsWith('coupons/') && (opt.method || 'GET') === 'GET') return json(true, path.includes('referral') ? { id: path.slice(8), valid: true } : { id: path.slice(8), valid: true, max_redemptions: 20, times_redeemed: couponUsed });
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

test('a member gets one code usable 10 times: a starting-lineup code plus an uncapped referral fallback', async () => {
  const { db, sql } = fakeDb(); const s = stripeFake();
  const row = await ensureReferralCode(sql, 5, env, s.fetchImpl);
  assert.match(row.code, /^MAC-/); assert.ok(row.stripe_promotion_code_id); assert.ok(row.stripe_fallback_promotion_id);
  const promos = s.log.filter(l => l.path === 'promotion_codes');
  assert.equal(promos.length, 2);
  assert.ok(promos.every(p => /max_redemptions=10/.test(p.body) && /first_time_transaction%5D=true/.test(p.body)));
  assert.match(decodeURIComponent(promos[0].body), /mac_starting_lineup_monthly_v2/);
  assert.match(decodeURIComponent(promos[1].body), /mac_referral_first_month_v1/);
  await ensureReferralCode(sql, 5, env, s.fetchImpl); // second call adds nothing
  assert.equal(db.codes.length, 1); assert.equal(s.log.filter(l => l.path === 'promotion_codes').length, 2);
});

test('when the city\'s 20 free months are gone the member still gets a working code (fallback only)', async () => {
  const { sql } = fakeDb();
  const row = await ensureReferralCode(sql, 5, env, stripeFake({ couponUsed: 20 }).fetchImpl);
  assert.ok(row.code); assert.equal(row.stripe_promotion_code_id, null); assert.ok(row.stripe_fallback_promotion_id);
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

test('the 10th paid friend triggers the reward; own code and an 11th use never count', async () => {
  const { db, sql } = fakeDb(); const s = stripeFake();
  assert.equal(await recordReferralRedemption(sql, { id: 'cs_0' }, 7, env, s.fetchImpl), null); // referrer using their own code
  for (let i = 1; i <= 9; i++) await recordReferralRedemption(sql, { id: 'cs_' + i }, 100 + i, env, s.fetchImpl);
  assert.equal(db.rewards.length, 0);
  assert.deepEqual(await recordReferralRedemption(sql, { id: 'cs_10' }, 110, env, s.fetchImpl), { memberId: 7, redeemed: 10 });
  assert.equal(db.rewards[0].status, 'credited');
  assert.equal(await recordReferralRedemption(sql, { id: 'cs_10' }, 110, env, s.fetchImpl), null); // replay is a no-op
  assert.equal(await recordReferralRedemption(sql, { id: 'cs_11' }, 111, env, s.fetchImpl), null); // 11th use
  assert.equal(db.uses.length, 10);
  assert.equal(s.log.filter(l => l.path.endsWith('/balance_transactions')).length, 1);
});
