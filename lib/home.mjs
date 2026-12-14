// Member Home stats. A "move" is a day on which the member was checked in at a pickup or logged a workout.
// Two a month on average is the club rule, so the monthly goal is 2. Weeks run Sunday to Saturday, matching the
// calendar. All keys are Chicago calendar days, 'YYYY-MM-DD'.
export const MONTH_GOAL = 2;

const toDate = k => { const [y, m, d] = k.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d, 12)); };
export const addDays = (k, n) => { const d = toDate(k); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const weekStartOf = k => addDays(k, -toDate(k).getUTCDay());

export function homeStats(days, todayKey) {
  const set = new Set((days || []).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= todayKey));
  const all = [...set];
  const inRange = (from, to) => all.filter(d => d >= from && d <= to).length;
  const ws = weekStartOf(todayKey);
  const week = inRange(ws, todayKey);
  const month = all.filter(d => d.slice(0, 7) === todayKey.slice(0, 7)).length;
  const year = all.filter(d => d.slice(0, 4) === todayKey.slice(0, 4)).length;
  // Streak: consecutive months that met the monthly goal. This month counts once it is met; until then the streak
  // is the run of completed months before it, so it does not drop to zero mid-month.
  const perMonth = {};
  for (const d of all) perMonth[d.slice(0, 7)] = (perMonth[d.slice(0, 7)] || 0) + 1;
  const prevMonth = m => { let [y, mo] = m.split('-').map(Number); mo--; if (!mo) { mo = 12; y--; } return y + '-' + String(mo).padStart(2, '0'); };
  const thisMonth = todayKey.slice(0, 7);
  let streak = 0, m = month >= MONTH_GOAL ? thisMonth : prevMonth(thisMonth);
  for (let i = 0; i < 240 && (perMonth[m] || 0) >= MONTH_GOAL; i++) { streak++; m = prevMonth(m); }
  return { week, month, year, allTime: all.length, monthGoal: MONTH_GOAL, streak };
}
