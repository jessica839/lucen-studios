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
const render = (data = notes, extra = {}) => renderNotes({ root, notes: clone(data), bodies: new Map(bodies), assets: new Set(assets), meta, bindings, translations, header, footer, ...extra });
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
assert.deepEqual(publishedNoteRoutes(notes), expectedRoutes);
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
for (const [file, html] of built.outputs) {
  validatePage(html, file);
}
ok('literal canonicals, alternates, dates, 3-minute reading time, share pictures, schema and actions');

for (const [name, mutation, expected] of [
  ['missing German alternate', html => html.replace(/<link rel="alternate" hreflang="de"[^>]*>/, ''), /alternates/],
  ['French alternate', html => html.replace('</head>', '<link rel="alternate" hreflang="fr" href="https://www.gamperklimmek.com/fr"></head>'), /alternates/],
  ['wrong German lang', html => html.replace('lang="de"', 'lang="en"'), /lang/],
  ['date shifted', html => html.replace('17. Dezember 2026', '18. Dezember 2026'), /date/],
  ['form while signup false', html => html.replace('</main>', '<div data-consent-src="https://link.gamperklimmek.com/widget/form/forbidden"></div></main>'), /signup false/],
  ['menu Notes missing', html => html.replace(/(<nav class="site-menu"[\s\S]*?)<a data-i18n="site.nav.notes"[^>]*>[^<]*<\/a>/, '$1'), /Notes in nav/]
]) assert.throws(() => validatePage(mutation(built.outputs.get(deArticle)), deArticle), expected, name);
ok('Notes deliberate-break controls fail the named page contracts');

for (const change of [data => { data.articles[0].date = null; }, data => { data.articles = []; }]) {
  const data = clone(notes); change(data);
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

const two = clone(notes), newer = clone(two.articles[0]);
newer.id = 'newer'; newer.date = '2027-01-02'; newer.en.slug = 'newer-en'; newer.de.slug = 'newer-de';
two.articles.push(newer);
const twoBodies = new Map(bodies); for (const lang of ['en', 'de']) twoBodies.set(`newer.${lang}`, bodies.get(`five-minute-check.${lang}`));
const newerOutput = await render(two, { bodies: twoBodies });
assert.ok(newerOutput.outputs.get('notes.html').indexOf('href="/notes/newer-en"') < newerOutput.outputs.get('notes.html').indexOf('href="/notes/five-minute-website-check-before-january"'));
assert.ok(newerOutput.outputs.get('notes/newer-en.html').includes('2 January 2027'));
assert.equal(nodes(newerOutput.outputs.get('notes.html')).filter(node => cls(node, 'site-note-first')).length, 1);
assert.equal(nodes(newerOutput.outputs.get('notes.html')).filter(node => cls(node, 'site-note-row')).length, 1);
two.articles[1].date = '2026-12-17';
const tied = await render(two, { bodies: twoBodies });
assert.ok(tied.outputs.get('notes.html').indexOf('href="/notes/five-minute-website-check-before-january"') < tied.outputs.get('notes.html').indexOf('href="/notes/newer-en"'));
ok('two articles sort newest first, preserve file order on ties and keep one feature');

const three = clone(notes);
for (const [id, date] of [['later-one', '2026-12-16'], ['later-two', '2026-12-15']]) {
  const article = clone(three.articles[0]);
  article.id = id; article.date = date; article.en.slug = `${id}-en`; article.de.slug = `${id}-de`;
  three.articles.push(article);
}
const threeBodies = new Map(bodies);
for (const id of ['later-one', 'later-two']) for (const lang of ['en', 'de']) threeBodies.set(`${id}.${lang}`, bodies.get(`five-minute-check.${lang}`));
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
  const data = clone(notes); data.articles[0][field] = value;
  await assert.rejects(render(data), new RegExp(field), `invalid ${field}`);
}
for (const lang of ['en', 'de']) for (const field of ['slug', 'title', 'metaTitle', 'description', 'imageAlt']) {
  const data = clone(notes); data.articles[0][lang][field] = '';
  await assert.rejects(render(data), new RegExp(`five-minute-check.*${lang}\\.${field}`));
}
for (const slug of ['Bad-Slug', 'with space', '../escape']) {
  const data = clone(notes); data.articles[0].en.slug = slug;
  await assert.rejects(render(data), /five-minute-check.*en\.slug/);
}
const missingBody = new Map(bodies); missingBody.delete('five-minute-check.de');
await assert.rejects(render(notes, { bodies: missingBody }), /five-minute-check.*de\.body/);
const emptyBody = new Map(bodies); emptyBody.set('five-minute-check.de', ' \n ');
await assert.rejects(render(notes, { bodies: emptyBody }), /five-minute-check.*de\.body/);
const missingAsset = new Set(assets); missingAsset.delete('assets/img/site/note-five-minute-check-share-de.jpg');
await assert.rejects(render(notes, { assets: missingAsset }), /five-minute-check.*picture/);
const duplicate = clone(two); duplicate.articles[1].en.slug = duplicate.articles[0].en.slug;
await assert.rejects(render(duplicate, { bodies: twoBodies }), /newer.*(?:duplicate.*en\.slug|en\.slug.*duplicate)/);
duplicate.articles[1].id = 'five-minute-check';
await assert.rejects(render(duplicate, { bodies: twoBodies }), /five-minute-check.*(?:duplicate.*id|id.*duplicate)/);
const same = clone(notes); same.articles[0].de.slug = same.articles[0].en.slug;
assert.equal((await render(same)).outputs.size, 4, 'same slug in different languages is valid');
const shortBodies = new Map([['five-minute-check.en', '<p>One word.</p>'], ['five-minute-check.de', '<p>Ein Wort.</p>']]);
assert.ok((await render(notes, { bodies: shortBodies })).outputs.get(enArticle).includes('1 min read'), 'reading time is at least one minute');
ok('bad dates, missing fields/body/picture, duplicate ids/slugs and malformed slugs reject with field names');

