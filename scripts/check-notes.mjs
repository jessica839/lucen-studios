#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile, readdir, mkdir, mkdtemp, writeFile, copyFile, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { parseHTML, decode, loadSiteCopy, rewriteURL, patchPartial, sitemapXML } from './build-lang-pages.mjs';
import { renderNotes, publishedNoteRoutes } from './build-notes.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = file => readFile(path.join(root, file), 'utf8');
// Generator behaviour is exercised against this frozen input.  Do not make these
// tests accidentally accept whatever the owner happens to publish today.
const fixtureWords = 660;
const fixtureBody = word => `<p>${Array.from({ length: fixtureWords }, () => word).join(' ')}</p>`;
const fixture = {
  signup: false,
  forms: { en: 'UwfKQixnxsZ1hc5os6FX', de: 'SMXuO75WRd6cCwOWYIMp' },
  ui: {
    en: { struck: 'News and updates from our team.', h1: 'GKC Notes', lead: 'Short, practical articles.', linkedin: 'Follow Jess on LinkedIn', read: 'Read the article', all: 'All GKC Notes', by: 'By', 'signup.h2': 'GKC Notes by email', 'signup.text': 'Whenever there is something worth reading.', metaTitle: 'GKC Notes', description: 'Short, practical articles.', minutes: 'min read', struckLabel: 'What other websites say:' },
    de: { struck: 'Neuigkeiten aus unserem Hause.', h1: 'GKC Notes', lead: 'Kurze, praktische Artikel.', linkedin: 'Jess auf LinkedIn folgen', read: 'Artikel lesen', all: 'Alle GKC Notes', by: 'Von', 'signup.h2': 'GKC Notes per E-Mail', 'signup.text': 'Wenn es etwas Lesenswertes gibt.', metaTitle: 'GKC Notes', description: 'Kurze, praktische Artikel.', minutes: 'Min. Lesezeit', struckLabel: 'Auf anderen Websites steht:' }
  },
  articles: [{
    id: 'five-minute-check', date: '2026-12-17', author: 'Jessica Gamper', image: 'note-five-minute-check',
    en: { slug: 'five-minute-website-check-before-january', title: 'The 5-Minute Website Check I’d Do Before January (With a Cup of Tea)', metaTitle: 'The 5-Minute Website Check Before January | GKC', description: 'Three simple questions.', imageAlt: 'A red mug and an open notebook' },
    de: { slug: '5-minuten-website-check-vor-dem-neuen-jahr', title: 'Der 5-Minuten-Website-Check vor dem neuen Jahr (bei einer Tasse Tee)', metaTitle: 'Der 5-Minuten-Website-Check vor dem neuen Jahr | GKC', description: 'Drei einfache Fragen.', imageAlt: 'Eine rote Tasse und ein offenes Notizbuch' }
  }]
};
const fixtureBodies = new Map([['five-minute-check.en', fixtureBody('tea')], ['five-minute-check.de', fixtureBody('Tee')]]);
assert.equal((fixtureBodies.get('five-minute-check.en').match(/\btea\b/g) ?? []).length, fixtureWords, 'frozen EN body word count');
assert.equal((fixtureBodies.get('five-minute-check.de').match(/\bTee\b/g) ?? []).length, fixtureWords, 'frozen DE body word count');
// The content contract deliberately reads the live index and article fragments.
const notes = JSON.parse(await read('scripts/notes/index.json'));
const meta = JSON.parse(await read('scripts/lang-meta.json'));
const bindings = JSON.parse(await read('scripts/lang-bindings.json'));
const source = await read('i18n.js');
const translations = vm.runInNewContext(source.slice(0, source.indexOf('/* ── ENGINE')) + '\ntranslations;', {}, { timeout: 1000 });
await loadSiteCopy(translations);
const header = await read('scripts/partials/header.html'), footer = await read('scripts/partials/footer.html');
const bodies = new Map();
for (const article of notes.articles) for (const lang of ['en', 'de']) bodies.set(`${article.id}.${lang}`, await read(`scripts/notes/${article.id}.${lang}.html`));
const assets = new Set((await readdir(path.join(root, 'assets/img/site'))).map(name => `assets/img/site/${name}`));
const clone = value => structuredClone(value);
const render = (data = fixture, extra = {}) => renderNotes({ root, notes: clone(data), bodies: new Map(fixtureBodies), assets: new Set(assets), meta, bindings, translations, header, footer, ...extra });
const renderContent = (data = notes, extra = {}) => renderNotes({ root, notes: clone(data), bodies: new Map(bodies), assets: new Set(assets), meta, bindings, translations, header, footer, ...extra });
const all = node => [node, ...(node.children ?? []).flatMap(all)];
const nodes = html => all(parseHTML(html)).filter(node => node.type === 'element');
const text = node => node.value === undefined ? (node.children ?? []).map(text).join('') : decode(node.value);
const cls = (node, name) => (node.attrs.class ?? '').split(/\s+/).includes(name);
const elementChildren = node => (node.children ?? []).filter(child => child.type === 'element');
let passed = 0;
const ok = name => { passed++; console.log(`✓ ${name}`); };
const enArticle = 'notes/five-minute-website-check-before-january.html';
const deArticle = 'de/notes/5-minuten-website-check-vor-dem-neuen-jahr.html';
const expectedRoutes = [
  { en: '/notes', de: '/de/notes' },
  { en: '/notes/five-minute-website-check-before-january', de: '/de/notes/5-minuten-website-check-vor-dem-neuen-jahr' }
];
assert.deepEqual(publishedNoteRoutes(fixture), expectedRoutes);
const built = await render();
assert.deepEqual(new Set(built.outputs.keys()), new Set(['notes.html', 'de/notes.html', enArticle, deArticle]));
ok('published future-dated article yields exactly the four EN/DE pages');

