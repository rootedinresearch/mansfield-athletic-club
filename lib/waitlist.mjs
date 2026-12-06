// Waitlist for clubs that do not exist yet: coed, women's, and men's clubs in other zip codes.
export const INTERESTS = {
  coed: 'Coed club',
  womens: "Women's club",
  'mens-other-area': "Men's club in my area (zip not listed)",
};

export function cleanWaitlist(input) {
  const name = String(input?.name ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
  const email = String(input?.email ?? '').trim().toLowerCase();
  const zip = String(input?.zip ?? '').trim();
  const interest = String(input?.interest ?? '').trim();
  const note = String(input?.note ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!name) return { error: 'Add your first name.' };
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 160) return { error: 'Enter a valid email.' };
  if (!Object.hasOwn(INTERESTS, interest)) return { error: 'Pick which club you want.' };
  // The zip code only matters for a men's club outside Mansfield; for coed and women's clubs it is optional.
  if (interest === 'mens-other-area' ? !/^\d{5}$/.test(zip) : zip !== '' && !/^\d{5}$/.test(zip)) return { error: interest === 'mens-other-area' ? 'Enter your 5-digit zip code so we know which area to open in.' : 'Enter a 5-digit zip code, or leave it blank.' };
  return { name, email, zip, interest, note };
}

// Count by interest and by zip for the owner view.
export function summarize(rows) {
  const byInterest = {}, byZip = {};
  for (const r of rows) {
    byInterest[r.interest] = (byInterest[r.interest] || 0) + 1;
    if (r.zip) byZip[r.zip] = (byZip[r.zip] || 0) + 1;
  }
  const topZips = Object.entries(byZip).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 10).map(([zip, n]) => ({ zip, n }));
  return { total: rows.length, byInterest, topZips };
}