const signup = clone(notes); signup.signup = true;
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
const special = clone(notes), title = 'Tea & "quotes" </script> and Jess\'s $& notes';
for (const lang of ['en', 'de']) special.articles[0][lang].title = title;
for (const [file, html] of (await render(special)).outputs) {
  const data = jsonld(html), graph = data['@graph'] ?? [data], post = graph.find(value => value['@type'] === 'BlogPosting') ?? graph.find(value => value['@type'] === 'Blog').blogPost[0];
  assert.equal(post.headline, title, file);
  const script = nodes(html).find(node => node.tag === 'script' && node.attrs.type === 'application/ld+json').children.map(node => node.value).join('');
  assert.ok(script.includes('\\u003c/script>')); assert.ok(!script.includes('<'));
}
ok('signup uses the existing consent gate; special-character JSON-LD remains one parseable element');

const routes = publishedNoteRoutes(notes);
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
for (const [file, html] of built.outputs) assert.ok((await read(file)) === html, `${file}: repository equals build output`);
ok('localized route pairs, internal destinations/fragments and 1200×630 share pictures');

// Temporary fixtures stay inside the allowed worktree and are always removed.
const temp = await mkdtemp(path.join(root, 'scripts/notes/.check-'));
try {
  const files = ['index.html', 'websites.html', 'work.html', 'story.html', 'ai.html', 'operators.html', 'calculator.html', 'legal.html', 'resources.html', '404.html', 'event-quiz.html', 'sitemap.xml', 'i18n.js', 'site.js', 'site.css', 'fonts.css', 'currency.js', 'cookie-consent.js', 'scripts/build-lang-pages.mjs', 'scripts/build-notes.mjs', 'scripts/check-lang-pages.mjs', 'scripts/lang-meta.json', 'scripts/lang-bindings.json', 'scripts/site-copy.json', 'scripts/partials/header.html', 'scripts/partials/footer.html', 'scripts/notes/index.json', 'scripts/notes/five-minute-check.en.html', 'scripts/notes/five-minute-check.de.html'];
  for (const file of [...files, ...assets]) { await mkdir(path.dirname(path.join(temp, file)), { recursive: true }); await copyFile(path.join(root, file), path.join(temp, file)); }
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
  const renamed = clone(notes); renamed.articles[0].en.slug = 'renamed-en'; renamed.articles[0].de.slug = 'renamed-de';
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
