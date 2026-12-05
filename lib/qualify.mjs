// Qualifying quiz: the ONE place to edit the desired customer profile.
// Defaults come from the live site copy: "Mansfield men in their 30s and 40s",
// "Former Athletes Only • Ages 30–49", sub-13:00 mile, 2 workouts/week.
export const PROFILE = {
  minAge: 30,
  maxAge: 49,
};

// id must match the <select id="quiz_<id>"> on the form; pass = the answer that qualifies.
export const QUIZ = [
  { id: 'man', question: 'This is a men\'s club. Are you a man?', pass: 'yes' },
  { id: 'age', question: 'Are you in your 30s or 40s (age 30 to 49)?', pass: 'yes' },
  { id: 'local', question: 'Do you live or work in or near Mansfield (76063)?', pass: 'yes' },
  { id: 'athlete', question: 'Did you play competitive sports (high school, college, club, or military)?', pass: 'yes' },
  { id: 'mile', question: 'Can you run one mile in under 13 minutes? Send proof after you join and we verify it with a Badass Badge on your profile.', pass: 'yes' },
  { id: 'commit', question: 'Can you get out and be active twice a week? (A pickup game counts.)', pass: 'yes' },
  { id: 'afford', question: 'Can you afford $7.99 per month to be a part of this community?', pass: 'yes' },
];

export function ageOn(dob, today = new Date()) {
  const [y, m, d] = dob.split('-').map(Number);
  let age = today.getUTCFullYear() - y;
  if (today.getUTCMonth() + 1 < m || (today.getUTCMonth() + 1 === m && today.getUTCDate() < d)) age -= 1;
  return age;
}

export function validDob(dob, today = new Date()) {
  if (typeof dob !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dob)) return false;
  const date = new Date(`${dob}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dob) return false;
  const age = ageOn(dob, today);
  return age >= 13 && age <= 110;
}

// Anyone who says they are a man qualifies. Every other answer (and the age window) is recorded, not enforced:
// `meetsProfile` / `reasons` let the owner report on who falls outside the target profile and tighten it later.
// Returns { answers, qualified, meetsProfile, reasons, age } using only known quiz ids.
export function scoreQuiz(rawAnswers, dob, today = new Date()) {
  const answers = {};
  const reasons = [];
  for (const q of QUIZ) {
    const value = String(rawAnswers?.[q.id] ?? '').toLowerCase();
    answers[q.id] = value === 'yes' || value === 'no' ? value : '';
    if (answers[q.id] !== q.pass) reasons.push(q.id);
  }
  const age = dob ? ageOn(dob, today) : null;
  if (age !== null && (age < PROFILE.minAge || age > PROFILE.maxAge)) reasons.push('age');
  return { answers, qualified: answers.man === 'yes', meetsProfile: reasons.length === 0, reasons, age };
}
