import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

// SEO standard (docs/template/SEO-STANDARD.md): every public page in the sitemap needs a unique title and
// description, a canonical URL, Open Graph tags and valid JSON-LD; robots.txt and llms.txt must exist.
const BASE = 'https://mansfield-athletic-club.vercel.app';
const PAGES = { '/': 'index', '/join': 'join', '/about': 'about', '/contact': 'contact', '/pickup-games-mansfield-tx': 'pickup-games-mansfield-tx', '/campus': 'campus', '/campus/arlington': 'campus/arlington', '/campus/terms': 'campus/terms' };
const read = f => readFile(new URL(`../${f}`, import.meta.url), 'utf8');

test('every public page has unique title/description, canonical, Open Graph and valid JSON-LD', async () => {
  const titles = new Set(), descs = new Set();
  for (const [path, file] of Object.entries(PAGES)) {
    const html = await read(`${file}.html`);
    const title = html.match(/<title>(.*?)<\/title>/s)?.[1];
    const desc = html.match(/<meta name="description" content="(.*?)">/)?.[1];
    assert.ok(title && title.length >= 30 && title.length <= 60, `${file} title length ${title?.length}`);
    assert.ok(desc && desc.length >= 120 && desc.length <= 160, `${file} description length ${desc?.length}`);
    assert.ok(!titles.has(title) && !descs.has(desc), `${file} title/description must be unique`);
    titles.add(title); descs.add(desc);
    const url = BASE + (path === '/' ? '/' : path);
    assert.ok(html.includes(`<link rel="canonical" href="${url}">`), `${file} canonical`);
    for (const p of ['og:title', 'og:description', 'og:url', 'og:image']) assert.ok(html.includes(`property="${p}"`), `${file} ${p}`);
    assert.doesNotMatch(html, /noindex/i, `${file} must not be noindex`);
    for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) JSON.parse(m[1]);
  }
});

test('home page JSON-LD carries club, offers and the FAQ shown on the page', async () => {
  const html = await read('index.html');
  const ld = JSON.parse(html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1]);
  const club = ld['@graph'].find(n => n['@type'] === 'SportsOrganization');
  assert.deepEqual(club.makesOffer.map(o => o.price), ['7.99', '79.99']);
  const faq = ld['@graph'].find(n => n['@type'] === 'FAQPage');
  for (const q of faq.mainEntity) assert.ok(html.includes(q.name.replace(/&/g, '&amp;')), `FAQ question visible on page: ${q.name}`);
});

test('robots.txt, sitemap.xml and llms.txt are consistent', async () => {
  const robots = await read('robots.txt'), sitemap = await read('sitemap.xml'), llms = await read('llms.txt');
  for (const bot of ['Googlebot', 'Bingbot', 'OAI-SearchBot', 'GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) assert.match(robots, new RegExp(`User-agent: ${bot}`));
  assert.equal((robots.match(/Disallow: \/admin/g) || []).length, 8, 'private paths blocked for every group');
  assert.match(robots, /Sitemap: .*sitemap\.xml/);
  for (const path of Object.keys(PAGES)) {
    const loc = BASE + (path === '/' ? '/' : path);
    assert.ok(sitemap.includes(`<loc>${loc}</loc><lastmod>`), `sitemap has ${loc} with lastmod`);
    assert.ok(llms.includes(loc), `llms.txt links ${loc}`);
  }
});

test('every public page links to the Mansfield page in its footer', async () => {
  for (const file of ['index', 'join', 'about', 'contact', 'pickup-games-mansfield-tx']) {
    const html = await read(`${file}.html`);
    assert.match(html.split('<footer')[1] || '', /href="\/pickup-games-mansfield-tx"/, `${file} footer link`);
  }
});
