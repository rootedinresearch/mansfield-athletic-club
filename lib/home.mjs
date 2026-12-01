// Member Home stats. A "move" is a day on which the member was checked in at a pickup or logged a workout.
// Two a week is the club rule, so the weekly goal is 2 and the monthly goal is 8. Weeks run Sunday to Saturday,
// matching the calendar. All keys are Chicago calendar days, 'YYYY-MM-DD'.
export const WEEK_GOAL = 2;
export const MONTH_GOAL = 8;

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
  // Streak: consecutive weeks that met the weekly goal. This week counts once it is met; until then the streak
  // is the run of completed weeks before it, so it does not drop to zero mid-week.
  let streak = 0, w = week >= WEEK_GOAL ? ws : addDays(ws, -7);
  for (let i = 0; i < 520 && inRange(w, addDays(w, 6)) >= WEEK_GOAL; i++) { streak++; w = addDays(w, -7); }
  return { week, month, year, allTime: all.length, weekGoal: WEEK_GOAL, monthGoal: MONTH_GOAL, streak };
}