const literal = {
  en: { canonical: 'https://www.gamperklimmek.com/notes/five-minute-website-check-before-january', date: '17 December 2026', minutes: '3 min read', headline: 'The 5-Minute Website Check I’d Do Before January (With a Cup of Tea)', share: 'https://www.gamperklimmek.com/assets/img/site/note-five-minute-check-share-en.jpg' },
  de: { canonical: 'https://www.gamperklimmek.com/de/notes/5-minuten-website-check-vor-dem-neuen-jahr', date: '17. Dezember 2026', minutes: '3 Min. Lesezeit', headline: 'Der 5-Minuten-Website-Check vor dem neuen Jahr (bei einer Tasse Tee)', share: 'https://www.gamperklimmek.com/assets/img/site/note-five-minute-check-share-de.jpg' }
};
function jsonld(html) {
  const scripts = nodes(html).filter(node => node.tag === 'script' && node.attrs.type === 'application/ld+json');
  assert.equal(scripts.length, 1, 'one whole JSON-LD element');
  return JSON.parse(scripts[0].children.map(node => node.value).join(''));
}
function validatePage(html, file) {
  const lang = file.startsWith('de/') ? 'de' : 'en', article = !['notes.html', 'de/notes.html'].includes(file), list = nodes(html), expected = literal[lang];
  assert.ok(html.includes('<!-- gkc-notes -->'), `${file}: ownership marker`);
  assert.equal(list.find(node => node.tag === 'html').attrs.lang, lang, `${file}: lang`);
  assert.equal(list.filter(node => node.tag === 'h1').length, 1, `${file}: exactly one h1`);
  const canonical = article ? expected.canonical : `https://www.gamperklimmek.com/${lang === 'de' ? 'de/' : ''}notes`;
  assert.equal(list.find(node => node.tag === 'link' && node.attrs.rel === 'canonical').attrs.href, canonical, `${file}: canonical`);
  const pair = article ? { en: literal.en.canonical, de: literal.de.canonical } : { en: 'https://www.gamperklimmek.com/notes', de: 'https://www.gamperklimmek.com/de/notes' };
  assert.deepEqual(list.filter(node => node.tag === 'link' && node.attrs.rel === 'alternate').map(node => [node.attrs.hreflang, node.attrs.href]), [['en', pair.en], ['de', pair.de], ['x-default', pair.en]], `${file}: exact alternates, no fr`);
  assert.ok(list.some(node => node.tag === 'time' && node.attrs.datetime === '2026-12-17' && text(node) === expected.date), `${file}: date`);
  assert.ok(list.some(node => text(node) === expected.minutes), `${file}: reading time`);
  assert.equal(list.find(node => node.tag === 'meta' && node.attrs.property === 'og:image').attrs.content, expected.share, `${file}: share picture`);
  assert.equal(list.find(node => node.tag === 'meta' && node.attrs.name === 'twitter:image').attrs.content, expected.share);
  assert.equal(list.find(node => node.tag === 'meta' && node.attrs.name === 'twitter:card').attrs.content, 'summary_large_image');
  assert.equal(list.find(node => node.tag === 'meta' && node.attrs.property === 'og:type').attrs.content, article ? 'article' : 'website');
  const data = jsonld(html), graph = data['@graph'] ?? [data];
  const record = graph.find(value => value['@type'] === (article ? 'BlogPosting' : 'Blog'));
  assert.ok(record, `${file}: JSON-LD type`);
  const post = article ? record : record.blogPost[0];
  assert.equal(post.headline, expected.headline); assert.equal(post.datePublished, '2026-12-17');
  assert.equal(post.author['@type'], 'Person'); assert.equal(post.author.name, 'Jessica Gamper');
  assert.equal(post.author.url, `https://www.gamperklimmek.com/${lang === 'de' ? 'de/' : ''}story`);
  assert.equal(post.inLanguage, lang); assert.equal(post.image, expected.share);
  const labels = list.filter(node => node.tag === 'a' && node.attrs['data-i18n'] === 'site.nav.notes');
  assert.equal(labels.length, 3, `${file}: Notes in nav, menu and footer`);
  for (const link of labels) assert.equal(link.attrs.href, lang === 'de' ? '/de/notes' : '/notes');
  for (const link of labels.slice(0, 2)) assert.equal(link.attrs['aria-current'], article ? undefined : 'page');
  for (const group of list.filter(node => cls(node, 'site-languages'))) {
    assert.deepEqual(group.children.filter(node => node.tag === 'a').map(node => [node.attrs.hreflang, node.attrs.href]), [['en', new URL(pair.en).pathname], ['de', new URL(pair.de).pathname], ['fr', '/fr']], `${file}: same article language links`);
  }
  assert.ok(!/embeds\.beehiiv|widget\/form|gk-consent-gate/.test(html), `${file}: signup false leaves no form address`);
  const label = article ? 'notes-article' : 'notes';
  for (const node of list.filter(node => node.tag === 'a' && /^https?:/.test(node.attrs.href ?? ''))) {
    const url = new URL(node.attrs.href);
    if (!['check.gamperklimmek.com', 'audit.gamperklimmek.com', 'link.gamperklimmek.com'].includes(url.hostname)) continue;
    const expectedPath = url.hostname === 'check.gamperklimmek.com' ? (lang === 'de' ? '/de' : '/') : url.hostname === 'audit.gamperklimmek.com' ? (lang === 'de' ? '/de/' : '/') : `/widget/bookings/30min_${lang === 'de' ? 'gespraech' : 'conversation'}`;
    assert.equal(url.pathname, expectedPath, `${file}: correct action language`);
    assert.ok(url.searchParams.get('utm_content').startsWith(label), `${file}: action label`);
    if (lang === 'de') assert.ok(url.searchParams.get('utm_content').endsWith('-de'), `${file}: DE action suffix`);
  }
}

