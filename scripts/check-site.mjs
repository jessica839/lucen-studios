#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import {
  parseHTML, serialize, decode, localizeAction, loadSiteCopy,
  assertEnglishCopyDrift, patchPartial, stampLocalAssetVersions
} from './build-lang-pages.mjs';

const root = new URL('../', import.meta.url);
const read = name => readFile(new URL(name, root), 'utf8');
const origin = 'https://www.gamperklimmek.com';
const finished = ['index']; // Part B extends this one list to the five core pages.
const languages = ['en', 'de', 'fr'];
const meta = JSON.parse(await read('scripts/lang-meta.json'));
const pages = Object.keys(meta.pages);
const copy = JSON.parse(await read('scripts/site-copy.json')).copy;
const assetHashes = Object.fromEntries(await Promise.all(['site.js', 'currency.js', 'cookie-consent.js', 'site.css'].map(async name => [name, createHash('sha256').update(await readFile(new URL(name, root))).digest('hex').slice(0, 10)])));
const all = node => [node, ...(node.children ?? []).flatMap(all)];
const elements = node => all(node).filter(item => item.type === 'element');
const content = node => node.type === 'text' ? decode(node.value) : (node.children ?? []).map(content).join('');
const norm = value => decode(value).replace(/\s+/g, ' ').trim();
const cls = (node, name) => (node.attrs?.class ?? '').split(/\s+/).includes(name);
const one = (nodes, predicate, message) => {
  const found = nodes.filter(predicate);
  assert.equal(found.length, 1, message);
  return found[0];
};
const route = (page, lang) => (lang === 'en' ? '' : '/' + lang) + (page === 'index' ? (lang === 'en' ? '/' : '') : '/' + page);
const filename = (page, lang) => `${lang === 'en' ? '' : lang + '/'}${page}.html`;
const documents = new Map();
for (const page of finished) for (const lang of languages) documents.set(route(page, lang), await read(filename(page, lang)));

const sections = [
  ['hero', 'home.h1'], ['offers', 'home.offers.h2'], ['work', 'home.work.h2'],
  ['quotes', 'quote.nico'], ['process', 'home.process.h2'], ['check', 'home.check.h2'],
  ['ai', 'home.ai.h2'], ['jess', 'home.jess.h2'], ['questions', 'site.faq.h2'], ['close', 'close.h2']
];
const requiredKeys = Object.keys(copy).filter(key => /^(home\.|quote\.|site\.nav\.|site\.footer\.|close\.)/.test(key)).concat([
  'site.skip', 'site.cta.book', 'site.cta.check', 'site.cta.check_note', 'site.price.from', 'site.portrait.alt',
  'site.offer.lp.name', 'site.offer.wr.name', 'site.offer.xl.name', 'site.offer.fixed', 'site.offer.quote',
  'site.step1', 'site.step2', 'site.step3', 'site.step4', 'site.faq.h2',
  ...['ja', 'xolo', 'pst', 'psm'].flatMap(key => [`project.${key}.short`, `project.${key}.alt`]),
  ...['call', 'time', 'ai', 'own', 'business'].flatMap(key => [`faq.${key}.q`, `faq.${key}.a`])
]);
function expectedAction(kind, position, lang) {
  const path = kind === 'book'
    ? `https://link.gamperklimmek.com/widget/bookings/${lang === 'de' ? '30min_gespraech' : '30min_conversation'}`
    : `https://audit.gamperklimmek.com/${lang === 'de' ? 'de/' : ''}`;
  return path + '?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-' + position +
    (lang === 'en' ? '' : '-' + lang) + (kind === 'book' && lang === 'de' ? '&lang=de' : '');
}

