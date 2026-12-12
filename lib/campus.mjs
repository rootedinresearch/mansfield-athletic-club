// Campus Pickup Series: one siloed community page per college campus, all feeding one roster table.
// To add a campus: add it to CAMPUSES, add a theme block in assets/campus.css, copy campus-arlington.html
// and add a rewrite in vercel.json (full steps in docs/campus-series.md).
// No school names, marks or logos anywhere: campuses are named by city, themed by color only.
export const CAMPUSES = {
  arlington: { name: 'Arlington Campus Pickup', city: 'Arlington, TX' },
};
export const OTHER = 'other'; // "bring it to my campus" requests from the series hub

export const SPORTS = {
  basketball: 'Basketball',
  'sand-volleyball': 'Sand volleyball',
  'ultimate-frisbee': 'Ultimate frisbee',
  softball: 'Softball',
  'flag-football': 'Flag football',
  soccer: 'Soccer',
  pickleball: 'Pickleball',
  spikeball: 'Spikeball',
  'wiffle-ball': 'Wiffle ball',
  'disc-golf': 'Disc golf',
  running: 'Running',
  'hill-sprints': 'Hill sprints',
  cycling: 'Mountain biking / cycling',
  rucks: 'Weighted vest rucks',
  'strava-challenges': 'Strava segment challenges',
};

export const ROLES = {
  student: 'Current student',
  grad: 'Graduate student',
  alum: 'Alum',
  staff: 'Faculty or staff',
  other: 'Nearby, not affiliated',
};

const clean = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

export function cleanCampus(input) {
  const campus = clean(input?.campus, 40);
  const isOther = campus === OTHER;
  if (!isOther && !Object.hasOwn(CAMPUSES, campus)) return { error: 'Pick a campus.' };
  const name = clean(input?.name, 80);
  const email = String(input?.email ?? '').trim().toLowerCase();
  const role = clean(input?.role, 20);
  const note = clean(input?.note, 200);
  const campusName = isOther ? clean(input?.campusName, 80) : '';
  const sports = [...new Set((Array.isArray(input?.sports) ? input.sports : []).map(s => clean(s, 40)).filter(s => Object.hasOwn(SPORTS, s)))];
  if (!name) return { error: 'Add your first name.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) return { error: 'Enter a valid email.' };
  if (isOther && campusName.length < 2) return { error: 'Tell us which campus.' };
  if (!isOther && !Object.hasOwn(ROLES, role)) return { error: 'Pick how you are connected to the campus.' };
  if (input?.over18 !== true) return { error: 'You must be 18 or older.' };
  const campusKey = isOther ? `${OTHER}:${campusName.toLowerCase()}` : campus;
  return { campus, campusKey, campusName, name, email, role: isOther ? '' : role, sports, note };
}

// Counts for the owner dashboard: per campus (and per requested campus) and per sport.
export function summarize(rows) {
  const byCampus = {}, bySport = {};
  for (const r of rows) {
    const label = r.campus === OTHER ? `Request: ${r.campus_name || r.campusName || 'unnamed'}` : (CAMPUSES[r.campus]?.name || r.campus);
    byCampus[label] = (byCampus[label] || 0) + 1;
    for (const s of String(r.sports || '').split(',').filter(Boolean)) bySport[s] = (bySport[s] || 0) + 1;
  }
  const topSports = Object.entries(bySport).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([sport, n]) => ({ sport, label: SPORTS[sport] || sport, n }));
  return { total: rows.length, byCampus, topSports };
}
