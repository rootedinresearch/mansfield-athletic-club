// Owner-only demo data: six pickup games spread over the coming week, all marked "[DEMO]" in the notes so they can be
// removed with one tap. Nothing here sends email. Locations and pins are approximate: edit before using publicly.
export const DEMO_MARK = '[DEMO] ';
const TZ = 'America/Chicago';

// Wall-clock time in America/Chicago -> ISO string (handles CST/CDT).
export function chicagoIso(y, m, d, h, mi) {
  let t = Date.UTC(y, m - 1, d, h, mi);
  for (let k = 0; k < 2; k++) {
    const part = new Intl.DateTimeFormat('en-US', { timeZone: TZ, timeZoneName: 'longOffset' }).formatToParts(new Date(t)).find(p => p.type === 'timeZoneName').value;
    const mm = /GMT([+-])(\d\d):(\d\d)/.exec(part);
    const off = mm ? (mm[1] === '-' ? -1 : 1) * (Number(mm[2]) * 60 + Number(mm[3])) : 0;
    t = Date.UTC(y, m - 1, d, h, mi) - off * 60000;
  }
  return new Date(t).toISOString();
}

const T = [
  { dow: 3, h: 18, mi: 30, sport: '3v3 basketball', place: 'Katherine Rose Memorial Park, Mansfield', lat: 32.5683, lng: -97.1394, cap: 6, subs: 2, note: 'Outdoor half court. Bring a light and a dark shirt.' },
  { dow: 4, h: 18, mi: 0, sport: 'Trail running', place: 'Katherine Rose Memorial Park trails', lat: 32.5683, lng: -97.1394, cap: 12, subs: null, note: 'About 4 miles at a conversational pace.' },
  { dow: 5, h: 18, mi: 45, sport: 'Ultimate frisbee', place: 'Mansfield Sports Complex fields', lat: 32.5798, lng: -97.1066, cap: 14, subs: 2, note: 'Bring a light and a dark shirt.' },
  { dow: 6, h: 14, mi: 30, sport: 'Weighted-vest ruck', place: 'Cedar Hill Ridge trailhead', lat: 32.5885, lng: -96.9561, cap: 10, subs: null, note: 'Flat and wooded, no mountains. 75 minutes with a 20 lb vest.' },
  { dow: 6, h: 16, mi: 0, sport: '4v4 sand volleyball', place: 'Mansfield sand volleyball courts', lat: 32.5632, lng: -97.1417, cap: 8, subs: 2, note: 'Rotating teams, games to 21.' },
  { dow: 0, h: 14, mi: 30, sport: 'Flag football', place: 'Mansfield Sports Complex fields', lat: 32.5798, lng: -97.1066, cap: 14, subs: 2, note: '75 minutes. Bring a mouthguard if you like.' },
];

export function demoEvents(now = new Date()) {
  const chi = new Date(now.toLocaleString('en-US', { timeZone: TZ }));
  return T.map(t => {
    for (let add = 0; add < 8; add++) {
      const d = new Date(chi.getFullYear(), chi.getMonth(), chi.getDate() + add);
      if (d.getDay() !== t.dow) continue;
      const iso = chicagoIso(d.getFullYear(), d.getMonth() + 1, d.getDate(), t.h, t.mi);
      if (new Date(iso).getTime() < now.getTime() + 60 * 60000) continue;
      return { sport: t.sport, startsAt: iso, locationName: t.place, lat: t.lat, lng: t.lng, notes: DEMO_MARK + t.note, capacity: t.cap, subSpots: t.subs };
    }
  }).filter(Boolean);
}

export async function loadDemoEvents(sql, accountId, now = new Date()) {
  await removeDemoEvents(sql);
  const list = demoEvents(now);
  for (const v of list) {
    await sql`INSERT INTO events (created_by_account_id, sport, starts_at, location_name, lat, lng, notes, capacity, sub_spots, status, review_token_hash, approved_at)
      VALUES (${accountId}, ${v.sport}, ${v.startsAt}, ${v.locationName}, ${v.lat}, ${v.lng}, ${v.notes}, ${v.capacity}, ${v.subSpots}, 'approved', ${'demo-' + Math.random().toString(36).slice(2)}, now())`;
  }
  return list.length;
}

export async function removeDemoEvents(sql) {
  const ids = await sql`SELECT id FROM events WHERE notes LIKE ${DEMO_MARK + '%'}`;
  for (const r of ids) {
    await sql`DELETE FROM event_rsvps WHERE event_id = ${r.id}`;
    await sql`DELETE FROM events WHERE id = ${r.id}`;
  }
  return ids.length;
}