export function checkPage(html, lang, page = 'index') {
  const tree = parseHTML(html), nodes = elements(tree), label = `${lang}/${page}`;
  const main = one(nodes, n => n.tag === 'main' && n.attrs.id === 'main', `${label}: main#main`);
  one(nodes, n => n.tag === 'h1', `${label}: one h1`);
  const header = one(nodes, n => cls(n, 'site-header'), `${label}: header`);
  one(nodes, n => cls(n, 'site-footer'), `${label}: footer`);
  const bar = one(nodes, n => cls(n, 'site-bar'), `${label}: phone bar`);
  assert.ok(Object.hasOwn(bar.attrs, 'inert'), `${label}: hidden bar starts inert`);
  assert.ok(!/Matthias/i.test(html), `${label}: no Matthias`);
  if (lang === 'de') assert.ok(!html.includes('ß'), `${label}: Swiss German`);
  assert.ok(!nodes.some(n => n.tag === 'script' && /(?:^|\/)i18n\.js(?:\?|$)/.test(n.attrs.src ?? '')), `${label}: no i18n.js`);
  for (const script of ['site.js', 'currency.js', 'cookie-consent.js']) {
    const n = one(nodes, n => n.tag === 'script' && (n.attrs.src ?? '').startsWith('/' + script + '?v='), `${label}: ${script}`);
    assert.ok(Object.hasOwn(n.attrs, 'defer'), `${label}: deferred ${script}`);
    assert.equal(n.attrs.src, `/${script}?v=${assetHashes[script]}`, `${label}: script hash`);
  }
  one(nodes, n => n.tag === 'link' && n.attrs.rel === 'stylesheet' && n.attrs.href === `/site.css?v=${assetHashes['site.css']}`, `${label}: site stylesheet`);
  assert.ok(!nodes.some(n => Object.hasOwn(n.attrs, 'onclick')), `${label}: no inline click handlers`);

  const links = nodes.filter(n => n.tag === 'a' && n.attrs.href);
  for (const [kind, host, positions] of [
    ['book', 'link.gamperklimmek.com', ['nav', 'menu', 'hero', 'bar', 'close']],
    ['check', 'audit.gamperklimmek.com', ['menu', 'hero', 'check', 'close']]
  ]) {
    const actual = links.filter(n => new URL(n.attrs.href, origin).hostname === host)
      .map(n => [new URL(n.attrs.href, origin).searchParams.get('utm_content'), n.attrs.href]).sort();
    const expected = positions.map(position => [`home-${position}${lang === 'en' ? '' : '-' + lang}`, expectedAction(kind, position, lang)]).sort();
    assert.deepEqual(actual, expected, `${label}: exact ${kind} action set`);
    for (const n of links.filter(n => new URL(n.attrs.href, origin).hostname === host)) {
      assert.equal(cls(n, 'site-button'), kind === 'book', `${label}: action presentation`);
      assert.ok(!n.attrs.target, `${label}: same-tab action`);
    }
  }
  for (const name of ['site-nav', 'site-menu']) {
    const nav = one(elements(header), n => cls(n, name), `${label}: ${name}`);
    for (const [target, key] of [['websites', 'websites'], ['work', 'work'], ['story', 'about'], ['ai', 'ai']]) {
      const link = one(elements(nav), n => n.tag === 'a' && n.attrs['data-i18n'] === `site.nav.${key}`, `${label}: ${name} ${key}`);
      assert.equal(link.attrs.href, pages.includes(target) ? route(target, lang) : '/' + target, `${label}: menu path`);
    }
  }
  for (const language of languages) {
    const localized = elements(header).filter(n => n.tag === 'a' && n.attrs.hreflang === language);
    assert.equal(localized.length, 2, `${label}: desktop and phone language links`);
    for (const link of localized) {
      assert.equal(link.attrs.lang, language, `${label}: language lang attribute`);
      assert.equal(link.attrs.href, route(page, language), `${label}: language path`);
      assert.equal(content(link), language.toUpperCase(), `${label}: language label`);
      assert.equal(link.attrs['aria-current'], language === lang ? 'true' : undefined, `${label}: language aria-current`);
    }
  }
  const pageSections = elements(main).filter(n => n.tag === 'section');
  assert.equal(pageSections.length, sections.length, `${label}: section count`);
  sections.forEach(([id, key], index) => {
    assert.equal(pageSections[index].attrs.id, id, `${label}: section order`);
    one(elements(pageSections[index]), n => n.attrs['data-i18n'] === key && (id === 'quotes' || n.tag === (id === 'hero' ? 'h1' : 'h2')), `${label}: section heading ${key}`);
  });
  for (const key of requiredKeys) assert.ok(nodes.some(n => n.attrs['data-i18n'] === key), `${label}: required copy key ${key}`);
  for (const node of nodes.filter(n => Object.hasOwn(copy, n.attrs['data-i18n']))) {
    const key = node.attrs['data-i18n'];
    const actual = node.attrs['data-i18n-attr'] ? node.attrs[node.attrs['data-i18n-attr']] : node.children.map(serialize).join('');
    assert.equal(norm(actual ?? ''), norm(copy[key][lang]), `${label}: exact copy ${key}`);
  }
  const prices = nodes.filter(n => Object.hasOwn(n.attrs, 'data-price-chf'));
  assert.deepEqual(prices.map(n => ['chf', 'eur', 'usd'].map(c => n.attrs['data-price-' + c])).sort(), [
    ['2900', '2900', '3400'], ['2900', '2900', '3400'], ['4900', '4900', '5700'], ['4900', '4900', '5700']
  ].sort(), `${label}: price table`);
  for (const price of prices) {
    assert.ok(!nodes.some(n => n.attrs['data-i18n'] && n !== price && elements(n).includes(price)), `${label}: price outside translation`);
    assert.equal(content(price), 'CHF\u00a0' + Number(price.attrs['data-price-chf']).toLocaleString('en-US').replaceAll(',', '’'), `${label}: static CHF price`);
  }
  for (const link of links) {
    const url = new URL(link.attrs.href, origin + route(page, lang));
    const target = url.pathname.replace(/\.html$/, '').replace(/\/index$/, '').replace(/\/$/, '') || '/';
    if (url.origin !== origin || !url.hash || !documents.has(target)) continue;
    const targetHTML = target === route(page, lang) ? html : documents.get(target);
    assert.ok(elements(parseHTML(targetHTML)).some(n => n.attrs.id === decodeURIComponent(url.hash.slice(1))), `${label}: fragment target ${link.attrs.href}`);
  }
  if (lang === 'en') assertEnglishCopyDrift(html, page, copy);
}

