import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');

test('hero: the 30-day trial subline sits under the headline and above the main CTA', () => {
  const h1 = html.indexOf('</h1>'), sub = html.indexOf('30-day free trial, then $7.99/mo. Cancel anytime.'), cta = html.indexOf("trackCtaClick('Hero See If You Qualify')");
  assert.ok(h1 > 0 && sub > h1 && cta > sub, 'order is headline, subline, CTA');
  assert.match(html, /<p class="hero-subline [^"]*">30-day free trial, then \$7\.99\/mo\. Cancel anytime\.<\/p>/);
});

test('homepage never mentions the retired founding-member offer', () => {
  assert.ok(!/first 20|first month free|1 month free|free 1-month/i.test(html));
});

test('homepage FAQ pricing line states the 30-day trial for monthly memberships', () => {
  assert.match(html, /\$7\.99 per month or \$79\.99 per year[^<"]*Monthly memberships start with a 30-day free trial\./);
});
