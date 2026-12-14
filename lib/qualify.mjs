// Qualifying quiz: the ONE place to edit the desired customer profile.
// This club is for men over 30 with no upper age limit. The gender question sends everyone else to the waitlist. A man with a valid zip code qualifies;
// the other answers are recorded for reporting. Age over 30 is part of the target profile (PROFILE); it is recorded, not enforced, like the other answers.
export const PROFILE = {
  minAge: 30,
  maxAge: null, // no upper limit
};

// id must match the hidden input id="quiz_<id>" on /join. `options` (value -> label) marks a multiple-choice question;
// without it the question is Yes / No. `pass` lists the answers that fit the target profile.
export const QUIZ = [
  { id: 'gender', question: 'Select your gender.', options: { male: 'Male', female: 'Female' }, pass: ['male'] },
  { id: 'age', question: 'How old are you?', options: { '20s': '20s', '30s': '30s', '40s': '40s', '50s': '50s', '60s+': '60s or older' }, pass: ['30s', '40s', '50s', '60s+'] },
  { id: 'zip', question: 'What is your zip code?', type: 'zip', pass: null },
  { id: 'athlete', question: 'Did you play sports?', hint: '(High school, college, club or military)', pass: ['yes'] },
  { id: 'mile', question: 'Can you run a 13-minute mile?', pass: ['yes'] },
  { id: 'trial', question: 'Do you want a free trial before your membership begins?', pass: ['yes', 'no'] },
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

// A man with a valid zip code qualifies; everyone else is sent to the waitlist (women's and coed clubs). Every other answer is recorded, not enforced:
// `meetsProfile` / `reasons` let the owner report on who falls outside the target profile and tighten it later.
// Returns { answers, qualified, meetsProfile, reasons, age } using only known quiz ids and allowed values.
export function scoreQuiz(rawAnswers, dob, today = new Date()) {
  const answers = {};
  const reasons = [];
  for (const q of QUIZ) {
    const value = String(rawAnswers?.[q.id] ?? '').trim().toLowerCase();
    if (q.type === 'zip') { answers[q.id] = /^\d{5}$/.test(value) ? value : ''; continue; }
    const allowed = q.options ? Object.keys(q.options) : ['yes', 'no'];
    answers[q.id] = allowed.includes(value) ? value : '';
    if (!q.pass.includes(answers[q.id]) && !reasons.includes(q.id)) reasons.push(q.id);
  }
  const age = dob ? ageOn(dob, today) : null;
  if (age !== null && (age < PROFILE.minAge || (PROFILE.maxAge !== null && age > PROFILE.maxAge)) && !reasons.includes('age')) reasons.push('age');
  return { answers, qualified: answers.zip !== '' && answers.gender === 'male', meetsProfile: reasons.length === 0, reasons, age };
}

// Human-readable quiz answers for the owner's lead email: one line per question, in quiz order.
export function quizAnswerLines(answers = {}) {
  return QUIZ.map(q => {
    const v = answers[q.id] ?? '';
    const label = q.options ? (q.options[v] ?? '') : (v === 'yes' ? 'Yes' : v === 'no' ? 'No' : v);
    return `${q.question} ${label || 'not answered'}`;
  });
}