let mutations = 0;
for (const page of finished) for (const lang of languages) {
  const html = documents.get(route(page, lang));
  checkPage(html, lang, page);
  const reject = (mutate, message) => {
    const tree = parseHTML(html); mutate(tree, elements(tree));
    assert.throws(() => checkPage(serialize(tree), lang, page), undefined, message);
    mutations++;
  };
  for (const name of ['site-header', 'site-menu', 'site-footer', 'site-bar']) reject((_, nodes) => { nodes.find(n => cls(n, name)).attrs.class = 'removed'; }, `removed ${name}`);
  reject((_, nodes) => { delete nodes.find(n => n.tag === 'main').attrs.id; }, 'missing main target');
  reject((tree) => { tree.children.push(parseHTML('<h1>Extra</h1>')); }, 'second h1');
  reject((tree) => { tree.children.push(parseHTML('<script src="/i18n.js"></script>')); }, 'runtime i18n');
  reject((tree) => { tree.children.push({type:'text',value:'Matthias'}); }, 'forbidden name');
  if (lang === 'de') reject((tree) => { tree.children.push({type:'text',value:'ß'}); }, 'German spelling');
  for (const node of elements(parseHTML(html)).filter(n => n.tag === 'a' && /https:\/\/(link|audit)\.gamperklimmek\.com/.test(n.attrs.href ?? ''))) {
    reject((_, nodes) => { nodes.find(n => n.attrs.href === node.attrs.href).attrs.href += '&extra=wrong'; }, 'action URL mutation');
    reject((_, nodes) => { nodes.find(n => n.attrs.href === node.attrs.href).attrs.href = '#main'; }, 'missing action');
  }
  for (const [id, key] of sections) {
    reject((_, nodes) => { const main = nodes.find(n => n.tag === 'main'); main.children = main.children.filter(n => n.attrs?.id !== id); }, `whole ${id} section removal`);
    reject((_, nodes) => { delete nodes.find(n => n.attrs['data-i18n'] === key).attrs['data-i18n']; }, `heading key ${key} removal`);
  }
  reject((_, nodes) => { const main = nodes.find(n => n.tag === 'main'); main.children.reverse(); }, 'section order');
  reject((_, nodes) => { nodes.find(n => n.attrs['data-price-chf']).attrs['data-price-usd'] = '1'; }, 'wrong price');
  reject((_, nodes) => { nodes.find(n => n.attrs['data-price-chf']).children = [{type:'text',value:'USD 1'}]; }, 'static currency');
  reject((_, nodes) => { nodes.find(n => n.attrs.href === '#main').attrs.href = '#missing'; }, 'missing fragment');
  reject((_, nodes) => { nodes.find(n => n.attrs['data-i18n'] === 'site.nav.websites').attrs.href = '/wrong'; }, 'wrong menu');
  reject((_, nodes) => { delete nodes.find(n => n.attrs.hreflang === lang && n.tag === 'a').attrs['aria-current']; }, 'language aria-current');
  reject((_, nodes) => { nodes.find(n => n.attrs['data-i18n'] === 'home.lead').children = [{type:'text',value:'Changed copy'}]; }, 'copy drift');
  reject((_, nodes) => { nodes.find(n => n.tag === 'a').attrs.onclick = 'return false'; }, 'inline click handler');
  reject((_, nodes) => { nodes.find(n => cls(n, 'site-button')).attrs.class = 'site-check-link'; }, 'booking button presentation');
  reject((_, nodes) => { nodes.find(n => (n.attrs.src ?? '').startsWith('/site.js')).attrs.src = '/site.js?v=stale'; }, 'stale script');
  reject((_, nodes) => { nodes.find(n => (n.attrs.href ?? '').startsWith('/site.css')).attrs.href = '/site.css?v=stale'; }, 'stale stylesheet');
  reject((_, nodes) => { delete nodes.find(n => (n.attrs.src ?? '').startsWith('/site.js')).attrs.defer; }, 'nondeferred site script');
  reject((_, nodes) => { delete nodes.find(n => cls(n, 'site-bar')).attrs.inert; }, 'focusable hidden bar');
}

