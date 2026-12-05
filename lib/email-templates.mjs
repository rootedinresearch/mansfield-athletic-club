// Owner-editable email templates. Plain text with {{placeholders}}; the HTML version is generated from the text.
// A saved template overrides the built-in default; deleting it ("Reset") brings the default back.
import { welcomeEmail, SITE_URL } from './welcome-email.mjs';

export const MAX_SUBJECT = 200, MAX_BODY = 5000;
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const welcomeDefault = welcomeEmail({ name: '{{first}}', deadline: '{{deadline}}' });


// The post a member shares on Facebook / Instagram / in a text. First person, from the member.
export const referralPost = ({ code, link }) => `I just joined Mansfield Athletic Club in Mansfield, TX: competitive pickup and fitness for former athletes, ages 30 to 49. Weekend afternoon games, 75 minutes, no beginners. I have 10 free 1-month trials to give to friends. Use my code ${code} and yours is on me: ${link}`;

// Links that go in the invite email: the member's referral link, the /share page (message ready to post) and a Facebook share link.
export function inviteLinks({ origin = SITE_URL, code, first = '' }) {
  const link = `${origin}/join?ref=${encodeURIComponent(code)}&utm_source=referral`;
  const share = `${origin}/share?ref=${encodeURIComponent(code)}${first ? `&n=${encodeURIComponent(first)}` : ''}`;
  const fb = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}&quote=${encodeURIComponent(referralPost({ code, link }))}`;
  return { link, share, fb };
}

// Ten ready-made wordings for the manual "here is your code" email. {{first}}, {{code}}, {{link}}, {{share}}, {{fb}} are filled per member.
// [label](url) becomes a clickable link in the email, so no long URLs show.
const FOOT = '\n\nWe are still looking for Captains to schedule games. Want to host?\n\n[Become a Captain](' + SITE_URL + '/portal)\n\nShare your 10 free trials in one tap:\n[Share on Facebook]({{fb}})\n[Share on Instagram]({{share}})\n[Send it to a friend]({{link}})\n\nGreg\nMansfield Athletic Club';
export const INVITE_OPTIONS = [
  { label: '1. Straight and simple', subject: 'You have 10 free trials to give away', text: 'Hi {{first}},\n\nYou are on the roster. Now help build it.\n\nYou have 10 free 1-month trials to give to friends. Your code is {{code}}. Each friend who joins with it starts with a free month, and when all 10 have joined and paid, you get 3 months free.\n\nKnow a guy who played and lost his roster? A sub-10:00 mile is the only gate.' + FOOT },
  { label: '2. The athlete is still inside', subject: '{{first}}, who else lost their roster?', text: '{{first}},\n\nThe athlete is still inside. The roster is gone. You found your way back. Someone you know is still looking.\n\nYou have 10 free 1-month trials to hand out. Your code is {{code}}. Give them to the guys you would pick for your team.' + FOOT },
  { label: '3. Nap-time hook', subject: 'Put the kids down for a nap. Bring a friend.', text: 'Hi {{first}},\n\nWeekend afternoons, 75 minutes, and it is the one hour a week that belongs to you. It is better with someone you trust beside you.\n\nYour code {{code}} gives 10 friends a free 1-month trial.' + FOOT },
  { label: '4. The math', subject: '10 free trials to share. 3 months free for you.', text: 'Hi {{first}},\n\nHere is the deal.\n\n- You have 10 free 1-month trials to give away.\n- Your code is {{code}}.\n- When all 10 friends have joined and paid, you get 3 months free ($23.97 credit).' + FOOT },
  { label: '5. Challenge', subject: 'Can you fill 10 spots on the roster?', text: '{{first}},\n\nChallenge: fill 10 spots on the roster.\n\nYou have 10 free 1-month trials to give away. Your code is {{code}}. Hit 10 and you get 3 months on us.\n\nNo hand-holding. Send it to the guys you would pick for your team.' + FOOT },
  { label: '6. Short and blunt', subject: 'Your 10 free trials: {{code}}', text: '{{first}},\n\nYour code: {{code}}\n10 free 1-month trials for friends. 3 months free for you when all 10 are in.' + FOOT },
  { label: '7. Build your team', subject: 'Pick your team, {{first}}', text: 'Hi {{first}},\n\nYou already know who you would pick for a pickup game: the guy with the good hands, the one who never quits, the friend who still talks about the old days.\n\nYou have 10 free 1-month trials to give them. Your code: {{code}}.' + FOOT },
  { label: '8. Brotherhood', subject: 'Bring someone who gets it', text: 'Hi {{first}},\n\nThis club works because of the people in it: competitive, no fragile egos, glad to be there. If you know someone like that, bring him.\n\nYour code is {{code}}. It is good for 10 free 1-month trials, one for each friend you bring.' + FOOT },
  { label: '9. Welcome and invite', subject: 'Welcome in. 10 free trials to share.', text: 'Hi {{first}},\n\nWelcome to the club. Two things.\n\n1. Show up. Weekend afternoons, 75 minutes.\n2. Build the roster. Your code {{code}} gives up to 10 friends a free 1-month trial, and gets you 3 months free when all 10 have joined and paid.' + FOOT },
  { label: '10. Post it yourself', subject: 'Your 10 free trials, plus a post you can use', text: 'Hi {{first}},\n\nYour code is {{code}}. You have 10 free 1-month trials to give your friends, and you get 3 months free when all 10 have joined and paid.\n\nThe easy way: tap Share on Facebook or Instagram below. Your message is already written in your voice. Edit it if you like and post it, or send it to a group chat.' + FOOT },
];

export const TEMPLATES = {
  'lead-followup': {
    name: 'Lead follow-up (Email button on the Leads tab)',
    placeholders: { first: 'First name', link: 'Personal link straight to checkout' },
    required: ['link'],
    defaults: {
      subject: 'Your spot on the Mansfield Athletic Club roster',
      text: 'Hi {{first}},\n\nYou started joining Mansfield Athletic Club and have not finished. The first 20 on the roster get a free 1-month trial.\n\n[Claim your spot]({{link}})\n\nGreg\nMansfield Athletic Club',
    },
    sample: { first: 'Marcus', link: `${SITE_URL}/api/pay?r=sample` },
  },
  'referral-invite': {
    name: 'Referral invite (you send it by hand to new members)',
    placeholders: { first: 'First name', code: 'Their referral code', link: 'Their referral link', share: 'Their share page (message ready to post)', fb: 'Facebook share link' },
    required: ['code'],
    defaults: { subject: INVITE_OPTIONS[0].subject, text: INVITE_OPTIONS[0].text },
    options: INVITE_OPTIONS.map(o => ({ label: o.label, subject: o.subject, text: o.text })),
    sample: { first: 'Marcus', code: 'MAC-K7P2QX', ...inviteLinks({ code: 'MAC-K7P2QX', first: 'Marcus' }) },
    manual: true,
  },
  'referral-share': {
    name: 'Referral social post (Facebook and Instagram buttons)',
    placeholders: { first: 'First name', code: 'Their referral code', link: 'Their referral link' },
    required: ['link'],
    defaults: { subject: 'Social post', text: referralPost({ code: '{{code}}', link: '{{link}}' }) },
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

// [label](https://...) -> "label: https://..." for plain-text copies.
export const toPlain = text => String(text).replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '$1: $2');

// Simple on-brand HTML from the plain text: paragraphs, line breaks, [label](url) links and bare URLs as clickable links.
export function toHtml(text) {
  const link = (href, label) => `<a href="${href}" style="color:#D9A441;font-weight:bold">${label}</a>`;
  const button = (href, label) => `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 18px"><tr><td style="background:#D9A441;border-radius:2px"><a href="${href}" style="display:inline-block;padding:14px 26px;color:#08080A;font-family:Arial,Helvetica,sans-serif;font-size:14px;font-weight:bold;letter-spacing:2px;text-transform:uppercase;text-decoration:none">${label}</a></td></tr></table>`;
  const body = escapeHtml(text).split(/\n{2,}/).map(p => { const only = p.trim().match(/^\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)$/); return only ? button(only[2], only[1]) : `<p style="margin:0 0 14px">${p.replace(/\n/g, '<br>').replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(https?:\/\/[^\s<]+)/g, (m, label, href, bare) => bare ? link(bare, bare) : link(href, label))}</p>`; }).join('');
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
