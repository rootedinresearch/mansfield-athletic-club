// Qualifying quiz: the ONE place to edit the desired customer profile.
// Defaults come from the live site copy: "Mansfield men over 30 years old",
// "Former Athletes Only • over 30 years old", sub-13:00 mile, 2 workouts/week.
export const PROFILE = {
  minAge: 30,
  maxAge: null, // no upper limit
};

// id must match the hidden input id="quiz_<id>" on /join. `options` (value -> label) marks a multiple-choice question;
// without it the question is Yes / No. `pass` lists the answers that fit the target profile.
export const QUIZ = [
  { id: 'gender', question: 'Are you male or female?', options: { male: 'Male', female: 'Female' }, pass: ['male'] },
  { id: 'age', question: 'How old are you?', options: { '20s': '20s', '30s': '30s', '40s': '40s', '50s': '50s', '60s': '60s', '70s': '70s', '80s': '80s' }, pass: ['30s', '40s', '50s', '60s', '70s', '80s'] },
  { id: 'local', question: 'Do you live or work in or near Mansfield (76063)?', pass: ['yes'] },
  { id: 'athlete', question: 'Did you play competitive sports (high school, college, club, or military)?', pass: ['yes'] },
  { id: 'mile', question: 'Can you run one mile in under 13 minutes? Send proof after you join and we verify it with a Badass Badge on your profile.', pass: ['yes'] },
  { id: 'commit', question: 'Can you participate in a pickup game once a month or more, on average?', pass: ['yes'] },
  { id: 'afford', question: 'Can you afford $7.99 per month to be a part of this community? (Your first month is free, automatically, if you are one of the first 20 founding members.)', pass: ['yes'] },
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

// Anyone who answers Male qualifies. Every other answer (and the age window) is recorded, not enforced:
// `meetsProfile` / `reasons` let the owner report on who falls outside the target profile and tighten it later.
// Returns { answers, qualified, meetsProfile, reasons, age } using only known quiz ids and allowed values.
export function scoreQuiz(rawAnswers, dob, today = new Date()) {
  const answers = {};
  const reasons = [];
  for (const q of QUIZ) {
    const value = String(rawAnswers?.[q.id] ?? '').toLowerCase();
    const allowed = q.options ? Object.keys(q.options) : ['yes', 'no'];
    answers[q.id] = allowed.includes(value) ? value : '';
    if (!q.pass.includes(answers[q.id]) && !reasons.includes(q.id)) reasons.push(q.id);
  }
  const age = dob ? ageOn(dob, today) : null;
  if (age !== null && (age < PROFILE.minAge || (PROFILE.maxAge !== null && age > PROFILE.maxAge)) && !reasons.includes('age')) reasons.push('age');
  return { answers, qualified: answers.gender === 'male', meetsProfile: reasons.length === 0, reasons, age };
}