// The old home is a real failing control, without mutating the worktree.
const oldHome = execFileSync('git', ['show', 'HEAD:index.html'], { cwd: root, encoding: 'utf8' });
if (!oldHome.includes('data-i18n="home.h1"')) assert.throws(() => checkPage(oldHome, 'en'), /main#main/);

const booking = 'https://link.gamperklimmek.com/widget/bookings/30min_conversation';
const audit = 'https://audit.gamperklimmek.com/';
for (const lang of ['de', 'fr']) for (const url of [booking, booking + '?foo=bar&utm_content=home-hero#end', audit, audit + '?foo=bar&utm_content=home-check#end']) {
  const result = localizeAction(url, lang);
  assert.equal(localizeAction(result, lang), result, 'idempotent action localization');
  const actual = new URL(result), before = new URL(url);
  assert.equal(actual.hash, before.hash);
  assert.equal(actual.searchParams.get('foo'), before.searchParams.get('foo'));
  assert.equal(actual.searchParams.get('utm_content'), before.searchParams.has('utm_content') ? before.searchParams.get('utm_content') + '-' + lang : null);
  assert.equal(actual.pathname, lang === 'de' ? (url.startsWith(booking) ? '/widget/bookings/30min_gespraech' : '/de/') : before.pathname);
  if (lang === 'de' && url.startsWith(booking)) assert.equal(actual.searchParams.get('lang'), 'de');
}
for (const url of ['https://example.com/?utm_content=hero', audit + 'other?utm_content=hero', booking + '-other?utm_content=hero', '/work', '#main', 'mailto:hello@example.com']) {
  for (const lang of languages) assert.equal(localizeAction(url, lang), url, 'other URLs stay unchanged');
}
assert.equal(localizeAction(booking + '?utm_content=', 'de'), booking.replace('conversation', 'gespraech') + '?utm_content=-de&lang=de');

const driftFixture = '<input data-i18n="site.nav.menu" data-i18n-attr="aria-label" aria-label="Menu" data-i18n-ph="site.footer.currency" placeholder="Currency">';
assertEnglishCopyDrift(driftFixture, 'fixture', copy);
for (const source of [driftFixture.replace('aria-label="Menu"', 'aria-label="wrong"'), driftFixture.replace('placeholder="Currency"', 'placeholder="wrong"')]) {
  assert.throws(() => assertEnglishCopyDrift(source, 'fixture', copy), /EN drift/);
}
assertEnglishCopyDrift('<p data-i18n="home.h1"> Your business is better than\n <em>its website.</em> </p>', 'fixture', copy);
assertEnglishCopyDrift('<p data-i18n="quote.nico.role">Managing Director &#38; Founder, Prime Job Consulting GmbH (translated from German)</p>', 'fixture', copy);
const dicts = { en: {}, de: {}, fr: {} };
await loadSiteCopy(dicts);
assert.equal(dicts.de['home.h1'], copy['home.h1'].de);
for (const lang of ['en', 'de', 'fr', 'es', 'it']) {
  const collision = { en: {}, de: {}, fr: {}, [lang]: { 'home.h1': 'collision' } };
  await assert.rejects(() => loadSiteCopy(collision), /already exists/);
}
const partial = await read('scripts/partials/header.html');
const marked = '<!-- site-header:start -->old<!-- site-header:end -->';
assert.equal(patchPartial('untouched', 'header', partial, 'index'), 'untouched');
for (const page of ['index', 'work', 'resources']) {
  const patched = patchPartial(marked, 'header', partial, page), nodes = elements(parseHTML(patched));
  for (const lang of languages) assert.ok(nodes.some(n => n.tag === 'a' && n.attrs.hreflang === lang && n.attrs.href === route(page === 'resources' ? 'index' : page, lang)));
  if (page === 'work') assert.equal(nodes.filter(n => n.attrs.href === '/work' && n.attrs['aria-current'] === 'page').length, 2);
  assert.ok(patched.includes(`utm_content=${page === 'index' ? 'home' : page}-nav`));
}
assert.throws(() => patchPartial('<!-- site-header:start -->', 'header', partial, 'index'), /unclosed/);

const hash = name => readFile(new URL(name, root)).then(bytes => createHash('sha256').update(bytes).digest('hex').slice(0,10));
const versionFixture = `<SCRIPT defer src='/site.js?v=old'></SCRIPT>\n<link href="/site.css?v=old" rel="stylesheet">\n<link href="/styles.css?v=2" rel="stylesheet">`;
const stamped = await stampLocalAssetVersions(versionFixture, origin);
assert.equal(stamped, versionFixture.replace('/site.js?v=old', '/site.js?v=' + await hash('site.js')).replace('/site.css?v=old', '/site.css?v=' + await hash('site.css')), 'versioning changes only URL bytes');
assert.equal(await stampLocalAssetVersions(stamped, origin), stamped);
for (const page of [...pages, 'resources', '404']) {
  const html = await read(`${page}.html`);
  for (const node of elements(parseHTML(html))) {
    const value = node.tag === 'script' ? node.attrs.src : node.tag === 'link' && (node.attrs.href ?? '').startsWith('/site.css') ? node.attrs.href : null;
    if (!value) continue;
    const url = new URL(value, origin);
    if (url.origin === origin) assert.equal(url.searchParams.get('v'), await hash(url.pathname.slice(1)), `${page}: current asset hash`);
  }
}
console.log(`Site checks passed: ${finished.length} finished core page in three languages; ${mutations} rejected mutations; actions, copy, sections, prices, fragments, partials and hashes.`);