const months = {
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
  de: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember']
};
export function formatNoteDate(date, lang) {
  const [year, month, day] = date.split('-').map(Number);
  return lang === 'de' ? `${day}. ${months.de[month - 1]} ${year}` : `${day} ${months.en[month - 1]} ${year}`;
}
assert.equal(formatNoteDate('2026-12-17', 'en'), '17 December 2026');
assert.equal(formatNoteDate('2026-12-17', 'de'), '17. Dezember 2026');
const contentPublished = data => (data.articles ?? []).map((article, order) => ({ article, order })).filter(({ article }) => article.date !== null).sort((a, b) => b.article.date.localeCompare(a.article.date) || a.order - b.order).map(({ article }) => article);
const contentRoute = (article, lang) => lang === 'de' ? `/de/notes/${article.de.slug}` : `/notes/${article.en.slug}`;
const contentFile = (article, lang) => `${contentRoute(article, lang).slice(1)}.html`;
const findOne = (list, predicate, message) => {
  const found = list.filter(predicate); assert.equal(found.length, 1, message); return found[0];
};
const descendants = node => all(node).filter(child => child.type === 'element');
function assertActionLinks(page, lang, pageKind, requiredCheckLink) {
  const list = nodes(page), prose = list.find(node => cls(node, 'site-prose')), bodyNodes = new Set(prose ? descendants(prose) : []), actions = list.filter(node => !bodyNodes.has(node) && node.tag === 'a' && /^https?:/.test(node.attrs.href ?? '')).map(node => [node, new URL(node.attrs.href)]).filter(([, url]) => ['check.gamperklimmek.com', 'audit.gamperklimmek.com', 'link.gamperklimmek.com'].includes(url.hostname));
  const expected = { check: lang === 'de' ? '/de' : '/', audit: lang === 'de' ? '/de/' : '/', booking: `/widget/bookings/30min_${lang === 'de' ? 'gespraech' : 'conversation'}` };
  const label = suffix => `${pageKind}${suffix ? `-${suffix}` : ''}${lang === 'de' ? '-de' : ''}`;
  const expectedActions = [['booking', 'nav'], ['booking', 'menu'], ['audit', 'menu'], ['booking', 'close'], ['audit', 'close'], ['check', 'footer'], ['audit', 'footer'], ['booking', 'bar']].map(([kind, suffix]) => `${kind}:${label(suffix)}`).sort();
  const actualActions = [];
  for (const [node, url] of actions) {
    const kind = url.hostname.startsWith('check.') ? 'check' : url.hostname.startsWith('audit.') ? 'audit' : 'booking';
    assert.equal(url.pathname, expected[kind], `${pageKind}: correct action language`);
    actualActions.push(`${kind}:${url.searchParams.get('utm_content')}`);
  }
  assert.deepEqual(actualActions.sort(), expectedActions, `${pageKind}: exact action addresses and labels`);
  const bodyActions = prose ? descendants(prose).filter(node => node.tag === 'a' && /^https?:/.test(node.attrs.href ?? '')).map(node => new URL(node.attrs.href)).filter(url => ['check.gamperklimmek.com', 'audit.gamperklimmek.com'].includes(url.hostname)) : [];
  for (const url of bodyActions) {
    const kind = url.hostname.startsWith('check.') ? 'check' : 'audit';
    assert.equal(url.pathname, expected[kind], `${pageKind}: body check action language`);
    assert.equal(url.searchParams.get('utm_content'), label(''), `${pageKind}: body check action label`);
  }
  if (requiredCheckLink) assert.ok(bodyActions.length > 0, `${pageKind}: five-minute-check has a localized check link in its body`);
}
function assertSignupMarkup(page, data, lang, file) {
  const list = nodes(page), gates = list.filter(node => cls(node, 'gk-consent-gate'));
  assert.equal(list.filter(node => node.tag === 'iframe').length, 0, `${file}: signup has no static iframe`);
  if (!data.signup) {
    assert.equal(gates.length, 0, `${file}: signup false has no form address`);
    assert.ok(!/embeds\.beehiiv|widget\/form|gk-consent-gate/.test(page), `${file}: signup false has no form address`);
    return;
  }
  const gate = findOne(gates, () => true, `${file}: one consent gate`), form = data.forms[lang];
  const address = `https://link.gamperklimmek.com/widget/form/${form}`;
  assert.equal(gate.attrs['data-consent-src'], address, `${file}: localized gate address`);
  assert.equal(gate.attrs['data-consent-form-id'], form, `${file}: gate form id`);
  const formAddresses = page.match(/https:\/\/link\.gamperklimmek\.com\/widget\/form\/[^\s"'<>]+/g) ?? [];
  assert.deepEqual(formAddresses, [address], `${file}: form address only lives in the consent gate`);
  const addressAttrs = list.flatMap(node => Object.entries(node.attrs).filter(([, value]) => typeof value === 'string' && value.includes('widget/form/')).map(([name, value]) => ({ node, name, value })));
  assert.equal(addressAttrs.length, 1, `${file}: form address only lives in the consent gate`);
  assert.equal(addressAttrs[0].node, gate, `${file}: form address only lives in the consent gate`);
  assert.equal(addressAttrs[0].name, 'data-consent-src', `${file}: form address only lives in the consent gate`);
  assert.equal(addressAttrs[0].value, address, `${file}: form address only lives in the consent gate`);
}
function assertNotesNavigation(list, lang, file, article = null) {
  const notesLinks = list.filter(node => node.tag === 'a' && node.attrs['data-i18n'] === 'site.nav.notes');
  assert.equal(notesLinks.length, 3, `${file}: Notes link in header, menu and footer`);
  for (const link of notesLinks) assert.equal(link.attrs.href, lang === 'de' ? '/de/notes' : '/notes', `${file}: localized Notes link`);
  const groups = list.filter(node => cls(node, 'site-languages'));
  assert.equal(groups.length, 2, `${file}: header and menu language groups`);
  const paths = article ? [['en', contentRoute(article, 'en')], ['de', contentRoute(article, 'de')], ['fr', '/fr']] : [['en', '/notes'], ['de', '/de/notes'], ['fr', '/fr']];
  for (const group of groups) assert.deepEqual(group.children.filter(node => node.tag === 'a').map(node => [node.attrs.hreflang, node.attrs.href]), paths, `${file}: language links`);
}
/** Validate published content without pinning the owner's article count, dates, or signup choice. */
export function validateRenderedNotes(data, rendered) {
  const published = contentPublished(data), expectedFiles = new Set();
  if (!published.length) {
    assert.equal(rendered.outputs.size, 0, 'no published article: no Notes page');
    assert.deepEqual(publishedNoteRoutes(data), [], 'no published article: no Notes route');
    for (const [name, partial] of [['header', header], ['footer', footer]]) {
      const patched = patchPartial(`<!-- site-${name}:start --><!-- site-${name}:end -->`, name, partial, 'index', []);
      assert.ok(!patched.includes('site.nav.notes'), `no published article: no ${name} Notes link`);
    }
    assert.ok(!sitemapXML('<urlset></urlset>', meta, []).includes('/notes'), 'no published article: no Notes sitemap route');
    return;
  }
  for (const lang of ['en', 'de']) {
    expectedFiles.add(lang === 'de' ? 'de/notes.html' : 'notes.html');
    for (const article of published) expectedFiles.add(contentFile(article, lang));
  }
  assert.deepEqual(new Set(rendered.outputs.keys()), expectedFiles, 'Notes inventory follows published index entries');
  for (const lang of ['en', 'de']) {
    const indexFile = lang === 'de' ? 'de/notes.html' : 'notes.html', html = rendered.outputs.get(indexFile), list = nodes(html);
    assert.equal(findOne(list, node => node.tag === 'html', `${indexFile}: html`).attrs.lang, lang, `${indexFile}: lang`);
    assert.equal(list.filter(node => node.tag === 'h1').length, 1, `${indexFile}: one h1`);
    assert.equal(text(findOne(list, node => node.tag === 'h1', `${indexFile}: h1`)).trim(), data.ui[lang].h1, `${indexFile}: index title`);
    const canonical = `${meta.origin}${lang === 'de' ? '/de/notes' : '/notes'}`;
    assert.equal(findOne(list, node => node.tag === 'link' && node.attrs.rel === 'canonical', `${indexFile}: canonical`).attrs.href, canonical, `${indexFile}: canonical`);
    assert.deepEqual(list.filter(node => node.tag === 'link' && node.attrs.rel === 'alternate').map(node => [node.attrs.hreflang, node.attrs.href]), [['en', `${meta.origin}/notes`], ['de', `${meta.origin}/de/notes`], ['x-default', `${meta.origin}/notes`]], `${indexFile}: exact alternates`);
    const cards = list.filter(node => node.tag === 'article' && (cls(node, 'site-note-first') || cls(node, 'site-note-row')));
    assert.equal(cards.length, published.length, `${indexFile}: every published article exactly once`);
    assert.equal(cards.filter(node => cls(node, 'site-note-first')).length, 1, `${indexFile}: newest opening`);
    assert.equal(cards.filter(node => cls(node, 'site-note-row')).length, Math.max(0, published.length - 1), `${indexFile}: remaining article rows`);
    for (const [position, article] of published.entries()) {
      const card = cards[position], parts = descendants(card), link = findOne(parts, node => node.tag === 'a' && node.attrs.href === contentRoute(article, lang), `${indexFile}: article ${article.id} once`);
      assert.equal(cls(card, position === 0 ? 'site-note-first' : 'site-note-row'), true, `${indexFile}: article ${article.id} card position`);
      assert.ok(link, `${indexFile}: article destination`);
      assert.equal(text(findOne(parts, node => node.tag === 'h2', `${indexFile}: ${article.id} title`)).trim(), article[lang].title, `${indexFile}: ${article.id} title`);
      assert.equal(findOne(parts, node => node.tag === 'time', `${indexFile}: ${article.id} date`).attrs.datetime, article.date, `${indexFile}: ${article.id} date`);
      assert.equal(text(findOne(parts, node => node.tag === 'time', `${indexFile}: ${article.id} visible date`)).trim(), formatNoteDate(article.date, lang), `${indexFile}: ${article.id} visible date`);
      const picture = findOne(parts, node => node.tag === 'img', `${indexFile}: ${article.id} picture`);
      if (position === 0) assert.equal(picture.attrs.src, `/assets/img/site/${article.image}-2000.webp`, `${indexFile}: opening picture`);
      else {
        assert.equal(picture.attrs.src, `/assets/img/site/${article.image}-900.webp`, `${indexFile}: ${article.id} row picture`);
        assert.equal(picture.attrs.loading, 'lazy', `${indexFile}: ${article.id} row picture lazy`);
        assert.equal(picture.attrs.alt, '', `${indexFile}: ${article.id} row picture decorative`);
        for (const part of [picture, findOne(parts, node => node.tag === 'h2', `${indexFile}: ${article.id} row title`), findOne(parts, node => node.tag === 'time', `${indexFile}: ${article.id} row date`)]) assert.ok(descendants(link).includes(part), `${indexFile}: ${article.id} row layout`);
      }
    }
    const blog = (jsonld(html)['@graph'] ?? []).find(record => record['@type'] === 'Blog');
    assert.ok(blog, `${indexFile}: Blog JSON-LD`);
    assert.equal(blog.blogPost.length, published.length, `${indexFile}: Blog.blogPost inventory`);
    for (const [index, article] of published.entries()) {
      const post = blog.blogPost[index], image = `${meta.origin}/assets/img/site/${article.image}-share-${lang}.jpg`;
      assert.equal(post['@type'], 'BlogPosting', `${indexFile}: BlogPosting type`); assert.equal(post.headline, article[lang].title, `${indexFile}: Blog.blogPost order`); assert.equal(post.description, article[lang].description, `${indexFile}: BlogPosting description`); assert.equal(post.datePublished, article.date, `${indexFile}: BlogPosting date`); assert.equal(post.image, image, `${indexFile}: BlogPosting image`); assert.equal(post.inLanguage, lang, `${indexFile}: BlogPosting language`); assert.equal(post.author['@type'], 'Person', `${indexFile}: BlogPosting author type`); assert.equal(post.author.name, article.author, `${indexFile}: BlogPosting author`); assert.equal(post.author.url, `${meta.origin}${lang === 'de' ? '/de/story' : '/story'}`, `${indexFile}: BlogPosting author URL`); assert.equal(post.mainEntityOfPage['@id'], `${meta.origin}${contentRoute(article, lang)}`, `${indexFile}: BlogPosting identity`);
    }
    assert.equal(findOne(list, node => node.tag === 'meta' && node.attrs.property === 'og:image', `${indexFile}: share picture`).attrs.content, `${meta.origin}/assets/img/site/${published[0].image}-share-${lang}.jpg`, `${indexFile}: newest share picture`);
    assert.equal(findOne(list, node => node.tag === 'meta' && node.attrs.name === 'twitter:image', `${indexFile}: Twitter picture`).attrs.content, `${meta.origin}/assets/img/site/${published[0].image}-share-${lang}.jpg`, `${indexFile}: Twitter picture`);
    assert.equal(findOne(list, node => node.tag === 'meta' && node.attrs.name === 'twitter:card', `${indexFile}: Twitter card`).attrs.content, 'summary_large_image', `${indexFile}: Twitter card`);
    assert.equal(findOne(list, node => node.tag === 'meta' && node.attrs.property === 'og:type', `${indexFile}: og type`).attrs.content, 'website', `${indexFile}: og type`);
    assertNotesNavigation(list, lang, indexFile);
    assertActionLinks(html, lang, 'notes', false);
    assertSignupMarkup(html, data, lang, indexFile);
  }
  for (const article of published) for (const lang of ['en', 'de']) {
    const file = contentFile(article, lang), html = rendered.outputs.get(file), list = nodes(html), canonical = `${meta.origin}${contentRoute(article, lang)}`;
    assert.equal(findOne(list, node => node.tag === 'html', `${file}: html`).attrs.lang, lang, `${file}: lang`);
    assert.equal(list.filter(node => node.tag === 'h1').length, 1, `${file}: one h1`);
    assert.equal(text(findOne(list, node => node.tag === 'h1', `${file}: h1`)).trim(), article[lang].title, `${file}: title`);
    assert.equal(findOne(list, node => node.tag === 'link' && node.attrs.rel === 'canonical', `${file}: canonical`).attrs.href, canonical, `${file}: canonical`);
    assert.deepEqual(list.filter(node => node.tag === 'link' && node.attrs.rel === 'alternate').map(node => [node.attrs.hreflang, node.attrs.href]), [['en', `${meta.origin}${contentRoute(article, 'en')}`], ['de', `${meta.origin}${contentRoute(article, 'de')}`], ['x-default', `${meta.origin}${contentRoute(article, 'en')}`]], `${file}: exact alternates`);
    const time = findOne(list, node => node.tag === 'time' && node.attrs.datetime === article.date, `${file}: date`);
    assert.equal(text(time).trim(), formatNoteDate(article.date, lang), `${file}: visible date`);
    assert.ok(list.some(node => node.tag === 'a' && text(node).trim() === article.author), `${file}: author`);
    const image = `${meta.origin}/assets/img/site/${article.image}-share-${lang}.jpg`;
    assert.equal(findOne(list, node => node.tag === 'meta' && node.attrs.property === 'og:image', `${file}: share picture`).attrs.content, image, `${file}: share picture`);
    assert.equal(findOne(list, node => node.tag === 'meta' && node.attrs.name === 'twitter:image', `${file}: Twitter picture`).attrs.content, image, `${file}: Twitter picture`);
    assert.equal(findOne(list, node => node.tag === 'meta' && node.attrs.name === 'twitter:card', `${file}: Twitter card`).attrs.content, 'summary_large_image', `${file}: Twitter card`);
    assert.equal(findOne(list, node => node.tag === 'meta' && node.attrs.property === 'og:type', `${file}: og type`).attrs.content, 'article', `${file}: og type`);
    const post = (jsonld(html)['@graph'] ?? []).find(record => record['@type'] === 'BlogPosting');
    assert.ok(post, `${file}: BlogPosting JSON-LD`); assert.equal(post.headline, article[lang].title, `${file}: JSON-LD title`); assert.equal(post.description, article[lang].description, `${file}: JSON-LD description`); assert.equal(post.datePublished, article.date, `${file}: JSON-LD date`); assert.equal(post.author['@type'], 'Person', `${file}: JSON-LD author type`); assert.equal(post.author.name, article.author, `${file}: JSON-LD author`); assert.equal(post.author.url, `${meta.origin}${lang === 'de' ? '/de/story' : '/story'}`, `${file}: JSON-LD author URL`); assert.equal(post.inLanguage, lang, `${file}: JSON-LD language`); assert.equal(post.image, image, `${file}: JSON-LD image`); assert.equal(post.mainEntityOfPage['@id'], canonical, `${file}: JSON-LD identity`);
    assertNotesNavigation(list, lang, file, article);
    assertActionLinks(html, lang, 'notes-article', article.id === 'five-minute-check');
    assertSignupMarkup(html, data, lang, file);
  }
}
for (const [file, html] of built.outputs) {
  validatePage(html, file);
}
ok('literal canonicals, alternates, dates, 3-minute reading time, share pictures, schema and actions');

// Content checks use the owner's actual index, but derive every expectation from it.
// These variants prove normal editorial changes do not turn the checker red.
const articleWithOwnFields = (id, date, number) => ({
  id, date, author: `Author ${number}`, image: `note-${id}`,
  en: { slug: `${id}-en`, title: `Article ${number} in English`, metaTitle: `Article ${number} | GKC`, description: `Description ${number}.`, imageAlt: `Picture ${number}` },
  de: { slug: `${id}-de`, title: `Artikel ${number} auf Deutsch`, metaTitle: `Artikel ${number} | GKC`, description: `Beschreibung ${number}.`, imageAlt: `Bild ${number}` }
});
const addVirtualPictures = (set, article) => {
  for (const suffix of ['-2000.webp', '-900.webp', '-share-en.jpg', '-share-de.jpg']) set.add(`assets/img/site/${article.image}${suffix}`);
};
const bodyFor = (article, lang) => article.id === 'five-minute-check'
  ? `<p><a href="https://check.gamperklimmek.com/${lang === 'de' ? 'de' : ''}?utm_content=notes-article${lang === 'de' ? '-de' : ''}">Website Self-Check</a></p>`
  : `<p>${article[lang].title} has its own body and no check link.</p>`;
const contentWith = (...articles) => {
  const data = clone(notes), contentBodies = new Map(bodies), contentAssets = new Set(assets);
  data.articles = articles.map(clone);
  for (const article of articles) if (!bodies.has(`${article.id}.en`)) for (const lang of ['en', 'de']) contentBodies.set(`${article.id}.${lang}`, bodyFor(article, lang));
  for (const article of articles) addVirtualPictures(contentAssets, article);
  return { data, contentBodies, contentAssets };
};
const renderVariant = ({ data, contentBodies, contentAssets }) => renderContent(data, { bodies: contentBodies, assets: contentAssets });
const originalContent = contentWith(...notes.articles);
validateRenderedNotes(originalContent.data, await renderVariant(originalContent));
const contentSeed = clone((notes.articles ?? []).find(article => article.date !== null) ?? fixture.articles[0]);
if (typeof contentSeed.date !== 'string') contentSeed.date = fixture.articles[0].date;
const shiftedDate = (date, days) => { const value = new Date(`${date}T00:00:00Z`); value.setUTCDate(value.getUTCDate() + days); return value.toISOString().slice(0, 10); };
const occupiedIds = new Set((notes.articles ?? []).map(article => article.id));
const occupiedSlugs = new Set((notes.articles ?? []).flatMap(article => [article.en?.slug, article.de?.slug]));
const uniqueId = stem => { let value = stem, number = 2; while (occupiedIds.has(value) || occupiedSlugs.has(`${value}-en`) || occupiedSlugs.has(`${value}-de`)) value = `${stem}-${number++}`; occupiedIds.add(value); occupiedSlugs.add(`${value}-en`); occupiedSlugs.add(`${value}-de`); return value; };
const second = articleWithOwnFields(uniqueId('second-article'), shiftedDate(contentSeed.date, 1), 2), third = articleWithOwnFields(uniqueId('third-article'), shiftedDate(contentSeed.date, -1), 3);
const editableArticles = (notes.articles ?? []).some(article => article.date !== null) ? notes.articles : [contentSeed];
const moved = contentWith(...editableArticles); const movedDate = '2027-01-05'; moved.data.articles.find(article => article.id === contentSeed.id).date = movedDate;
const newerContent = contentWith(contentSeed, second);
const older = articleWithOwnFields(uniqueId('older-article'), shiftedDate(contentSeed.date, -1), 3), olderContent = contentWith(contentSeed, older);
const signupContent = contentWith(...editableArticles); signupContent.data.signup = true;
const bothContent = contentWith(...editableArticles, second); bothContent.data.signup = true;
const tiesContent = contentWith(contentSeed, second, third); tiesContent.data.articles[1].date = tiesContent.data.articles[0].date; tiesContent.data.articles[2].date = shiftedDate(tiesContent.data.articles[0].date, -1);
const firstUnpublished = contentWith(contentSeed, second); firstUnpublished.data.articles[0].date = null;
const nonePublished = contentWith(...notes.articles.map(article => ({ ...clone(article), date: null })));
for (const [name, variant] of [
  ['moved date', moved], ['newer second article', newerContent], ['older second article', olderContent], ['signup on', signupContent], ['newer article and signup', bothContent], ['three articles with two equal dates', tiesContent], ['first unpublished and second published', firstUnpublished], ['nothing published', nonePublished]
]) validateRenderedNotes(variant.data, await renderVariant(variant)), ok(`content contract accepts ${name}`);

async function expectContentFailure(name, variant, change, expected) {
  const untouched = await renderVariant(variant);
  validateRenderedNotes(variant.data, untouched);
  const changed = change({ outputs: new Map(untouched.outputs), remove: untouched.remove });
  assert.notDeepEqual([...changed.outputs], [...untouched.outputs], `${name}: mutation changes its target`);
  let failure;
  try { validateRenderedNotes(variant.data, changed); } catch (error) { failure = error; }
  assert.ok(failure instanceof assert.AssertionError, `${name}: throws an assertion`);
  assert.match(failure.message.split('\n')[0], expected, `${name}: named contract fails`);
}
const twoContent = newerContent;
const secondEnFile = contentFile(second, 'en'), secondDeFile = contentFile(second, 'de');
const laterBodyLinks = contentWith(contentSeed, second);
laterBodyLinks.contentBodies.set(`${second.id}.en`, '<p><a href="https://check.gamperklimmek.com/?utm_content=notes-article">Website Self-Check</a> <a href="https://audit.gamperklimmek.com/?utm_content=notes-article">Website and AI check</a></p>');
laterBodyLinks.contentBodies.set(`${second.id}.de`, '<p><a href="https://check.gamperklimmek.com/de?utm_content=notes-article-de">Website-Selbstcheck</a> <a href="https://audit.gamperklimmek.com/de/?utm_content=notes-article-de">Website- und KI-Check</a></p>');
validateRenderedNotes(laterBodyLinks.data, await renderVariant(laterBodyLinks));
ok('later articles may contain localized Self-Check and Website and AI check links');
await expectContentFailure('old date', moved, output => { const article = moved.data.articles.find(value => value.id === contentSeed.id), oldDate = shiftedDate(movedDate, -1); output.outputs.set(contentFile(article, 'en'), output.outputs.get(contentFile(article, 'en')).replace(movedDate, oldDate)); return output; }, /date/);
await expectContentFailure('missing German page of second article', twoContent, output => { output.outputs.delete(secondDeFile); return output; }, /inventory/);
await expectContentFailure('German form address on English page', bothContent, output => { output.outputs.set(secondEnFile, output.outputs.get(secondEnFile).replace(`widget/form/${bothContent.data.forms.en}`, `widget/form/${bothContent.data.forms.de}`)); return output; }, /localized gate address/);
await expectContentFailure('live iframe beside correct gate', bothContent, output => { output.outputs.set(secondEnFile, output.outputs.get(secondEnFile).replace('</main>', '<iframe src="https://link.gamperklimmek.com/widget/form/live"></iframe></main>')); return output; }, /static iframe/);
await expectContentFailure('form address outside the gate', bothContent, output => { const address = `https://link.gamperklimmek.com/widget/form/${bothContent.data.forms.en}`; output.outputs.set(secondEnFile, output.outputs.get(secondEnFile).replace('</main>', `<p>${address}</p></main>`)); return output; }, /only lives in the consent gate/);
await expectContentFailure('wrong exact action label', twoContent, output => { output.outputs.set(secondEnFile, output.outputs.get(secondEnFile).replace('utm_content=notes-article-nav', 'utm_content=notes-article-wrong')); return output; }, /exact action addresses and labels/);
await expectContentFailure('later body check has the wrong language', laterBodyLinks, output => { output.outputs.set(secondEnFile, output.outputs.get(secondEnFile).replace('https://check.gamperklimmek.com/?utm_content=notes-article', 'https://check.gamperklimmek.com/de?utm_content=notes-article')); return output; }, /body check action language/);
await expectContentFailure('later body check has the wrong label', laterBodyLinks, output => { output.outputs.set(secondEnFile, output.outputs.get(secondEnFile).replace('utm_content=notes-article"', 'utm_content=notes-article-wrong"')); return output; }, /body check action label/);
const cardHTML = html => html.match(/<article class="site-note-(?:first|row)[\s\S]*?<\/article>/g) ?? [];
const cardFor = (html, route) => findOne(cardHTML(html), card => card.includes(`href="${route}"`), `card for ${route}`);
for (const [file, lang] of [['notes.html', 'en'], ['de/notes.html', 'de']]) {
  await expectContentFailure(`${lang} index leaves out second article`, twoContent, output => { const html = output.outputs.get(file); output.outputs.set(file, html.replace(cardFor(html, contentRoute(second, lang)), '')); return output; }, /every published article exactly once/);
  await expectContentFailure(`${lang} index shows second article twice`, twoContent, output => { const html = output.outputs.get(file), card = cardFor(html, contentRoute(second, lang)); output.outputs.set(file, html.replace(card, card + card)); return output; }, /every published article exactly once/);
  await expectContentFailure(`${lang} index puts the older article first`, olderContent, output => { const html = output.outputs.get(file), first = cardFor(html, contentRoute(contentSeed, lang)), old = cardFor(html, contentRoute(older, lang)); output.outputs.set(file, html.replace(first, `@@first@@`).replace(old, first).replace('@@first@@', old)); return output; }, new RegExp(`article ${contentSeed.id} once`));
}
ok('real-index content contracts reject stale pages, wrong gates, live embeds and broken index inventories');

for (const [name, mutation, expected] of [
  ['missing German alternate', html => html.replace(/<link rel="alternate" hreflang="de"[^>]*>/, ''), /alternates/],
  ['French alternate', html => html.replace('</head>', '<link rel="alternate" hreflang="fr" href="https://www.gamperklimmek.com/fr"></head>'), /alternates/],
  ['wrong German lang', html => html.replace('lang="de"', 'lang="en"'), /lang/],
  ['date shifted', html => html.replace('17. Dezember 2026', '18. Dezember 2026'), /date/],
  ['form while signup false', html => html.replace('</main>', '<div data-consent-src="https://link.gamperklimmek.com/widget/form/forbidden"></div></main>'), /signup false/],
  ['menu Notes missing', html => html.replace(/(<nav class="site-menu"[\s\S]*?)<a data-i18n="site.nav.notes"[^>]*>[^<]*<\/a>/, '$1'), /Notes in nav/]
]) {
  const original = built.outputs.get(deArticle), changed = mutation(original);
  validatePage(original, deArticle);
  assert.notEqual(changed, original, `${name}: mutation changes its target`);
  assert.throws(() => validatePage(changed, deArticle), expected, `${name}: named page contract fails`);
}
ok('Notes deliberate-break controls fail the named page contracts');

for (const change of [data => { data.articles[0].date = null; }, data => { data.articles = []; }]) {
  const data = clone(fixture); change(data);
  assert.equal((await render(data)).outputs.size, 0);
  const routes = publishedNoteRoutes(data); assert.deepEqual(routes, []);
  for (const name of ['header', 'footer']) {
    const partial = name === 'header' ? header : footer;
    const html = patchPartial(`<!-- site-${name}:start --><!-- site-${name}:end -->`, name, partial, 'index', routes);
    assert.ok(!html.includes('site.nav.notes'), `no published article: no ${name} Notes link`);
  }
  assert.ok(!sitemapXML(await read('sitemap.xml'), meta, routes).includes('/notes'), 'no published Notes: stale sitemap routes removed');
}
ok('null date and empty inventory omit pages, navigation and sitemap routes');

const two = clone(fixture), newer = clone(two.articles[0]);
newer.id = 'newer'; newer.date = '2027-01-02'; newer.en.slug = 'newer-en'; newer.de.slug = 'newer-de';
two.articles.push(newer);
const twoBodies = new Map(fixtureBodies); for (const lang of ['en', 'de']) twoBodies.set(`newer.${lang}`, fixtureBodies.get(`five-minute-check.${lang}`));
const newerOutput = await render(two, { bodies: twoBodies });
assert.ok(newerOutput.outputs.get('notes.html').indexOf('href="/notes/newer-en"') < newerOutput.outputs.get('notes.html').indexOf('href="/notes/five-minute-website-check-before-january"'));
assert.ok(newerOutput.outputs.get('notes/newer-en.html').includes('2 January 2027'));
assert.equal(nodes(newerOutput.outputs.get('notes.html')).filter(node => cls(node, 'site-note-first')).length, 1);
assert.equal(nodes(newerOutput.outputs.get('notes.html')).filter(node => cls(node, 'site-note-row')).length, 1);
two.articles[1].date = '2026-12-17';
const tied = await render(two, { bodies: twoBodies });
assert.ok(tied.outputs.get('notes.html').indexOf('href="/notes/five-minute-website-check-before-january"') < tied.outputs.get('notes.html').indexOf('href="/notes/newer-en"'));
ok('two articles sort newest first, preserve file order on ties and keep one feature');

const three = clone(fixture);
for (const [id, date] of [['later-one', '2026-12-16'], ['later-two', '2026-12-15']]) {
  const article = clone(three.articles[0]);
  article.id = id; article.date = date; article.en.slug = `${id}-en`; article.de.slug = `${id}-de`;
  three.articles.push(article);
}
const threeBodies = new Map(fixtureBodies);
for (const id of ['later-one', 'later-two']) for (const lang of ['en', 'de']) threeBodies.set(`${id}.${lang}`, fixtureBodies.get(`five-minute-check.${lang}`));
function validateNoteRows(html, file) {
  const rows = nodes(html).filter(node => node.tag === 'article' && cls(node, 'site-note-row'));
  assert.equal(rows.length, 2, `${file}: two later article rows`);
  for (const [index, row] of rows.entries()) {
    const contents = all(row).filter(node => node.type === 'element');
    assert.equal(contents.filter(node => node.tag === 'a').length, 1, `${file}: row has one link`);
    const link = contents.find(node => node.tag === 'a');
    assert.equal(link.attrs.href, `/${file.startsWith('de/') ? 'de/' : ''}notes/later-${index ? 'two' : 'one'}-${file.startsWith('de/') ? 'de' : 'en'}`, `${file}: row article destination`);
    assert.equal(contents.filter(node => node.tag === 'h2').length, 1, `${file}: row has heading`);
    assert.equal(contents.filter(node => node.tag === 'time').length, 1, `${file}: row has date`);
    const date = contents.find(node => node.tag === 'time');
    assert.equal(date.attrs.datetime, `2026-12-${16 - index}`, `${file}: row date value`);
    assert.ok(text(date).trim(), `${file}: row date visible`);
    assert.ok(contents.some(node => cls(node, 'site-note-meta') && /\b[1-9]\d* (?:min read|Min\. Lesezeit)/.test(text(node))), `${file}: row has reading time`);
    for (const part of contents.filter(node => ['h2', 'time', 'img'].includes(node.tag))) assert.ok(all(link).includes(part), `${file}: row content inside its link`);
    const pictures = contents.filter(node => node.tag === 'img');
    assert.equal(pictures.length, 1, `${file}: row has one picture`);
    assert.equal(pictures[0].attrs.loading, 'lazy', `${file}: row picture lazy`);
    assert.equal(pictures[0].attrs.alt, '', `${file}: row picture decorative`);
  }
}
const threeOutput = await render(three, { bodies: threeBodies });
for (const file of ['notes.html', 'de/notes.html']) validateNoteRows(threeOutput.outputs.get(file), file);
assert.throws(() => validateNoteRows(threeOutput.outputs.get('notes.html').replace(/(<article class="site-note-row">[\s\S]*?)<time\b[^>]*>[\s\S]*?<\/time>/, '$1'), 'notes.html'), /date/);
const signupThree = clone(three); signupThree.signup = true;
const signupThreeOutput = await render(signupThree, { bodies: threeBodies });
for (const [file, html] of signupThreeOutput.outputs) {
  const signupSection = nodes(html).find(node => node.tag === 'section' && cls(node, 'site-note-signup'));
  assert.ok(signupSection, `${file}: Notes signup`);
  const layout = elementChildren(signupSection).find(node => cls(node, 'site-faq'));
  assert.ok(layout, `${file}: Notes signup uses two-column layout`);
  assert.equal(elementChildren(layout).filter(node => node.tag === 'div').length, 2, `${file}: Notes signup has two columns`);
}
const css = (await read('site.css')).replace(/\/\*[\s\S]*?\*\//g, ''), builder = await read('scripts/build-notes.mjs');
const selectors = [...css.matchAll(/([^{}]+)\{[^{}]*\}/g)].map(match => match[1]).join('\n');
for (const name of new Set([...builder.matchAll(/\bsite-note-[a-z-]+\b/g)].map(match => match[0]))) {
  assert.match(selectors, new RegExp(`\\.${name}(?![\\w-])`), `site.css has a rule for ${name}`);
}
assert.match(css, /body\.site \.site-faq \{ display: grid; grid-template-columns: minmax\(0, 4fr\) minmax\(0, 8fr\);/, 'signup layout has two grid columns');
assert.match(css, /body\.site \.site-note-row a \{ display: grid; grid-template-columns: minmax\(0, 5fr\) minmax\(0, 7fr\);/, 'later article row has picture and text columns');
assert.match(css, /body\.site \.site-note-row img \{[^{}]*aspect-ratio: 3\/2;/, 'later article picture is 3:2');
assert.match(css, /@media \(max-width: 719px\) \{ body\.site \.site-note-row a \{ grid-template-columns: 1fr;/, 'later article rows stack below 720px');
ok('three-article rows, signup columns and Notes CSS contracts reject missing dates');

for (const [field, value] of [['date', '2026-02-30'], ['date', 'no-date'], ['date', ''], ['date', undefined], ['id', ''], ['author', ''], ['image', '']]) {
  const data = clone(fixture); data.articles[0][field] = value;
  await assert.rejects(render(data), new RegExp(field), `invalid ${field}`);
}
for (const lang of ['en', 'de']) for (const field of ['slug', 'title', 'metaTitle', 'description', 'imageAlt']) {
  const data = clone(fixture); data.articles[0][lang][field] = '';
  await assert.rejects(render(data), new RegExp(`five-minute-check.*${lang}\\.${field}`));
}
for (const slug of ['Bad-Slug', 'with space', '../escape']) {
  const data = clone(fixture); data.articles[0].en.slug = slug;
  await assert.rejects(render(data), /five-minute-check.*en\.slug/);
}
const missingBody = new Map(fixtureBodies); missingBody.delete('five-minute-check.de');
await assert.rejects(render(fixture, { bodies: missingBody }), /five-minute-check.*de\.body/);
const emptyBody = new Map(fixtureBodies); emptyBody.set('five-minute-check.de', ' \n ');
await assert.rejects(render(fixture, { bodies: emptyBody }), /five-minute-check.*de\.body/);
const missingAsset = new Set(assets); missingAsset.delete('assets/img/site/note-five-minute-check-share-de.jpg');
await assert.rejects(render(fixture, { assets: missingAsset }), /five-minute-check.*picture/);
await render(two, { bodies: twoBodies });
const duplicate = clone(two); duplicate.articles[1].en.slug = duplicate.articles[0].en.slug;
assert.notDeepEqual(duplicate, two, 'duplicate slug mutation changes its target');
await assert.rejects(render(duplicate, { bodies: twoBodies }), /newer.*(?:duplicate.*en\.slug|en\.slug.*duplicate)/);
const duplicateID = clone(two); duplicateID.articles[1].id = 'five-minute-check';
assert.notDeepEqual(duplicateID, two, 'duplicate id mutation changes its target');
await assert.rejects(render(duplicateID, { bodies: twoBodies }), /five-minute-check.*(?:duplicate.*id|id.*duplicate)/);
const same = clone(fixture); same.articles[0].de.slug = same.articles[0].en.slug;
assert.equal((await render(same)).outputs.size, 4, 'same slug in different languages is valid');
const shortBodies = new Map([['five-minute-check.en', '<p>One word.</p>'], ['five-minute-check.de', '<p>Ein Wort.</p>']]);
assert.ok((await render(fixture, { bodies: shortBodies })).outputs.get(enArticle).includes('1 min read'), 'reading time is at least one minute');
ok('bad dates, missing fields/body/picture, duplicate ids/slugs and malformed slugs reject with field names');

const signup = clone(fixture); signup.signup = true;
const signupOutput = await render(signup);
for (const [file, html] of signupOutput.outputs) {
  const lang = file.startsWith('de/') ? 'de' : 'en', form = lang === 'de' ? 'SMXuO75WRd6cCwOWYIMp' : 'UwfKQixnxsZ1hc5os6FX';
  const gate = nodes(html).find(node => cls(node, 'gk-consent-gate'));
  assert.ok(gate); assert.equal(gate.attrs['data-consent-src'], `https://link.gamperklimmek.com/widget/form/${form}`);
  assert.equal(gate.attrs['data-consent-form-id'], form); assert.equal(gate.attrs['data-consent-id'], `inline-${form}`); assert.equal(gate.attrs['data-consent-height'], '460');
  assert.ok(gate.attrs['data-consent-title']);
  assert.ok(html.indexOf('gk-consent-gate') < html.indexOf('id="close"'));
  assert.ok(html.includes(signup.ui[lang]['signup.h2'])); assert.ok(html.includes(signup.ui[lang]['signup.text']));
}
const special = clone(fixture), title = 'Tea & "quotes" </script> and Jess\'s $& notes';
for (const lang of ['en', 'de']) special.articles[0][lang].title = title;
for (const [file, html] of (await render(special)).outputs) {
  const data = jsonld(html), graph = data['@graph'] ?? [data], post = graph.find(value => value['@type'] === 'BlogPosting') ?? graph.find(value => value['@type'] === 'Blog').blogPost[0];
  assert.equal(post.headline, title, file);
  const script = nodes(html).find(node => node.tag === 'script' && node.attrs.type === 'application/ld+json').children.map(node => node.value).join('');
  assert.ok(script.includes('\\u003c/script>')); assert.ok(!script.includes('<'));
}
ok('signup uses the existing consent gate; special-character JSON-LD remains one parseable element');

const routes = publishedNoteRoutes(fixture);
assert.equal(rewriteURL('/notes/five-minute-website-check-before-january?from=body#part', 'de', Object.keys(meta.pages), meta.origin, true, routes), '/de/notes/5-minuten-website-check-vor-dem-neuen-jahr?from=body#part');
assert.equal(rewriteURL('/de/notes/5-minuten-website-check-vor-dem-neuen-jahr', 'en', Object.keys(meta.pages), meta.origin, true, routes), '/notes/five-minute-website-check-before-january');
assert.equal(rewriteURL('/notes', 'fr', Object.keys(meta.pages), meta.origin, true, routes), '/notes');
for (const [file, html] of built.outputs) for (const node of nodes(html)) {
  const href = node.attrs.href; if (node.tag !== 'a' || !href || href.startsWith('#')) continue;
  const url = new URL(href, meta.origin); if (url.origin !== meta.origin) continue;
  const target = url.pathname === '/' ? 'index' : url.pathname.slice(1), candidates = [target, `${target}.html`, `${target}/index.html`];
  assert.ok(candidates.some(name => built.outputs.has(name) || existsSync(path.join(root, name))), `${file}: internal link ${href}`);
  if (url.hash) {
    const name = candidates.find(name => built.outputs.has(name) || existsSync(path.join(root, name)));
    const destination = built.outputs.get(name) ?? await read(name);
    assert.ok(nodes(destination).some(node => node.attrs.id === decodeURIComponent(url.hash.slice(1))), `${file}: internal fragment ${href}`);
  }
}
function jpegDimensions(buffer) {
  let offset = 2;
  while (offset < buffer.length) {
    if (buffer[offset++] !== 0xff) continue;
    const marker = buffer[offset++];
    if ([0xc0, 0xc1, 0xc2].includes(marker)) return [buffer.readUInt16BE(offset + 5), buffer.readUInt16BE(offset + 3)];
    offset += buffer.readUInt16BE(offset);
  }
  throw new Error('JPEG has no size frame');
}
for (const lang of ['en', 'de']) assert.deepEqual(jpegDimensions(await readFile(path.join(root, `assets/img/site/note-five-minute-check-share-${lang}.jpg`))), [1200, 630]);
const renderedContent = await renderContent();
validateRenderedNotes(notes, renderedContent);
for (const [file, html] of renderedContent.outputs) assert.ok((await read(file)) === html, `${file}: repository equals build output`);
ok('localized route pairs, internal destinations/fragments and 1200×630 share pictures');

// Temporary fixtures stay inside the allowed worktree and are always removed.
const temp = await mkdtemp(path.join(root, 'scripts/notes/.check-'));
try {
  const files = ['index.html', 'websites.html', 'work.html', 'story.html', 'ai.html', 'operators.html', 'calculator.html', 'legal.html', 'resources.html', '404.html', 'event-quiz.html', 'sitemap.xml', 'i18n.js', 'site.js', 'site.css', 'fonts.css', 'currency.js', 'cookie-consent.js', 'scripts/build-lang-pages.mjs', 'scripts/build-notes.mjs', 'scripts/check-lang-pages.mjs', 'scripts/lang-meta.json', 'scripts/lang-bindings.json', 'scripts/site-copy.json', 'scripts/partials/header.html', 'scripts/partials/footer.html'];
  for (const file of [...files, ...assets]) { await mkdir(path.dirname(path.join(temp, file)), { recursive: true }); await copyFile(path.join(root, file), path.join(temp, file)); }
  // The build harness has its own input too: it must never inherit today's Notes.
  await mkdir(path.join(temp, 'scripts/notes'), { recursive: true });
  await writeFile(path.join(temp, 'scripts/notes/index.json'), JSON.stringify(fixture));
  for (const lang of ['en', 'de']) await writeFile(path.join(temp, `scripts/notes/five-minute-check.${lang}.html`), fixtureBodies.get(`five-minute-check.${lang}`));
  const build = expected => {
    const result = spawnSync(process.execPath, ['scripts/build-lang-pages.mjs'], { cwd: temp, encoding: 'utf8' });
    assert.equal(result.status === 0, expected, result.stderr || result.stdout);
    return result.stderr + result.stdout;
  };
  build(true);
  const publishedDEIndex = await readFile(path.join(temp, 'de/notes.html'), 'utf8');
  const snapshotCheck = () => spawnSync(process.execPath, ['scripts/check-lang-pages.mjs'], { cwd: temp, encoding: 'utf8' });
  assert.equal(snapshotCheck().status, 0, 'temporary snapshot check positive control');
  const articlePath = path.join(temp, deArticle), intact = await readFile(articlePath, 'utf8');
  await writeFile(articlePath, intact.replace('Jessica Gamper', 'Jessica Gampex'));
  let damaged = snapshotCheck();
  assert.notEqual(damaged.status, 0, 'check-lang-pages rejects a changed character before rebuilding');
  assert.match(damaged.stderr, /generator is not deterministic: de\/notes\//);
  await rm(articlePath);
  damaged = snapshotCheck();
  assert.notEqual(damaged.status, 0, 'check-lang-pages rejects a missing article before rebuilding');
  assert.match(damaged.stderr, /missing generated file before deterministic rebuild: de\/notes\//);
  ok('check-lang-pages catches damaged and missing DE articles before its builder can repair them');
  await writeFile(path.join(temp, 'notes/keep.html'), '<p>Unmarked owner file</p>');
  await mkdir(path.join(temp, 'notes/nested')); await writeFile(path.join(temp, 'notes/nested/keep.html'), '<!-- gkc-notes --><p>Nested file</p>');
  const renamed = clone(fixture); renamed.articles[0].en.slug = 'renamed-en'; renamed.articles[0].de.slug = 'renamed-de';
  const put = data => writeFile(path.join(temp, 'scripts/notes/index.json'), JSON.stringify(data));
  await put(renamed); build(true);
  for (const file of [enArticle, deArticle]) assert.ok(!existsSync(path.join(temp, file)), `rename removes ${file}`);
  let sitemap = await readFile(path.join(temp, 'sitemap.xml'), 'utf8');
  assert.ok(!sitemap.includes('five-minute-website-check-before-january') && !sitemap.includes('5-minuten-website-check-vor-dem-neuen-jahr'));
  assert.ok(sitemap.includes('/notes/renamed-en') && sitemap.includes('/de/notes/renamed-de'));
  renamed.articles[0].date = null; await put(renamed); build(true);
  for (const file of ['notes.html', 'de/notes.html', 'notes/renamed-en.html', 'de/notes/renamed-de.html']) assert.ok(!existsSync(path.join(temp, file)), `unpublish removes ${file}`);
  assert.equal(await readFile(path.join(temp, 'notes/keep.html'), 'utf8'), '<p>Unmarked owner file</p>');
  assert.ok(existsSync(path.join(temp, 'notes/nested/keep.html')), 'cleanup is not recursive');
  sitemap = await readFile(path.join(temp, 'sitemap.xml'), 'utf8'); assert.ok(!sitemap.includes('/notes'));
  for (const file of ['index.html', 'de/index.html', 'fr/index.html']) assert.ok(!(await readFile(path.join(temp, file), 'utf8')).includes('site.nav.notes'));
  assert.equal(snapshotCheck().status, 0, 'unpublished snapshot check positive control');
  await writeFile(path.join(temp, 'de/notes.html'), publishedDEIndex);
  damaged = snapshotCheck();
  assert.notEqual(damaged.status, 0, 'check-lang-pages rejects a stale DE index even with no published routes');
  assert.match(damaged.stderr, /generator is not deterministic: de\/notes\.html/);
  assert.ok(!existsSync(path.join(temp, 'de/notes.html')), 'builder removes the stale owned index after the snapshot detects it');
  renamed.articles[0].date = '2026-12-17'; await put(renamed);
  await writeFile(path.join(temp, 'notes/renamed-en.html'), '<p>Collision must survive</p>');
  assert.match(build(false), /notes\/renamed-en\.html/);
  assert.equal(await readFile(path.join(temp, 'notes/renamed-en.html'), 'utf8'), '<p>Collision must survive</p>');
  ok('publish → rename → unpublish cleans owned pages/routes; stale DE index is detected; unmarked collision stops');
} finally { await rm(temp, { recursive: true, force: true }); }
console.log(`Notes checks passed (${passed} groups).`);
