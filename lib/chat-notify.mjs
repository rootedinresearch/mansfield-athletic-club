// Emails for the game group chat, sent from the club AgentMail inbox through lib/mailer.mjs.
// Immediate: @mentions, replies to you, and Captain or admin posts. Digest: unread posts from others, at most once per
// DIGEST_MINUTES per game per member. Never the author, never a muted game. Every email links through the magic-link login.
import { formatWhen, shortName } from './events-core.mjs';
import { issueToken } from './captain-accounts.mjs';
import { sendMail, siteUrl } from './mailer.mjs';
import { DIGEST_MINUTES, escapeHtml as esc, immediateReason } from './chat-core.mjs';

export const CHAT_LINK_MINUTES = 12 * 60;
const REASON_LINE = { mention: 'mentioned you', reply: 'replied to you', staff: 'posted' };

async function chatLink(sql, accountId, eventId, env) {
  const base = siteUrl(env);
  if (!accountId) return `${base}/portal#g-${eventId}-chat`;
  const token = await issueToken(sql, accountId, 'magic_login', CHAT_LINK_MINUTES);
  return `${base}/portal?token=${token}&mode=magic#g-${eventId}-chat`;
}

const shell = (inner, link, cta) => `<div style="background:#08080A;padding:24px;font-family:Arial,sans-serif;color:#F4F4F6"><div style="max-width:560px;margin:auto;background:#111114;border:1px solid #232329;padding:24px">
<div style="color:#D9A441;letter-spacing:2px;font-size:12px;text-transform:uppercase">Mansfield Athletic Club</div>${inner}
<p style="margin:22px 0 0"><a href="${esc(link)}" style="display:inline-block;background:#D9A441;color:#08080A;padding:12px 20px;text-decoration:none;font-weight:700;text-transform:uppercase">${esc(cta)}</a></p>
<p style="color:#9A9AA3;font-size:12px;line-height:1.5;margin:14px 0 0">The button logs you in and opens the group chat. It works once and expires in 12 hours. Change or mute these emails with the bell in the chat.</p></div></div>`;

// Pure: one immediate email. `from` is the author's display name.
export function chatEmail({ game, from, body, reason, link, first }) {
  const when = formatWhen(game.starts_at);
  const subject = `${from} ${REASON_LINE[reason] || 'posted'} in ${game.sport} chat`;
  const text = [`${first},`, '', `${from} ${REASON_LINE[reason] || 'posted'} in the group chat for ${game.sport}, ${when}:`, '', `"${body}"`, '', `Open the chat (logs you in): ${link}`].join('\n');
  const html = shell(`<h2 style="margin:12px 0 4px;text-transform:uppercase">${esc(from)} ${esc(REASON_LINE[reason] || 'posted')}</h2>
<p style="margin:0 0 12px;color:#C9C9D1;font-size:14px">${esc(game.sport)} &middot; ${esc(when)}</p>
<div style="border-left:3px solid #D9A441;background:#1C1C21;padding:10px 14px;font-size:15px;line-height:1.5;white-space:pre-wrap">${esc(body)}</div>`, link, 'Open the chat');
  return { subject, text, html };
}

// Pure: digest of unread posts. `items` = [{ from, body }].
export function digestEmail({ game, items, link, first }) {
  const when = formatWhen(game.starts_at);
  const n = items.length;
  const subject = `${n} new ${n === 1 ? 'message' : 'messages'} in ${game.sport} chat`;
  const text = [`${first},`, '', `${n} unread ${n === 1 ? 'message' : 'messages'} in the group chat for ${game.sport}, ${when}:`, '', ...items.map(i => `${i.from}: ${i.body}`), '', `Open the chat (logs you in): ${link}`].join('\n');
  const html = shell(`<h2 style="margin:12px 0 4px;text-transform:uppercase">${n} new ${n === 1 ? 'message' : 'messages'}</h2>
<p style="margin:0 0 12px;color:#C9C9D1;font-size:14px">${esc(game.sport)} &middot; ${esc(when)}</p>
${items.map(i => `<div style="background:#1C1C21;padding:10px 14px;margin:0 0 8px;font-size:14px;line-height:1.5"><b style="color:#D9A441">${esc(i.from)}</b><br><span style="white-space:pre-wrap">${esc(i.body)}</span></div>`).join('')}`, link, 'Open the chat');
  return { subject, text, html };
}

