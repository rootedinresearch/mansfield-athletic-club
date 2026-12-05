// Owner email template editor. Routes are mounted by lib/account-api.mjs under /api/account?action=...
//   admin-templates        list every template with its saved text, default text and placeholders
//   admin-template-save    save a template (POST key, subject, text)
//   admin-template-reset   go back to the built-in default (POST key)
//   admin-template-test    email the rendered sample to the owner address only (POST key, subject, text)
import { neon } from '@neondatabase/serverless';
import { ownerSession } from './admin-api.mjs';
import { sendOwnerMessage } from './owner-alert.mjs';
import { TEMPLATES, cleanTemplate, loadTemplate, render, toHtml, toPlain } from './email-templates.mjs';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const sqlc = () => neon(process.env.DATABASE_URL);
async function readBody(request) { try { return JSON.parse(await request.text()); } catch { return {}; } }
const signedIn = async (request, sql) => (await ownerSession(request, sql));

async function list(request) {
  const sql = sqlc();
  if (!(await signedIn(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const out = [];
  for (const [key, t] of Object.entries(TEMPLATES)) {
    const cur = await loadTemplate(sql, key);
    out.push({ key, name: t.name, placeholders: t.placeholders, sample: t.sample, defaults: t.defaults, options: t.options || [], manual: t.manual === true, subject: cur.subject, text: cur.text, custom: cur.custom, updatedAt: cur.updatedAt });
  }
  return reply({ status: 'ok', templates: out });
}

async function save(request) {
  const sql = sqlc();
  if (!(await signedIn(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const body = await readBody(request);
  const c = cleanTemplate(body.key, body);
  if (c.error) return reply({ status: 'error', message: c.error }, 400);
  await sql`INSERT INTO email_templates (key, subject, body_text, updated_at) VALUES (${body.key}, ${c.subject}, ${c.text}, now())
    ON CONFLICT (key) DO UPDATE SET subject = EXCLUDED.subject, body_text = EXCLUDED.body_text, updated_at = now()`;
  return reply({ status: 'ok' });
}

async function reset(request) {
  const sql = sqlc();
  if (!(await signedIn(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const { key } = await readBody(request);
  if (!TEMPLATES[key]) return reply({ status: 'error', message: 'Unknown template.' }, 400);
  await sql`DELETE FROM email_templates WHERE key = ${key}`;
  return reply({ status: 'ok' });
}

async function test(request) {
  const sql = sqlc();
  if (!(await signedIn(request, sql))) return reply({ status: 'error', message: 'Please sign in.' }, 401);
  const body = await readBody(request);
  const c = cleanTemplate(body.key, body);
  if (c.error) return reply({ status: 'error', message: c.error }, 400);
  const sample = TEMPLATES[body.key].sample;
  const text = toPlain(render(c.text, sample));
  const htmlText = render(c.text, sample);
  try {
    const r = await sendOwnerMessage({ subject: `[TEST] ${render(c.subject, sample)}`, text, html: toHtml(htmlText) }, process.env, fetch, ['template-test']);
    if (!r.sent) return reply({ status: 'error', message: 'Email is not set up here, so no test was sent.' }, 503);
  } catch { return reply({ status: 'error', message: 'Could not send the test. Try again.' }, 502); }
  return reply({ status: 'ok' });
}

export const templateRoutes = {
  'admin-templates': ['GET', list],
  'admin-template-save': ['POST', save],
  'admin-template-reset': ['POST', reset],
  'admin-template-test': ['POST', test],
};
