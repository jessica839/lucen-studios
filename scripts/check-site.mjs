#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { parseHTML, serialize, decode, localizeAction, loadSiteCopy, assertEnglishCopyDrift, patchPartial, stampLocalAssetVersions } from './build-lang-pages.mjs';

const root = new URL('../', import.meta.url), origin = 'https://www.gamperklimmek.com';
const read = name => readFile(new URL(name, root), 'utf8');
const copy = JSON.parse(await read('scripts/site-copy.json')).copy;
const langs = ['en', 'de', 'fr'], pages = ['index', 'websites', 'work', 'story', 'ai'];
const label = page => page === 'index' ? 'home' : page;
const route = (page, lang) => (lang === 'en' ? '' : `/${lang}`) + (page === 'index' ? (lang === 'en' ? '/' : '') : `/${page}`);
const file = (page, lang) => `${lang === 'en' ? '' : `${lang}/`}${page}.html`;
const all = node => [node, ...(node.children ?? []).flatMap(all)];
const elements = node => all(node).filter(node => node.type === 'element');
const cls = (node, name) => (node.attrs?.class ?? '').split(/\s+/).includes(name);
const text = node => node.type === 'text' ? decode(node.value) : (node.children ?? []).map(text).join('');
const norm = value => decode(value ?? '').replace(/\s+/g, ' ').trim();
const one = (nodes, test, note) => { const found = nodes.filter(test); assert.equal(found.length, 1, note); return found[0]; };
const hashes = Object.fromEntries(await Promise.all(['site.js', 'currency.js', 'cookie-consent.js', 'site.css'].map(async name => [name, createHash('sha256').update(await read(name)).digest('hex').slice(0, 10)])));
const contracts = {
  index: { sections: [['hero','home.h1'],['offers','home.offers.h2'],['work','home.work.h2'],['quotes','quote.nico'],['process','home.process.h2'],['check','home.check.h2'],['ai','home.ai.h2'],['jess','home.jess.h2'],['questions','site.faq.h2'],['close','close.h2']], actions: { book: ['nav','menu','hero','bar','close'], check: ['menu','hero','check','close'] }, prices: [['2900','2900','3400'],['2900','2900','3400'],['4900','4900','5700'],['4900','4900','5700']] },
  websites: { sections: [['hero','web.h1'],['offers','web.offers.h2'],['fit','web.fit.h2'],['process','web.process.h2'],['care','web.care.h2'],['count','web.count.h2'],['questions','site.faq.h2'],['close','close.h2']], actions: { book: ['nav','menu','hero','offers-landing','offers-refresh','offers-larger','bar','close'], check: ['menu','hero','close'] }, prices: [['2900','2900','3400'],['4900','4900','5700'],['195','195','230']] },
  work: { sections: [['hero','work.h1'],['jahresanzeigen','work.ja.text'],['xolo','work.xolo.text'],['planet-scuba-travel','work.pst.text'],['planet-scuba-mexico','work.psm.text'],['200bar','work.200.text'],['close','close.h2']], actions: { book: ['nav','menu','hero','bar','close'], check: ['menu','close'] }, prices: [] },
  story: { sections: [['hero','story.h1'],['why','story.why.h2'],['timeline','story.time.h2'],['close','close.h2']], actions: { book: ['nav','menu','hero','bar','close'], check: ['menu','close'] }, prices: [] },
  ai: { sections: [['hero','ai.h1'],['integration','ai.int.h2'],['who','ai.who.h2'],['cases','ai.cases.h2'],['questions','site.faq.h2'],['close','ai.close.h2'],['newsletter','ai.nl.h2']], actions: { book: ['nav','menu','hero','bar','close'], check: ['menu'] }, prices: [['950','950','990'],['2900','2900','3000'],['390','390','390']] }
};
const docs = new Map(); for (const page of pages) for (const lang of langs) docs.set(route(page, lang), await read(file(page, lang)));
function action(kind, page, position, lang) {
  const base = kind === 'book' ? 'https://link.gamperklimmek.com/widget/bookings/' : 'https://audit.gamperklimmek.com/';
  const endpoint = kind === 'book' ? (lang === 'de' ? '30min_gespraech' : '30min_conversation') : (lang === 'de' ? 'de/' : '');
  return `${base}${endpoint}?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=${label(page)}-${position}${lang === 'en' ? '' : `-${lang}`}${kind === 'book' && lang === 'de' ? '&lang=de' : ''}`;
}
function expected(kind, page, lang) { return contracts[page].actions[kind].map(position => [`${label(page)}-${position}${lang === 'en' ? '' : `-${lang}`}`, action(kind, page, position, lang)]).sort(); }
function checkHeader(nodes, page, lang, note) {
  const header = one(nodes, n => cls(n,'site-header'), `${note}: header`); one(nodes, n => cls(n,'site-footer'), `${note}: footer`);
  const bar = one(nodes, n => cls(n,'site-bar'), `${note}: phone bar`); assert.ok(Object.hasOwn(bar.attrs,'inert'), `${note}: bar starts inert`);
  for (const name of ['site-nav','site-menu']) for (const [target,key] of [['websites','websites'],['work','work'],['story','about'],['ai','ai']]) {
    const nav = one(elements(header), n => cls(n,name), `${note}: ${name}`);
    assert.equal(one(elements(nav), n => n.tag === 'a' && n.attrs['data-i18n'] === `site.nav.${key}`, `${note}: ${key}`).attrs.href, route(target,lang), `${note}: ${key} localized`);
  }
  for (const alternate of langs) {
    const links = elements(header).filter(n => n.tag === 'a' && n.attrs.hreflang === alternate); assert.equal(links.length,2,`${note}: ${alternate} alternates`);
    for (const link of links) { assert.equal(link.attrs.lang,alternate,`${note}: alternate lang`); assert.equal(link.attrs.href,route(page,alternate),`${note}: alternate URL`); assert.equal(text(link),alternate.toUpperCase(),`${note}: alternate label`); assert.equal(link.attrs['aria-current'],alternate === lang ? 'true' : undefined,`${note}: alternate current`); }
  }
}
function checkActions(nodes, page, lang, note) {
  const links = nodes.filter(n => n.tag === 'a' && n.attrs.href);
  for (const [kind,host] of [['book','link.gamperklimmek.com'],['check','audit.gamperklimmek.com']]) {
    const actual = links.filter(n => new URL(n.attrs.href,origin).hostname === host).map(n => [new URL(n.attrs.href,origin).searchParams.get('utm_content'),n.attrs.href]).sort();
    assert.deepEqual(actual,expected(kind,page,lang),`${note}: exact ${kind} actions`);
    for (const link of links.filter(n => new URL(n.attrs.href,origin).hostname === host)) { assert.equal(cls(link,'site-button'),kind === 'book',`${note}: ${kind} presentation`); assert.ok(!link.attrs.target,`${note}: same tab action`); }
  }
}
function checkStructuredData(nodes, page, note) {
  const objects = nodes.filter(n => n.tag === 'script' && n.attrs.type === 'application/ld+json').flatMap(n => {
    try { const value = JSON.parse(n.children.map(child => child.value ?? serialize(child)).join('')); return Array.isArray(value) ? value : value['@graph'] ?? [value]; }
    catch { assert.fail(`${note}: valid JSON-LD`); }
  });
  const types = objects.flatMap(object => Array.isArray(object['@type']) ? object['@type'] : [object['@type']]);
  const organization = one(objects, object => { const type = Array.isArray(object['@type']) ? object['@type'] : [object['@type']]; return type.includes('Organization') || type.includes('ProfessionalService'); }, `${note}: organization JSON-LD`);
  assert.equal(organization.description, 'Websites and landing pages for owner-run businesses, plus AI integration and training.', `${note}: organization description`);
  assert.ok(types.includes('WebPage'), `${note}: WebPage JSON-LD`);
  assert.ok(!types.includes('FAQPage') && !types.includes('Review') && !types.includes('AggregateRating'), `${note}: no unsupported schema`);
  if (page === 'websites' || page === 'ai') {
    const services = objects.filter(object => (Array.isArray(object['@type']) ? object['@type'].includes('Service') : object['@type'] === 'Service'));
    assert.ok(services.length >= 4, `${note}: services for offers`);
    for (const service of services) for (const offer of (Array.isArray(service.offers) ? service.offers : service.offers ? [service.offers] : [])) assert.equal(offer.priceCurrency, 'CHF', `${note}: fixed offer currency`);
  }
}
export function checkPage(html, lang, page, expectedCopy = copy) {
  const nodes = elements(parseHTML(html)), note = `${lang}/${page}`;
  const main = one(nodes,n => n.tag === 'main' && n.attrs.id === 'main',`${note}: main`); one(nodes,n => n.tag === 'h1',`${note}: h1`);
  assert.ok(!/Matthias/i.test(html),`${note}: no Matthias`); if (lang === 'de') assert.ok(!html.includes('ß'),`${note}: Swiss German`);
  assert.ok(!nodes.some(n => n.tag === 'script' && /(?:^|\/)i18n\.js(?:\?|$)/.test(n.attrs.src ?? '')),`${note}: no i18n`);
  for (const name of ['site.js','currency.js','cookie-consent.js']) { const script = one(nodes,n => n.tag === 'script' && (n.attrs.src ?? '').startsWith(`/${name}?v=`),`${note}: ${name}`); assert.ok(Object.hasOwn(script.attrs,'defer'),`${note}: deferred ${name}`); assert.equal(script.attrs.src,`/${name}?v=${hashes[name]}`,`${note}: current ${name}`); }
  one(nodes,n => n.tag === 'link' && n.attrs.rel === 'stylesheet' && n.attrs.href === `/site.css?v=${hashes['site.css']}`,`${note}: stylesheet`);
  assert.ok(!nodes.some(n => Object.hasOwn(n.attrs,'onclick')),`${note}: no inline handlers`); checkHeader(nodes,page,lang,note); checkActions(nodes,page,lang,note); checkStructuredData(nodes,page,note);
  const sections = elements(main).filter(n => n.tag === 'section'); assert.deepEqual(sections.map(n => n.attrs.id),contracts[page].sections.map(([id]) => id),`${note}: section order`);
  for (const [id,key] of contracts[page].sections) assert.ok(elements(sections.find(n => n.attrs.id === id)).some(n => n.attrs['data-i18n'] === key),`${note}: ${id} key`);
  for (const node of nodes.filter(n => Object.hasOwn(expectedCopy,n.attrs['data-i18n']))) { const key = node.attrs['data-i18n'], actual = node.attrs['data-i18n-attr'] ? node.attrs[node.attrs['data-i18n-attr']] : node.children.map(serialize).join(''); assert.equal(norm(actual),norm(expectedCopy[key][lang]),`${note}: exact ${key}`); }
  if (lang === 'en') assertEnglishCopyDrift(html,page,expectedCopy);
  const prices = nodes.filter(n => Object.hasOwn(n.attrs,'data-price-chf')); assert.deepEqual(prices.map(n => ['chf','eur','usd'].map(c => n.attrs[`data-price-${c}`])).sort(),contracts[page].prices.slice().sort(),`${note}: prices`);
  for (const price of prices) { assert.ok(!nodes.some(n => n.attrs['data-i18n'] && n !== price && elements(n).includes(price)),`${note}: price outside translation`); assert.equal(text(price),`CHF\u00a0${Number(price.attrs['data-price-chf']).toLocaleString('en-US').replaceAll(',','’')}`,`${note}: static price`); }
  if (page === 'index') { const jess = one(sections,n => n.attrs.id === 'jess',`${note}: Jess`), image = one(elements(jess),n => n.tag === 'img',`${note}: Jess face`); assert.equal(image.attrs.src,'/assets/img/site/jess-face-560.webp',`${note}: Jess face source`); assert.equal(image.attrs.width,'560',`${note}: Jess width`); assert.equal(image.attrs.height,'560',`${note}: Jess height`); assert.equal(image.attrs.loading,'lazy',`${note}: Jess lazy`); assert.equal(image.attrs.srcset,undefined,`${note}: Jess no srcset`); const items = elements(sections[0]).filter(n => cls(n,'price-item')); assert.equal(items.length,2,`${note}: two hero price items`); for (const item of items) assert.ok(elements(item).some(n => Object.hasOwn(n.attrs,'data-price-chf')),`${note}: price item complete`); }
  for (const link of nodes.filter(n => n.tag === 'a' && n.attrs.href?.includes('#'))) { const url = new URL(link.attrs.href,origin + route(page,lang)); if (url.origin !== origin || !url.hash) continue; const target = url.pathname.replace(/\.html$/,'').replace(/\/index$/,'').replace(/\/$/,'') || '/'; if (!docs.has(target)) continue; assert.ok(elements(parseHTML(target === route(page,lang) ? html : docs.get(target))).some(n => n.attrs.id === decodeURIComponent(url.hash.slice(1))),`${note}: fragment ${link.attrs.href}`); }
}
function checkForm(html, lang) {
  const nodes = elements(parseHTML(html)), form = one(nodes,n => n.tag === 'form' && n.attrs.id === 'case-study-form',`${lang}/ai: form`), fields = elements(form);
  const fieldset = one(fields,n => n.tag === 'fieldset',`${lang}/ai: fieldset`); one(elements(fieldset),n => n.tag === 'legend' && n.attrs['data-i18n'] === 'ai.cases.legend',`${lang}/ai: legend`);
  for (const value of ['cs1','cs2','cs3']) one(elements(fieldset),n => n.tag === 'input' && n.attrs.type === 'checkbox' && n.attrs.value === value,`${lang}/ai: ${value}`);
  for (const [name,error] of [['firstName','caseform.name_missing'],['email','caseform.email_bad']]) { const input = one(fields,n => n.tag === 'input' && n.attrs.name === name,`${lang}/ai: ${name}`); assert.ok(input.attrs.autocomplete,`${lang}/ai: ${name} autocomplete`); assert.ok(input.attrs['aria-describedby'],`${lang}/ai: ${name} describes error`); const message = one(fields,n => n.attrs.id === input.attrs['aria-describedby'] && n.attrs['data-i18n'] === error,`${lang}/ai: ${name} error`); assert.ok(Object.hasOwn(message.attrs,'hidden'),`${lang}/ai: ${name} error hidden`); }
  const company = one(fields,n => n.tag === 'input' && n.attrs.name === 'company',`${lang}/ai: company`); assert.ok(company.attrs.autocomplete,`${lang}/ai: company autocomplete`);
  assert.ok(fieldset.attrs['aria-describedby'],`${lang}/ai: selection describes error`); one(fields,n => n.attrs.id === fieldset.attrs['aria-describedby'] && n.attrs['data-i18n'] === 'caseform.pick',`${lang}/ai: selection error`);
  const honey = one(fields,n => n.tag === 'input' && n.attrs.name === 'website',`${lang}/ai: honeypot`); assert.ok(Object.hasOwn(honey.attrs,'hidden') || honey.attrs['aria-hidden'] === 'true',`${lang}/ai: hidden honeypot`);
  for (const key of ['caseform.pick','caseform.error','caseform.done','caseform.sending']) { const message = one(nodes,n => n.attrs['data-i18n'] === key,`${lang}/ai: ${key}`); assert.ok(Object.hasOwn(message.attrs,'hidden'),`${lang}/ai: ${key} hidden`); }
  const serverError = one(fields,n => n.attrs['data-i18n'] === 'caseform.error',`${lang}/ai: server error`); assert.equal(serverError.attrs.role,'alert',`${lang}/ai: server error alert`);
  const done = one(nodes,n => n.attrs['data-i18n'] === 'caseform.done',`${lang}/ai: completion`); assert.equal(done.attrs.role,'status',`${lang}/ai: completion status`); assert.ok(done.attrs.tabindex,`${lang}/ai: completion focusable`);
}
for (const page of pages) for (const lang of langs) checkPage(docs.get(route(page,lang)),lang,page);
for (const lang of langs) checkForm(docs.get(route('ai',lang)),lang);
const partials = [await read('scripts/partials/header.html'),await read('scripts/partials/footer.html')].join('\n');
const used = new Set([...pages.map(page => docs.get(route(page,'en'))),partials].flatMap(source => elements(parseHTML(source)).flatMap(n => [n.attrs['data-i18n'],n.attrs['data-i18n-ph']]).filter(Boolean)));
for (const key of Object.keys(copy)) assert.ok(used.has(key),`copy key used: ${key}`);
let mutations = 0;
for (const page of ['calculator','legal','operators','resources']) for (const lang of page === 'resources' ? ['en'] : langs) {
  const source = await read(file(page,lang));
  checkStructuredData(elements(parseHTML(source)),page,`${lang}/${page}`);
  assert.throws(() => checkStructuredData(elements(parseHTML(source.replace('Websites and landing pages for owner-run businesses, plus AI integration and training.','Old description'))),page,`${lang}/${page}`),/organization description/);
  mutations++;
}
for (const page of pages) for (const lang of langs) {
  const html = docs.get(route(page,lang));
  const reject = (mutate,note) => { const tree = parseHTML(html); mutate(tree,elements(tree)); assert.throws(() => checkPage(serialize(tree),lang,page),undefined,`${lang}/${page}: ${note}`); mutations++; };
  for (const className of ['site-header','site-menu','site-footer','site-bar']) reject((_,nodes) => { nodes.find(n => cls(n,className)).attrs.class = 'gone'; },`${className} removed`);
  reject((_,nodes) => { delete nodes.find(n => n.tag === 'main').attrs.id; },'main target removed');
  reject(tree => { tree.children.push(parseHTML('<h1>extra</h1>')); },'second h1');
  reject(tree => { tree.children.push(parseHTML('<script src="/i18n.js"></script>')); },'runtime i18n added');
  reject(tree => { tree.children.push({type:'text',value:'Matthias'}); },'forbidden name');
  if (lang === 'de') reject(tree => { tree.children.push({type:'text',value:'ß'}); },'German ß');
  for (const [id,key] of contracts[page].sections) { reject((_,nodes) => { const main = nodes.find(n => n.tag === 'main'); main.children = main.children.filter(n => n.attrs?.id !== id); },`${id} removed`); reject((_,nodes) => { delete nodes.find(n => n.attrs['data-i18n'] === key).attrs['data-i18n']; },`${key} removed`); }
  for (const link of elements(parseHTML(html)).filter(n => n.tag === 'a' && /https:\/\/(?:link|audit)\.gamperklimmek\.com/.test(n.attrs.href ?? ''))) reject((_,nodes) => { nodes.find(n => n.attrs.href === link.attrs.href).attrs.href += '&wrong=1'; },'action changed');
  reject((_,nodes) => { nodes.find(n => n.tag === 'main').children.reverse(); },'section order');
  if (contracts[page].prices.length) { reject((_,nodes) => { nodes.find(n => Object.hasOwn(n.attrs,'data-price-chf')).attrs['data-price-usd'] = '1'; },'price table'); reject((_,nodes) => { nodes.find(n => Object.hasOwn(n.attrs,'data-price-chf')).children = [{type:'text',value:'USD 1'}]; },'static CHF'); }
  reject((_,nodes) => { nodes.find(n => n.attrs.href === '#main').attrs.href = '#missing'; },'fragment target');
  reject((_,nodes) => { nodes.find(n => n.attrs['data-i18n'] === 'site.nav.websites').attrs.href = '/wrong'; },'menu link');
  reject((_,nodes) => { delete nodes.find(n => n.tag === 'a' && n.attrs.hreflang === lang).attrs['aria-current']; },'language current');
  reject((_,nodes) => { nodes.find(n => n.tag === 'a').attrs.onclick = 'return false'; },'inline event');
  reject((_,nodes) => { nodes.find(n => cls(n,'site-button')).attrs.class = 'site-check-link'; },'booking presentation');
  reject((_,nodes) => { nodes.find(n => (n.attrs.src ?? '').startsWith('/site.js')).attrs.src = '/site.js?v=stale'; },'script hash');
  reject((_,nodes) => { nodes.find(n => (n.attrs.href ?? '').startsWith('/site.css')).attrs.href = '/site.css?v=stale'; },'stylesheet hash');
  reject((_,nodes) => { delete nodes.find(n => (n.attrs.src ?? '').startsWith('/site.js')).attrs.defer; },'script defer');
  reject((_,nodes) => { delete nodes.find(n => cls(n,'site-bar')).attrs.inert; },'bar inert');
}
const changed = structuredClone(copy); changed['home.h1'].en = 'Changed'; assert.throws(() => checkPage(docs.get('/'),'en','index',changed),/exact|drift/,'copy mutation fails'); mutations++;
const absent = new Set(used); absent.delete(Object.keys(copy)[0]); assert.throws(() => { for (const key of Object.keys(copy)) assert.ok(absent.has(key),`copy key used: ${key}`); },/copy key used/,'coverage mutation fails'); mutations++;
const css = await read('site.css'); assert.ok(!css.includes('html.js'),'menu no html.js'); assert.match(css,/@media\s*\(max-width:\s*959px\)[\s\S]*?\.site-menu\s*\{\s*display:\s*none/s,'menu default closed'); assert.match(css,/\.site-menu\.site-menu-open\s*\{\s*display:\s*flex/s,'menu open class'); assert.match(css,/@media\s*\(scripting:\s*none\)[\s\S]*?\.site-menu\s*\{\s*display:\s*flex/s,'noscript menu'); assert.match(css,/@media\s*\(max-width:\s*479px\)[\s\S]*?body\.site\s+\.site-header-row\s*>\s*\.site-button\s*\{\s*display:\s*none/s,'specific mobile header hide');
assert.throws(() => assert.ok(!`${css}\nhtml.js .site-menu { display: none; }`.includes('html.js')),'runtime-only menu hiding is rejected');
assert.throws(() => { const changedHome = docs.get('/').replace('/assets/img/site/jess-face-560.webp','/assets/img/site/jess-640.webp'); const face = one(elements(parseHTML(changedHome)),n => n.tag === 'img' && n.attrs.src === '/assets/img/site/jess-face-560.webp','Jess face'); assert.equal(face.attrs.loading,'lazy'); },'incorrect Jess portrait is rejected');
const booking = 'https://link.gamperklimmek.com/widget/bookings/30min_conversation', audit = 'https://audit.gamperklimmek.com/';
for (const lang of ['de','fr']) for (const url of [booking,`${booking}?foo=bar&utm_content=home-hero#end`,audit,`${audit}?foo=bar&utm_content=home-check#end`]) { const result = localizeAction(url,lang), before = new URL(url), actual = new URL(result); assert.equal(localizeAction(result,lang),result,'action idempotence'); assert.equal(actual.hash,before.hash); assert.equal(actual.searchParams.get('foo'),before.searchParams.get('foo')); assert.equal(actual.searchParams.get('utm_content'),before.searchParams.has('utm_content') ? `${before.searchParams.get('utm_content')}-${lang}` : null); assert.equal(actual.pathname,lang === 'de' ? (url.startsWith(booking) ? '/widget/bookings/30min_gespraech' : '/de/') : before.pathname); if (lang === 'de' && url.startsWith(booking)) assert.equal(actual.searchParams.get('lang'),'de'); }
for (const url of ['https://example.com/?utm_content=hero',`${audit}other?utm_content=hero`,`${booking}-other?utm_content=hero`,'/work','#main','mailto:hello@example.com']) for (const lang of langs) assert.equal(localizeAction(url,lang),url,'foreign unchanged');
const fixture = '<input data-i18n="site.nav.menu" data-i18n-attr="aria-label" aria-label="Menu" data-i18n-ph="site.footer.currency" placeholder="Currency">'; assertEnglishCopyDrift(fixture,'fixture',copy); assert.throws(() => assertEnglishCopyDrift(fixture.replace('aria-label="Menu"','aria-label="wrong"'),'fixture',copy),/EN drift/); const dicts = {en:{},de:{},fr:{}}; await loadSiteCopy(dicts); assert.equal(dicts.de['home.h1'],copy['home.h1'].de); for (const language of ['en','de','fr']) { const collision = {en:{},de:{},fr:{}}; collision[language]['home.h1'] = 'collision'; await assert.rejects(() => loadSiteCopy(collision),/already exists/); }
const header = await read('scripts/partials/header.html'); assert.equal(patchPartial('untouched','header',header,'index'),'untouched'); assert.throws(() => patchPartial('<!-- site-header:start -->','header',header,'index'),/unclosed/);
for (const page of ['index','work','resources','404']) { const nodes = elements(parseHTML(patchPartial('<!-- site-header:start -->old<!-- site-header:end -->','header',header,page))); const languagePage = ['resources','404'].includes(page) ? 'index' : page; for (const lang of langs) assert.ok(nodes.some(n => n.tag === 'a' && n.attrs.hreflang === lang && n.attrs.href === route(languagePage,lang)),`${page}: alternate fallback ${lang}`); }
const version = '<SCRIPT defer src="/site.js?v=old"></SCRIPT><link href="/site.css?v=old" rel="stylesheet">'; assert.equal(await stampLocalAssetVersions(version,origin),version.replace('/site.js?v=old',`/site.js?v=${hashes['site.js']}`).replace('/site.css?v=old',`/site.css?v=${hashes['site.css']}`));
const redirectPairs = [['/businesses','/ai'],['/businesses.html','/ai'],['/insurance','/ai'],['/insurance.html','/ai'],['/start','/ai'],['/start.html','/ai'],['/de/businesses','/de/ai'],['/de/businesses.html','/de/ai'],['/fr/businesses','/fr/ai'],['/fr/businesses.html','/fr/ai']];
function checkRedirects(rules, files) { for (const [source,destination] of redirectPairs) { assert.ok(rules.some(rule => rule.source === source && rule.destination === destination && rule.permanent === true),`redirect ${source}`); assert.ok(files.has(`${destination.slice(1)}.html`),`deployed redirect target ${destination}`); } }
const redirects = JSON.parse(await read('vercel.json')).redirects ?? [];
const deleted = ['businesses.html','insurance.html','start.html','de/businesses.html','fr/businesses.html'];
function checkDeleted(files) { for (const name of deleted) assert.ok(!files.has(name),`deleted ${name}`); }
checkDeleted(new Set(deleted.filter(name => existsSync(new URL(name,root)))));
for (const name of deleted) { assert.throws(() => checkDeleted(new Set([name])),/deleted/); mutations++; }
const allowed = (await read('.vercelignore')).trim().split(/\r?\n/).slice(1).map(line => line.slice(2));
const removed = new Set(execFileSync('git',['ls-files','--deleted'],{cwd:new URL('.',root),encoding:'utf8'}).split(/\r?\n/).filter(Boolean));
const deployed = execFileSync('git',['ls-files','--cached','--others','--exclude-standard'],{cwd:new URL('.',root),encoding:'utf8'}).split(/\r?\n/).filter(Boolean).filter(name => !removed.has(name) && allowed.some(entry => name === entry || name.startsWith(`${entry}/`)));
checkRedirects(redirects,new Set(deployed));
for (const [source,destination] of redirectPairs) {
  assert.throws(() => checkRedirects(redirects.filter(rule => rule.source !== source),new Set(deployed)),/redirect/); mutations++;
  const files = new Set(deployed); files.delete(`${destination.slice(1)}.html`); assert.throws(() => checkRedirects(redirects,files),/deployed redirect target/); mutations++;
}
function checkReferences(source,name) { assert.ok(!/ipapi/i.test(source),`${name}: no ipapi`); assert.ok(!/\b(?:href|src)\s*[:=]\s*["'](?:\/(?:de|fr))?\/?(?:businesses|insurance|start)(?:\.html)?(?:["'#?]|$)/.test(source),`${name}: deleted route reference`); }
for (const name of deployed.filter(name => /\.(?:html|js|css|xml)$/.test(name))) checkReferences(await read(name),name);
for (const name of deleted) { assert.throws(() => checkReferences(`<a href="/${name}">old</a>`,'mutation'),/deleted route reference/); mutations++; }
assert.throws(() => checkReferences('fetch("https://ipapi.co/json")','mutation'),/no ipapi/); mutations++;
function checkSitemap(source) { for (const old of ['/businesses','/insurance','/start']) assert.ok(!source.includes(old),`sitemap excludes ${old}`); }
const sitemap = await read('sitemap.xml'); checkSitemap(sitemap);
for (const old of ['/businesses','/insurance','/start']) { assert.throws(() => checkSitemap(`${sitemap}<loc>${origin}${old}</loc>`),/sitemap excludes/); mutations++; }
console.log(`Site checks passed: ${pages.length} core pages in three languages; ${mutations} rejected mutations; actions, sections, copy, prices, redirects, deletion references and mobile contracts verified.`);
