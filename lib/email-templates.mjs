// Owner-editable email templates. Plain text with {{placeholders}}; the HTML version is generated from the text.
// A saved template overrides the built-in default; deleting it ("Reset") brings the default back.
import { welcomeEmail, SITE_URL } from './welcome-email.mjs';

export const MAX_SUBJECT = 200, MAX_BODY = 5000;
const escapeHtml = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const welcomeDefault = welcomeEmail({ name: '{{first}}', deadline: '{{deadline}}' });


// The post a member shares on Facebook / Instagram / in a text. First person, from the member.
export const referralPost = ({ code, link }) => `I have a promo code for 10 friends to use to get 1 month free at Mansfield Athletic Club, competitive pickup for former athletes in Mansfield, TX. Use my code ${code}: ${link}`;

// Links that go in the invite email: the member's referral link, the /share page (message ready to post) and a Facebook share link.
export function inviteLinks({ origin = SITE_URL, code, first = '' }) {
  const link = `${origin}/join?ref=${encodeURIComponent(code)}&utm_source=referral`;
  const share = `${origin}/share?ref=${encodeURIComponent(code)}${first ? `&n=${encodeURIComponent(first)}` : ''}`;
  const fb = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}&quote=${encodeURIComponent(referralPost({ code, link }))}`;
  return { link, share, fb };
}

// Ten ready-made wordings for the manual "here is your code" email. {{first}}, {{code}}, {{link}}, {{share}}, {{fb}} are filled per member.
// [label](url) becomes a clickable link in the email, so no long URLs show.
const BASE_OPTIONS = [
  { label: '1. 10 free trials to share', subject: '{{first}}, you have 10 free trials to give your friends', text: 'Hi {{first}},\n\nYou are on the roster. Now help us fill it.\n\nYou have 10 free 1-month trials to hand out. Your code is {{code}}. Each friend who joins with it gets their first month free, and when all 10 have joined and paid, you get 3 months free.\n\n[Share your 10 free trials]({{link}})\n\nThink of the guys you would pick for your team. Send them the link.\n\nGreg\nMansfield Athletic Club' },
  { label: '2. Who else lost their roster?', subject: '{{first}}, who else lost their roster?', text: '{{first}},\n\nThe athlete is still inside. The roster is gone. You found your way back, and someone you know is still looking.\n\nYou have 10 free 1-month trials to give away. Your code is {{code}}.\n\n[Send him your free trial]({{link}})\n\nGreg' },
  { label: '3. Nap-time hook', subject: 'Put the kids down for a nap. Bring a friend.', text: 'Hi {{first}},\n\nIt is the one block of time that belongs to you. It is better with someone you trust beside you.\n\nYou have 10 free 1-month trials to share. Your code: {{code}}.\n\n[Share your free trials]({{link}})\n\nGreg\nMansfield Athletic Club' },
  { label: '4. The math', subject: '10 free trials to share = 3 months free for you', text: 'Hi {{first}},\n\nHere is the deal.\n\n- You have 10 free 1-month trials to share. Your code is {{code}}.\n- Each friend who joins with it gets their first month free.\n- When all 10 have joined and paid, you get 3 months free ($23.97 credit).\n\n[Share your 10 free trials]({{link}})\n\nGreg' },
  { label: '5. Challenge', subject: 'Can you fill 10 spots?', text: '{{first}},\n\nChallenge: fill 10 spots on the roster.\n\nYou have 10 free trials to give out. Your code is {{code}}. Hit 10 and you get 3 months on us.\n\n[Start sharing]({{link}})\n\nSend it to the guys you would pick for your team.\n\nGreg' },
  { label: '6. Short and blunt', subject: 'Your 10 free trials: {{code}}', text: '{{first}},\n\n10 free trials to give your friends. Code: {{code}}\n3 months free for you when all 10 are in.\n\n[Share them]({{link}})\n\nGreg' },
  { label: '7. Build your team', subject: 'Pick your team, {{first}}', text: 'Hi {{first}},\n\nYou already know who you would pick for a pickup game: the guy with good hands, the one who never quits, the friend who still talks about the old days.\n\nGive them a free month. You have 10 free trials. Your code is {{code}}.\n\n[Invite your team]({{link}})\n\nGreg\nMansfield Athletic Club' },
  { label: '8. Brotherhood', subject: 'Bring someone who gets it', text: 'Hi {{first}},\n\nThis club works because of the people in it: competitive, no fragile egos, glad to be there. If you know someone like that, bring him.\n\nYou have 10 free 1-month trials to share. Your code is {{code}}.\n\n[Share a free trial]({{link}})\n\nGreg' },
  { label: '9. Welcome and invite', subject: 'Welcome in. Your 10 free trials are inside.', text: 'Hi {{first}},\n\nWelcome to the club. Two things.\n\n1. Show up.\n2. Bring people. You have 10 free 1-month trials to share with friends (code {{code}}), and you get 3 months free when all 10 are in.\n\n[Share your free trials]({{link}})\n\nGreg\nMansfield Athletic Club' },
  { label: '10. Post it yourself', subject: 'Your 10 free trials, plus a post you can paste', text: 'Hi {{first}},\n\nYou have 10 free 1-month trials to share. Your code is {{code}}, and you get 3 months free when all 10 friends have joined and paid.\n\nThe easy way: [open your share page]({{link}}) and post to Facebook, text a friend, or send it to a group chat. Or paste this:\n\n"I have a promo code for 10 friends to use to get 1 month free at Mansfield Athletic Club. Use my code {{code}}: {{link}}"\n\nGreg' },
];

// Every wording ends the same way: one-tap sharing, a Captain recruiting button, then the signature.
const SHARE_AND_CAPTAIN = '\n\nShare your 10 free trials in one tap:\n[Share on Facebook]({{fb}})\n[Share on Instagram or text a friend]({{share}})\n\nWe are still looking for Captains to schedule games. Want to host?\n\n[Become a Captain](' + SITE_URL + '/portal)';
export const INVITE_OPTIONS = BASE_OPTIONS.map(o => ({ ...o, text: o.text.replace(/\n\nGreg(\nMansfield Athletic Club)?$/, SHARE_AND_CAPTAIN + '\n\nGreg$1') }));

// The lead email series (sent automatically once switched on in /admin Funnel). An unsubscribe line is added to every one.
const seriesT = (n, name, subject, text) => [`lead-series-${n}`, {
  name: `Lead series ${n} of 5: ${name}`, placeholders: { first: 'First name', link: 'Personal link straight to checkout', about: 'How it works page' },
  required: ['link'], defaults: { subject, text }, sample: { first: 'Marcus', link: `${SITE_URL}/api/pay?r=sample`, about: `${SITE_URL}/about` }, auto: true }];
const SERIES_TEMPLATES = Object.fromEntries([
  seriesT(1, 'finish signup (1 hour after the form)', 'Your spot on the Mansfield Athletic Club roster',
    'Hi {{first}},\n\nYou started joining Mansfield Athletic Club and have not finished. Every new member starts with a 30-day free trial.\n\n[Claim your spot]({{link}})\n\nGreg\nMansfield Athletic Club'),
  seriesT(2, 'what you are joining (day 2)', 'What you are joining, {{first}}',
    'Hi {{first}},\n\nMansfield Athletic Club is competitive pickup for former athletes in Mansfield,\u00a0TX. Real games, run by members. Days, times and locations are shared with members only.\n\n[See how it works]({{about}})\n\nReady when you are:\n\n[Finish joining]({{link}})\n\nGreg\nMansfield Athletic Club'),
  seriesT(3, 'pick your team (day 5)', 'Who would you pick for your team?',
    'Hi {{first}},\n\nPickup only works when people show up. Think about who you would want on your team: the guy with good hands, the one who never quits. Those are the people who join this club.\n\nYour spot is still open.\n\n[Finish joining]({{link}})\n\nGreg\nMansfield Athletic Club'),
  seriesT(4, 'still thinking (day 9)', 'Still thinking it over, {{first}}?',
    'Hi {{first}},\n\nIf something stopped you, reply to this email and tell me what it was. I read every reply.\n\nIf you are ready, your link still works:\n\n[Finish joining]({{link}})\n\nGreg\nMansfield Athletic Club'),
  seriesT(5, 'last note (day 14)', 'Last note from me',
    'Hi {{first}},\n\nThis is the last email in this series. Your link still works if you want your spot:\n\n[Finish joining]({{link}})\n\nAfter this I will leave you alone.\n\nGreg\nMansfield Athletic Club'),
]);

export const TEMPLATES = {
  ...SERIES_TEMPLATES,
  'lead-followup': {
    name: 'Lead follow-up (Email button on the Leads tab)',
    placeholders: { first: 'First name', link: 'Personal link straight to checkout' },
    required: ['link'],
    defaults: {
      subject: 'Your spot on the Mansfield Athletic Club roster',
      text: 'Hi {{first}},\n\nYou started joining Mansfield Athletic Club and have not finished. Every new member starts with a 30-day free trial.\n\n[Claim your spot]({{link}})\n\nGreg\nMansfield Athletic Club',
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
    defaults: { subject: 'Social post', text: 'I have a promo code for 10 friends to use to get 1 month free at Mansfield Athletic Club, competitive pickup for former athletes in Mansfield, TX. Use my code {{code}}: {{link}}' },
    sample: { first: 'Marcus', code: 'MAC-K7P2QX', link: `${SITE_URL}/join?ref=MAC-K7P2QX&utm_source=referral` },
    manual: true,
  },
  'captain-welcome': {
    name: 'New Captain welcome (you send it by hand)',
    placeholders: { first: 'First name', portal: 'Link to the member login' },
    required: ['portal'],
    defaults: {
      subject: 'You are a Club Captain, {{first}}',
      text: 'Hi {{first}},\n\nI made you a Club Captain at Mansfield Athletic Club. You can now schedule your own pickup games.\n\nHere is how it works:\n\n1. Log in to your member account: [Log in]({{portal}})\n2. Open Upcoming pickups and add a game: sport, map pin, day, time and notes.\n3. I approve it, then members get an alert with the open spots and tap "I\'m in."\n4. You check people in when they show up.\n\nYou pick the sport and the place. Games are members-only, so the location and time stay with the roster.\n\nQuestions? Reply to this email.\n\nGreg\nMansfield Athletic Club',
    },
    sample: { first: 'Marcus', portal: `${SITE_URL}/portal` },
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

// Links are written [label](https://...). Email HTML shows the label as a button-style hyperlink; plain text shows "label: url".
const MD_LINK = /\[([^\]\n]{1,80})\]\((https?:\/\/[^\s)]+)\)/g;
export const plainText = text => String(text).replace(MD_LINK, '$1: $2');
export const toPlain = plainText;

// Simple on-brand HTML from the plain text: paragraphs, line breaks, [label](url) links, and clickable bare links.
export function toHtml(text) {
  const link = (u, label) => `<a href="${u}" style="color:#D9A441">${label}</a>`;
  const button = (u, label) => `<a href="${u}" style="display:inline-block;background:#D9A441;color:#08080A;padding:12px 18px;text-decoration:none;font-weight:700;text-transform:uppercase">${label}</a>`;
  const body = escapeHtml(text).split(/\n{2,}/).map(p => {
    const only = /^\[([^\]\n]{1,80})\]\((https?:\/\/[^\s)]+)\)$/.exec(p.trim());
    if (only) return `<p style="margin:0 0 14px">${button(only[2], only[1])}</p>`;
    const html = p.replace(/\n/g, '<br>').replace(/\[([^\]\n]{1,80})\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/.+?)(?=&quot;|&#39;|\s|<|$)/g, (m, l, u, bare) => (bare ? link(bare, bare) : link(u, l)));
    return `<p style="margin:0 0 14px">${html}</p>`;
  }).join('');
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
