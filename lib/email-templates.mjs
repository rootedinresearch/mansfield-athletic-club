// Owner-editable email templates. Plain text with {{placeholders}}; the HTML version is generated from the text.
// A saved template overrides the built-in default; deleting it ("Reset") brings the default back.
import { welcomeEmail, SITE_URL } from './welcome-email.mjs';

export const MAX_SUBJECT = 200, MAX_BODY = 5000;
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const welcomeDefault = welcomeEmail({ name: '{{first}}', deadline: '{{deadline}}' });


// Ten ready-made wordings for the manual "here is your code" email. {{first}}, {{code}}, {{link}} are filled per member.
export const INVITE_OPTIONS = [
  { label: '1. Straight and simple', subject: 'Your code: bring 10 guys, get 3 months free', text: 'Hi {{first}},\n\nYou are on the roster. Now fill it.\n\nYour personal code is {{code}}. Up to 10 friends can use it, and each one gets a free 1-month trial. When all 10 have joined and paid, you get 3 months free.\n\nYour link: {{link}}\n\nKnow a guy who played and lost his roster? Send him this. A sub-10:00 mile is the only gate.\n\nGreg\nMansfield Athletic Club' },
  { label: '2. The athlete is still inside', subject: '{{first}}, who else lost their roster?', text: '{{first}},\n\nThe athlete is still inside. The roster is gone. You found your way back. Someone you know is still looking.\n\nSend him your code {{code}}. He gets a free 1-month trial. You can send it to 10 people.\n\n{{link}}\n\nGreg' },
  { label: '3. Nap-time hook', subject: 'Put the kids down for a nap. Bring a friend.', text: 'Hi {{first}},\n\nWeekend afternoons, 75 minutes, and it is the one hour a week that belongs to you. Make it better with someone you trust beside you.\n\nYour code: {{code}}\nA free 1-month trial for each friend, up to 10 of them.\n\n{{link}}\n\nGreg\nMansfield Athletic Club' },
  { label: '4. The math', subject: '10 friends = 3 months free for you', text: 'Hi {{first}},\n\nHere is the deal.\n\n- Your code is {{code}}.\n- Each friend who uses it gets a free 1-month trial.\n- When 10 friends have joined and paid, you get 3 months free ($23.97 credit).\n\nShare this link: {{link}}\n\nGreg' },
  { label: '5. Challenge', subject: 'Can you fill 10 spots?', text: '{{first}},\n\nChallenge: fill 10 spots on the roster.\n\nYour code is {{code}}. Every guy you bring gets a free 1-month trial. Hit 10 and you get 3 months on us.\n\n{{link}}\n\nNo hand-holding. Just send it to the guys you would pick for your team.\n\nGreg' },
  { label: '6. Short and blunt', subject: 'Your code {{code}}', text: '{{first}},\n\nYour code: {{code}}\n10 friends. A free 1-month trial for each. 3 months free for you when all 10 are in.\n\n{{link}}\n\nGreg' },
  { label: '7. Build your team', subject: 'Pick your team, {{first}}', text: 'Hi {{first}},\n\nYou already know who you would pick for a pickup game: the guy with the good hands, the one who never quits, the friend who still talks about the old days.\n\nGive them your code: {{code}}. Free 1-month trial, up to 10 friends.\n\n{{link}}\n\nGreg\nMansfield Athletic Club' },
  { label: '8. Brotherhood', subject: 'Bring someone who gets it', text: 'Hi {{first}},\n\nThis club works because of the people in it: competitive, no fragile egos, glad to be there. If you know someone like that, bring him.\n\nYour code is {{code}}. He gets a free 1-month trial, and you can invite up to 10.\n\n{{link}}\n\nGreg' },
  { label: '9. Welcome and invite', subject: 'Welcome in. Your invite code inside.', text: 'Hi {{first}},\n\nWelcome to the club. Two things.\n\n1. Show up. Weekend afternoons, 75 minutes.\n2. Bring people. Your code {{code}} gives up to 10 friends a free 1-month trial, and gets you 3 months free when all 10 are in.\n\n{{link}}\n\nGreg\nMansfield Athletic Club' },
  { label: '10. Post it yourself', subject: 'Your code, plus a post you can paste', text: 'Hi {{first}},\n\nYour code is {{code}}. Up to 10 friends can use it for a free 1-month trial, and you get 3 months free when all 10 have joined and paid.\n\nThe easy way to share it: post this on Facebook or Instagram, or send it to a group chat.\n\n"I just joined Mansfield Athletic Club in Mansfield, TX: competitive pickup and fitness for former athletes, 30 to 49. Use my code {{code}} and you get a free 1-month trial: {{link}}"\n\nYour link: {{link}}\n\nGreg' },
];