// After a post: email whoever should hear about it right away. Never throws, so a failed email cannot fail a post.
export async function notifyPost(sql, { game, msg, authorId, authorName, authorIsStaff }, env = process.env, fetchImpl = fetch) {
  try {
    const rows = await sql`SELECT s.id AS member_id, s.full_name, s.email, coalesce(p.mode, 'all') AS mode, a.id AS account_id
      FROM (SELECT roster_signup_id AS member_id FROM event_rsvps WHERE event_id = ${game.id}
            UNION SELECT ${game.captain_member_id ?? null}::bigint) x
      JOIN roster_signups s ON s.id = x.member_id AND s.payment_status = 'paid'
      LEFT JOIN game_chat_prefs p ON p.event_id = ${game.id} AND p.member_id = s.id
      LEFT JOIN captain_accounts a ON a.roster_signup_id = s.id
      WHERE s.id <> ${authorId}`;
    let sent = 0;
    await Promise.all(rows.map(async to => {
      const reason = immediateReason({ msg, to, authorId, authorIsStaff });
      if (!reason) return;
      try {
        const link = await chatLink(sql, to.account_id, game.id, env);
        const mail = chatEmail({ game, from: shortName(authorName), body: msg.body, reason, link, first: String(to.full_name || 'Athlete').split(' ')[0] });
        const r = await sendMail({ to: to.email, ...mail, labels: ['game-chat', reason] }, env, fetchImpl);
        if (r.sent) {
          sent++;
          // Covered by this email, so the digest should not repeat it.
          await sql`INSERT INTO game_chat_prefs (event_id, member_id, mode, emailed_at) VALUES (${game.id}, ${to.member_id}, ${to.mode}, now())
            ON CONFLICT (event_id, member_id) DO UPDATE SET emailed_at = now()`;
        }
      } catch { console.error('Chat email failed'); }
    }));
    return sent;
  } catch { console.error('Chat notify failed'); return 0; }
}

// Run every few minutes (same pinger as the host reminders) and by the daily cron as a backstop.
// A member in 'all' mode who holds a spot gets one digest per game per DIGEST_MINUTES, covering posts from others they have not read
// and that no earlier chat email covered. The send is claimed first, so overlapping runs cannot double-send; a failed send restores the claim.
export async function runChatDigests(sql, env = process.env, fetchImpl = fetch) {
  const due = await sql`SELECT r.event_id, s.id AS member_id, s.full_name, s.email, a.id AS account_id, e.sport, e.starts_at, p.emailed_at,
      greatest(coalesce(cr.last_read_at, r.created_at), r.created_at, coalesce(p.emailed_at, r.created_at), now() - interval '1 day') AS since
    FROM event_rsvps r
    JOIN events e ON e.id = r.event_id AND e.status = 'approved' AND e.starts_at > now() - interval '3 days'
    JOIN roster_signups s ON s.id = r.roster_signup_id AND s.payment_status = 'paid'
    LEFT JOIN captain_accounts a ON a.roster_signup_id = s.id
    LEFT JOIN game_chat_prefs p ON p.event_id = r.event_id AND p.member_id = s.id
    LEFT JOIN game_chat_reads cr ON cr.event_id = r.event_id AND cr.member_id = s.id
    WHERE coalesce(p.mode, 'all') = 'all' AND (p.emailed_at IS NULL OR p.emailed_at < now() - (${DIGEST_MINUTES} || ' minutes')::interval)
      AND EXISTS (SELECT 1 FROM game_messages m WHERE m.event_id = r.event_id AND m.kind = 'user' AND m.deleted_at IS NULL AND m.author_id <> s.id
        AND m.created_at > greatest(coalesce(cr.last_read_at, r.created_at), r.created_at, coalesce(p.emailed_at, r.created_at), now() - interval '1 day'))
    LIMIT 200`;
  let sent = 0;
  for (const d of due) {
    const claimed = await sql`INSERT INTO game_chat_prefs (event_id, member_id, mode, emailed_at) VALUES (${d.event_id}, ${d.member_id}, 'all', now())
      ON CONFLICT (event_id, member_id) DO UPDATE SET emailed_at = now()
      WHERE game_chat_prefs.mode = 'all' AND (game_chat_prefs.emailed_at IS NULL OR game_chat_prefs.emailed_at < now() - (${DIGEST_MINUTES} || ' minutes')::interval)
      RETURNING member_id`;
    if (!claimed[0]) continue;
    let ok = false;
    try {
      const msgs = await sql`SELECT a.full_name AS from_name, m.body FROM game_messages m JOIN roster_signups a ON a.id = m.author_id
        WHERE m.event_id = ${d.event_id} AND m.kind = 'user' AND m.deleted_at IS NULL AND m.author_id <> ${d.member_id} AND m.created_at > ${d.since}::timestamptz
        ORDER BY m.id DESC LIMIT 10`;
      if (msgs.length) {
        const items = msgs.reverse().map(m => ({ from: shortName(m.from_name), body: String(m.body).slice(0, 300) }));
        const link = await chatLink(sql, d.account_id, d.event_id, env);
        const mail = digestEmail({ game: d, items, link, first: String(d.full_name || 'Athlete').split(' ')[0] });
        ok = Boolean((await sendMail({ to: d.email, ...mail, labels: ['game-chat', 'digest'] }, env, fetchImpl)).sent);
      }
    } catch { console.error('Chat digest failed'); }
    if (ok) sent++;
    else await sql`UPDATE game_chat_prefs SET emailed_at = ${d.emailed_at ?? null}::timestamptz WHERE event_id = ${d.event_id} AND member_id = ${d.member_id}`;
  }
  return sent;
}
