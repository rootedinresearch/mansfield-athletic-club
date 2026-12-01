// Member Home data and the one-tap "I worked out today" log. Mounted by lib/account-api.mjs.
import { neon } from '@neondatabase/serverless';
import { currentMember } from './captain-api.mjs';
import { homeStats } from './home.mjs';
import { TZ } from './events-core.mjs';

const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const sqlc = () => neon(process.env.DATABASE_URL);
const todayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });

async function home(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  const sql = sqlc(), id = me.member_id, today = todayKey();
  const [days, next, logged] = await Promise.all([
    sql`SELECT DISTINCT d::text AS d FROM (
          SELECT (checked_in_at AT TIME ZONE 'America/Chicago')::date AS d FROM event_rsvps WHERE roster_signup_id = ${id} AND checked_in_at IS NOT NULL
          UNION ALL SELECT day AS d FROM member_workouts WHERE member_id = ${id}) x`,
    sql`SELECT e.id, e.sport, e.starts_at, e.location_name FROM event_rsvps r JOIN events e ON e.id = r.event_id
        WHERE r.roster_signup_id = ${id} AND e.status = 'approved' AND e.starts_at > now() ORDER BY e.starts_at LIMIT 1`,
    sql`SELECT 1 FROM member_workouts WHERE member_id = ${id} AND day = ${today}::date`,
  ]);
  return reply({ status: 'ok', stats: homeStats(days.map(r => r.d), today), next: next[0] || null, loggedToday: logged.length > 0 });
}

// Logs (or undoes) today's workout. One per day; checked-in pickups count on their own.
async function workoutLog(request) {
  const me = await currentMember(request);
  if (!me) return reply({ status: 'error', message: 'Please log in.' }, 401);
  let body = {}; try { body = JSON.parse(await request.text()); } catch { /* empty */ }
  const sql = sqlc(), today = todayKey();
  if (body.on === false) await sql`DELETE FROM member_workouts WHERE member_id = ${me.member_id} AND day = ${today}::date`;
  else await sql`INSERT INTO member_workouts (member_id, day) VALUES (${me.member_id}, ${today}::date) ON CONFLICT DO NOTHING`;
  return reply({ status: 'ok', loggedToday: body.on !== false });
}

export const homeRoutes = { home: ['GET', home], 'workout-log': ['POST', workoutLog] };