export const TEMPLATES = {
  'lead-followup': {
    name: 'Lead follow-up (Email button on the Leads tab)',
    placeholders: { first: 'First name', link: 'Personal link straight to checkout' },
    required: ['link'],
    defaults: {
      subject: 'Your spot on the Mansfield Athletic Club roster',
      text: 'Hi {{first}},\n\nYou started joining Mansfield Athletic Club and have not finished. The first 20 on the roster get a free 1-month trial. Finish and pay here: {{link}}\n\nGreg\nMansfield Athletic Club',
    },
    sample: { first: 'Marcus', link: `${SITE_URL}/api/pay?r=sample` },
  },
  'referral-invite': {
    name: 'Referral invite (you send it by hand to new members)',
    placeholders: { first: 'First name', code: 'Their referral code', link: 'Their referral link' },
    required: ['code'],
    defaults: { subject: INVITE_OPTIONS[0].subject, text: INVITE_OPTIONS[0].text },
    options: INVITE_OPTIONS.map(o => ({ label: o.label, subject: o.subject, text: o.text })),
    sample: { first: 'Marcus', code: 'MAC-K7P2QX', link: `${SITE_URL}/join?ref=MAC-K7P2QX&utm_source=referral` },
    manual: true,
  },
  'referral-share': {
    name: 'Referral social post (Facebook and Instagram buttons)',
    placeholders: { first: 'First name', code: 'Their referral code', link: 'Their referral link' },
    required: ['link'],
    defaults: { subject: 'Social post', text: 'I just joined Mansfield Athletic Club in Mansfield, TX: competitive pickup and fitness for former athletes, ages 30 to 49. Weekend afternoon games, 75 minutes, no beginners. Use my code {{code}} and you get a free 1-month trial: {{link}}' },
    sample: { first: 'Marcus', code: 'MAC-K7P2QX', link: `${SITE_URL}/join?ref=MAC-K7P2QX&utm_source=referral` },
    manual: true,
  },
  welcome: {
    name: 'Welcome email (sent right after payment)',
    placeholders: { first: 'First name', deadline: 'Mile-proof deadline date' },
    required: [],
    defaults: { subject: welcomeDefault.subject, text: welcomeDefault.text },
    sample: { first: 'Marcus', deadline: 'December 19' },
  },
};

export const render = (template, vars) => String(template).replace(/\{\{(\w+)\}\}/g, (_, k) => (vars && vars[k] != null ? String(vars[k]) : ''));

// Simple on-brand HTML from the plain text: paragraphs, line breaks, clickable links.
export function toHtml(text) {
  const body = escapeHtml(text).split(/\n{2,}/).map(p => `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>').replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#D9A441">$1</a>')}</p>`).join('');
  return `<!doctype html><html><body style="margin:0;background:#08080A"><div style="max-width:560px;margin:0 auto;padding:28px 24px;background:#111114;color:#F4F4F6;font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.6">${body}<div style="border-top:1px solid #232329;margin-top:20px;padding-top:12px;font-size:11px;letter-spacing:2px;color:#D9A441">MANSFIELD ATHLETIC CLUB &bull; 76063</div></div></body></html>`;
}

export function cleanTemplate(key, input) {
  const t = TEMPLATES[key];
  if (!t) return { error: 'Unknown template.' };
  const subject = String(input?.subject ?? '').replace(/[\r\n]+/g, ' ').trim();
  const text = String(input?.text ?? '').replace(/\r\n/g, '\n').trim();
  if (!subject) return { error: 'Add a subject.' };
  if (!text) return { error: 'Add a message.' };
  if (subject.length > MAX_SUBJECT) return { error: `Subject is over ${MAX_SUBJECT} characters.` };
  if (text.length > MAX_BODY) return { error: `Message is over ${MAX_BODY} characters.` };
  const used = [...(subject + ' ' + text).matchAll(/\{\{(\w+)\}\}/g)].map(m => m[1]);
  const unknown = used.find(k => !(k in t.placeholders));
  if (unknown) return { error: `{{${unknown}}} is not available here. Use: ${Object.keys(t.placeholders).map(k => `{{${k}}}`).join(', ')}.` };
  const missing = t.required.find(k => !used.includes(k));
  if (missing) return { error: `Keep {{${missing}}} in the message, it is the link people need.` };
  return { subject, text };
}

// The saved version if there is one, otherwise the default. Never throws: a database hiccup falls back to the default.
export async function loadTemplate(sql, key) {
  const t = TEMPLATES[key];
  try {
    const row = sql ? (await sql`SELECT subject, body_text, updated_at FROM email_templates WHERE key = ${key}`)[0] : null;
    if (row) return { subject: row.subject, text: row.body_text, custom: true, updatedAt: row.updated_at };
  } catch { console.error('Template load failed'); }
  return { subject: t.defaults.subject, text: t.defaults.text, custom: false, updatedAt: null };
}
