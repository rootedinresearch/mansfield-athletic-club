// Mile-proof screenshots: a member uploads a sub-13:00 mile screenshot, the owner reviews it in the
// admin portal and awards the verified Badass Badge. Also lets the owner view any member's profile photo.
// Routes are mounted by lib/account-api.mjs under /api/account?action=...
import { neon } from '@neondatabase/serverless';
import { currentMember } from './captain-api.mjs';
import { ownerSession } from './admin-api.mjs';
import { sendOwnerMessage } from './owner-alert.mjs';
import { siteUrl } from './mailer.mjs';

export const MAX_PROOF_BYTES = 700 * 1024;
export const MAX_PENDING_PER_MEMBER = 3;

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const sqlc = () => neon(process.env.DATABASE_URL);
async function readBody(request, limit = 1100000) {
  try { const raw = await request.text(); return raw.length > limit ? null : JSON.parse(raw); } catch { return {}; }
}

// Created on first use so no manual database step is needed.
let ready = false;
export async function ensureProofTable(sql) {
  if (ready) return;
  await sql`CREATE TABLE IF NOT EXISTS mile_proofs (
    id BIGSERIAL PRIMARY KEY,
    member_id BIGINT NOT NULL,
    image BYTEA NOT NULL,
    image_type TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    reviewed_at TIMESTAMPTZ
  )`;
  await sql`CREATE INDEX IF NOT EXISTS mile_proofs_status_idx ON mile_proofs (status, created_at)`;
  ready = true;
}

// Data URL (jpeg, png or webp) -> { buf, type } after checking the real file signature, or null.
export function parseProof(dataUrl) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m || m[2].length > MAX_PROOF_BYTES * 1.4) return null;
  const buf = Buffer.from(m[2], 'base64');
  if (!buf.length || buf.length > MAX_PROOF_BYTES) return null;
  const sig = {
    'image/jpeg': buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff,
    'image/png': buf.subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])),
    'image/webp': buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP',
  }[m[1]];
  return sig ? { buf, type: m[1] } : null;
}

// Member: where is my proof?
async function proofStatus(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const sql = sqlc();
  await ensureProofTable(sql);
  const badge = (await sql`SELECT badge_verified_at FROM roster_signups WHERE id = ${me.member_id}`)[0];
  const last = (await sql`SELECT status, created_at FROM mile_proofs WHERE member_id = ${me.member_id} ORDER BY created_at DESC LIMIT 1`)[0];
  return reply({ status: 'ok', verified: Boolean(badge?.badge_verified_at), proof: last ? { status: last.status, at: last.created_at } : null });
}

// Member: upload a screenshot. Notifies the owner.
async function proofUpload(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const body = await readBody(request);
  if (body === null) return reply({ status: 'error', message: 'That image is too large. Try a smaller screenshot.' }, 413);
  const img = parseProof(body.image);
  if (!img) return reply({ status: 'error', message: `Use a JPEG, PNG or WebP screenshot under ${MAX_PROOF_BYTES / 1024} KB.` }, 400);
  const sql = sqlc();
  await ensureProofTable(sql);
  const pending = (await sql`SELECT count(*)::int AS n FROM mile_proofs WHERE member_id = ${me.member_id} AND status = 'pending'`)[0].n;
  if (pending >= MAX_PENDING_PER_MEMBER) return reply({ status: 'error', message: 'You already have screenshots waiting for review. We will get to them soon.' }, 429);
  const row = (await sql`INSERT INTO mile_proofs (member_id, image, image_type) VALUES (${me.member_id}, ${img.buf}, ${img.type}) RETURNING id`)[0];
  try {
    const who = me.full_name || 'A member';
    const link = `${siteUrl(process.env)}/admin`;
    await sendOwnerMessage({
      subject: `Mile proof to review: ${who}`,
      text: `${who} uploaded a mile-time screenshot.\n\nReview it in the admin portal: ${link}`,
      html: `<p>${who.replace(/[<>&]/g, '')} uploaded a mile-time screenshot.</p><p><a href="${link}">Review it in the admin portal</a></p>`,
    }, process.env, fetch, ['owner-alert', 'mile-proof']);
  } catch { console.error('Mile proof alert failed'); }
  return reply({ status: 'ok', id: row.id });
}

// Owner: waiting proofs (count drives the admin notification badge).
async function adminProofs(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  await ensureProofTable(sql);
  const rows = await sql`SELECT p.id, p.member_id, p.created_at, p.status, r.full_name, r.email
    FROM mile_proofs p JOIN roster_signups r ON r.id = p.member_id
    WHERE p.status = 'pending' ORDER BY p.created_at ASC LIMIT 200`;
  return reply({ status: 'ok', count: rows.length, proofs: rows.map(r => ({ id: r.id, memberId: r.member_id, name: r.full_name, email: r.email, at: r.created_at })) });
}

// Owner: the screenshot itself.
async function adminProofImage(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return new Response(null, { status: 401 });
  await ensureProofTable(sql);
  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isSafeInteger(id)) return new Response(null, { status: 404 });
  const row = (await sql`SELECT image, image_type FROM mile_proofs WHERE id = ${id}`)[0];
  return imageResponse(row?.image, row?.image_type);
}

// Owner: a member's profile photo at full size (the admin list only has small circles).
async function adminPhoto(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return new Response(null, { status: 401 });
  const id = Number(new URL(request.url).searchParams.get('id'));
  if (!Number.isSafeInteger(id)) return new Response(null, { status: 404 });
  const row = (await sql`SELECT avatar, avatar_type FROM roster_signups WHERE id = ${id}`)[0];
  return imageResponse(row?.avatar, row?.avatar_type, 'private, max-age=120');
}

function imageResponse(buf, type, cache = 'private, no-store') {
  if (!buf) return new Response(null, { status: 404 });
  return new Response(buf, { headers: { 'Content-Type': type || 'image/jpeg', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'" } });
}

// Owner: approve (awards the Badass Badge) or reject.
async function adminProofReview(request) {
  const sql = sqlc();
  if (!(await ownerSession(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  await ensureProofTable(sql);
  const body = await readBody(request, 2000);
  const id = Number(body?.id), approve = body?.approve;
  if (!Number.isSafeInteger(id) || typeof approve !== 'boolean') return reply({ status: 'error', message: 'Bad request.' }, 400);
  const p = (await sql`UPDATE mile_proofs SET status = ${approve ? 'approved' : 'rejected'}, reviewed_at = now()
    WHERE id = ${id} AND status = 'pending' RETURNING member_id`)[0];
  if (!p) return reply({ status: 'error', message: 'That screenshot was already reviewed.' }, 404);
  if (approve) await sql`UPDATE roster_signups SET badge_verified_at = now() WHERE id = ${p.member_id} AND badge_verified_at IS NULL`;
  return reply({ status: 'ok', approved: approve });
}

export const mileProofRoutes = {
  'proof-status': ['GET', proofStatus], 'proof-upload': ['POST', proofUpload],
  'admin-proofs': ['GET', adminProofs], 'admin-proof-image': ['GET', adminProofImage],
  'admin-proof-review': ['POST', adminProofReview], 'admin-photo': ['GET', adminPhoto],
};
