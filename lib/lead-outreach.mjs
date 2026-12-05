// Owner outreach to leads (people who filled the join form but have not paid).
// Pure helpers; the routes in admin-api.mjs do the sending and the logging.
export const MAX_SUBJECT = 200, MAX_BODY = 5000, RESEND_SECONDS = 60;

export function defaultLeadEmail({ name, origin }) {
  const first = (name || '').trim().split(/\s+/)[0] || 'there';
  return {
    subject: 'Your spot on the Mansfield Athletic Club roster',
    text: `Hi ${first},\n\nYou started joining Mansfield Athletic Club and have not finished. The first 20 on the roster get their first month free. Finish here: ${origin}/join\n\nGreg\nMansfield Athletic Club`,
  };
}

export function cleanLeadEmail(input) {
  const subject = String(input?.subject ?? '').replace(/[\r\n]+/g, ' ').trim();
  const text = String(input?.text ?? '').replace(/\r\n/g, '\n').trim();
  if (!subject) return { error: 'Add a subject.' };
  if (!text) return { error: 'Add a message.' };
  if (subject.length > MAX_SUBJECT) return { error: `Subject is over ${MAX_SUBJECT} characters.` };
  if (text.length > MAX_BODY) return { error: `Message is over ${MAX_BODY} characters.` };
  return { subject, text };
}
