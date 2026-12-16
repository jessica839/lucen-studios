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
const children = node => (node.children ?? []).filter(node => node.type === 'element');
const cls = (node, name) => (node.attrs?.class ?? '').split(/\s+/).includes(name);
const text = node => node.type === 'text' ? decode(node.value) : (node.children ?? []).map(text).join('');
const norm = value => decode(value ?? '').replace(/\s+/g, ' ').trim();
const one = (nodes, test, note) => { const found = nodes.filter(test); assert.equal(found.length, 1, note); return found[0]; };
const hashes = Object.fromEntries(await Promise.all(['site.js', 'currency.js', 'cookie-consent.js', 'site.css'].map(async name => [name, createHash('sha256').update(await read(name)).digest('hex').slice(0, 10)])));
const contracts = {
  index: { sections: [['hero','home.h1'],['offers','home.offers.h2'],['work','home.work.h2'],['quotes','quote.nico'],['process','home.process.h2'],['check','home.check.h2'],['ai','home.ai.h2'],['jess','home.jess.h2'],['questions','site.faq.h2'],['close','close.h2']], actions: { book: ['nav','menu','hero','bar','close'], check: ['menu','hero','check','close'] }, prices: [['2900','2900','3400'],['2900','2900','3400'],['4900','4900','5700'],['4900','4900','5700']] },
  websites: { sections: [['hero','web.h1'],['offers','web.offers.h2'],['proof','web.proof.h2'],['fit','web.fit.h2'],['process','web.process.h2'],['care','web.care.h2'],['count','web.count.h2'],['questions','site.faq.h2'],['close','close.h2']], actions: { book: ['nav','menu','hero','offers-landing','offers-refresh','offers-larger','bar','close'], check: ['menu','hero','close'] }, prices: [['2900','2900','3400'],['4900','4900','5700'],['195','195','230']] },
  work: { sections: [['hero','work.h1'],['jahresanzeigen','work.ja.text'],['xolo','work.xolo.text'],['planet-scuba-travel','work.pst.text'],['planet-scuba-mexico','work.psm.text'],['200bar','work.200.text'],['close','close.h2']], actions: { book: ['nav','menu','hero','bar','close'], check: ['menu','close'] }, prices: [] },
  story: { sections: [['hero','story.h1'],['why','story.why.h2'],['timeline','story.time.h2'],['close','close.h2']], actions: { book: ['nav','menu','hero','bar','close'], check: ['menu','close'] }, prices: [] },
  ai: { sections: [['hero','ai.h1'],['coaching','ai.coach.h2'],['integration','ai.int.h2'],['cases','ai.cases.h2'],['who','ai.who.h2'],['questions','site.faq.h2'],['newsletter','ai.nl.h2'],['close','ai.close.h2']], actions: { book: ['nav','menu','hero','coaching','implementation','bar','close'], check: ['menu'] }, prices: [['900','900','940'],['950','950','990'],['2900','2900','3000'],['390','390','390']] }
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
function jsonLdObjects(nodes, note) {
  return nodes.filter(n => n.tag === 'script' && n.attrs.type === 'application/ld+json').flatMap(n => {
    try { const value = JSON.parse(n.children.map(child => child.value ?? serialize(child)).join('')); return Array.isArray(value) ? value : value['@graph'] ?? [value]; }
    catch { assert.fail(`${note}: valid JSON-LD`); }
  });
}
function checkStructuredData(nodes, page, note) {
  const objects = jsonLdObjects(nodes, note);
  const types = objects.flatMap(object => Array.isArray(object['@type']) ? object['@type'] : [object['@type']]);
  const organization = one(objects, object => { const type = Array.isArray(object['@type']) ? object['@type'] : [object['@type']]; return type.includes('Organization') || type.includes('ProfessionalService'); }, `${note}: organization JSON-LD`);
  assert.equal(organization.description, 'Website redesign, new websites and landing pages for owner-run businesses, plus AI coaching and implementation.', `${note}: organization description`);
  assert.ok(types.includes('WebPage'), `${note}: WebPage JSON-LD`);
  assert.ok(!types.includes('FAQPage') && !types.includes('Review') && !types.includes('AggregateRating'), `${note}: no unsupported schema`);
  if (page === 'websites' || page === 'ai') {
    const services = objects.filter(object => (Array.isArray(object['@type']) ? object['@type'].includes('Service') : object['@type'] === 'Service'));
    assert.ok(services.length >= 4, `${note}: services for offers`);
    for (const service of services) for (const offer of (Array.isArray(service.offers) ? service.offers : service.offers ? [service.offers] : [])) assert.equal(offer.priceCurrency, 'CHF', `${note}: fixed offer currency`);
    if (page === 'ai') {
      const coaching = one(services, service => service.name === 'AI coaching', `${note}: AI coaching service`);
      one(Array.isArray(coaching.offers) ? coaching.offers : [coaching.offers], entry => entry?.['@type'] === 'Offer', `${note}: AI coaching offer`);
    }
  }
  return objects;
}
const redesignWord = { en: /redesign/i, de: /redesign/i, fr: /refonte/i };
const moveQuestion = {
  en: 'What happens to our current website?',
  de: 'Was passiert mit unserer bisherigen Website?',
  fr: 'Que devient notre site actuel ?'
};
const coachingQuestion = {
  en: 'Which AI tools do we use, and what about confidential data?',
  de: 'Mit welchen KI-⁠Tools arbeiten wir, und was ist mit vertraulichen Daten?',
  fr: 'Quels outils d’IA utilisons-nous, et qu’en est-il des données confidentielles ?'
};
function checkRevTwoPageText(nodes, sections, page, lang, note) {
  const title = one(nodes, node => node.tag === 'title', `${note}: title`);
  if (page === 'index' || page === 'websites') assert.match(text(title), redesignWord[lang], `${note}: title names redesign`);
  if (page === 'index') {
    const eyebrow = one(elements(sections.find(section => section.attrs.id === 'hero')), node => node.attrs['data-i18n'] === 'home.eyebrow', `${note}: home eyebrow`);
    assert.match(text(eyebrow), redesignWord[lang], `${note}: first screen names redesign`);
  }
  if (page === 'websites') {
    const questions = sections.find(section => section.attrs.id === 'questions');
    const first = one(elements(questions), node => node.tag === 'summary' && node.attrs['data-i18n'] === 'faq.move.q', `${note}: move question`);
    assert.equal(elements(questions).filter(node => node.tag === 'summary')[0], first, `${note}: move question first`);
    assert.equal(text(first), moveQuestion[lang], `${note}: move question text`);
  }
  if (page === 'ai') {
    const cases = sections.find(section => section.attrs.id === 'cases');
    for (const key of ['ai.cs3.name', 'ai.cs3.text']) {
      const value = one(elements(cases), node => node.attrs['data-i18n'] === key, `${note}: ${key}`);
      assert.match(text(value), lang === 'fr' ? /démo/i : /demo/i, `${note}: ${key} says demo`);
    }
    const questions = sections.find(section => section.attrs.id === 'questions');
    const last = one(elements(questions), node => node.tag === 'summary' && node.attrs['data-i18n'] === 'ai.faq5.q', `${note}: AI confidential-data question`);
    const allQuestions = elements(questions).filter(node => node.tag === 'summary');
    assert.equal(allQuestions.at(-1), last, `${note}: AI confidential-data question last`);
    assert.equal(text(last), coachingQuestion[lang], `${note}: AI confidential-data question text`);
  }
}
export function checkPage(html, lang, page, expectedCopy = copy) {
  const nodes = elements(parseHTML(html)), note = `${lang}/${page}`;
  const main = one(nodes,n => n.tag === 'main' && n.attrs.id === 'main',`${note}: main`); one(nodes,n => n.tag === 'h1',`${note}: h1`);
  assert.ok(!/Matthias/i.test(html),`${note}: no Matthias`); if (lang === 'de') assert.ok(!html.includes('ß'),`${note}: Swiss German`);
  assert.ok(!nodes.some(n => n.tag === 'script' && /(?:^|\/)i18n\.js(?:\?|$)/.test(n.attrs.src ?? '')),`${note}: no i18n`);
  for (const name of ['site.js','currency.js','cookie-consent.js']) { const script = one(nodes,n => n.tag === 'script' && (n.attrs.src ?? '').startsWith(`/${name}?v=`),`${note}: ${name}`); assert.ok(Object.hasOwn(script.attrs,'defer'),`${note}: deferred ${name}`); assert.equal(script.attrs.src,`/${name}?v=${hashes[name]}`,`${note}: current ${name}`); }
  one(nodes,n => n.tag === 'link' && n.attrs.rel === 'stylesheet' && n.attrs.href === `/site.css?v=${hashes['site.css']}`,`${note}: stylesheet`);
  assert.ok(!nodes.some(n => Object.hasOwn(n.attrs,'onclick')),`${note}: no inline handlers`); checkHeader(nodes,page,lang,note); checkStructuredData(nodes,page,note);
  const sections = elements(main).filter(n => n.tag === 'section'); assert.deepEqual(sections.map(n => n.attrs.id),contracts[page].sections.map(([id]) => id),`${note}: section order`);
  checkActions(nodes,page,lang,note);
  checkRoundTwo(nodes,page,lang,note);
  for (const [id,key] of contracts[page].sections) assert.ok(elements(sections.find(n => n.attrs.id === id)).some(n => n.attrs['data-i18n'] === key),`${note}: ${id} key`);
  checkRevTwoPageText(nodes, sections, page, lang, note);
  for (const node of nodes.filter(n => Object.hasOwn(expectedCopy,n.attrs['data-i18n']))) { const key = node.attrs['data-i18n'], actual = node.attrs['data-i18n-attr'] ? node.attrs[node.attrs['data-i18n-attr']] : node.children.map(serialize).join(''); assert.equal(norm(actual),norm(expectedCopy[key][lang]),`${note}: exact ${key}`); }
  if (lang === 'en') assertEnglishCopyDrift(html,page,expectedCopy);
  const prices = nodes.filter(n => Object.hasOwn(n.attrs,'data-price-chf')); assert.deepEqual(prices.map(n => ['chf','eur','usd'].map(c => n.attrs[`data-price-${c}`])).sort(),contracts[page].prices.slice().sort(),`${note}: prices`);
  for (const price of prices) { assert.ok(!nodes.some(n => n.attrs['data-i18n'] && n !== price && elements(n).includes(price)),`${note}: price outside translation`); assert.equal(text(price),`CHF\u00a0${Number(price.attrs['data-price-chf']).toLocaleString('en-US').replaceAll(',','’')}`,`${note}: static price`); }
  if (page === 'index') { const jess = one(sections,n => n.attrs.id === 'jess',`${note}: Jess`), image = one(elements(jess),n => n.tag === 'img',`${note}: Jess face`); assert.equal(image.attrs.src,'/assets/img/site/jess-face-560.webp',`${note}: Jess face source`); assert.equal(image.attrs.width,'560',`${note}: Jess width`); assert.equal(image.attrs.height,'560',`${note}: Jess height`); assert.equal(image.attrs.loading,'lazy',`${note}: Jess lazy`); assert.equal(image.attrs.srcset,undefined,`${note}: Jess no srcset`); const items = elements(sections[0]).filter(n => cls(n,'price-item')); assert.equal(items.length,2,`${note}: two hero price items`); for (const item of items) assert.ok(elements(item).some(n => Object.hasOwn(n.attrs,'data-price-chf')),`${note}: price item complete`); }
  for (const link of nodes.filter(n => n.tag === 'a' && n.attrs.href?.includes('#'))) { const url = new URL(link.attrs.href,origin + route(page,lang)); if (url.origin !== origin || !url.hash) continue; const target = url.pathname.replace(/\.html$/,'').replace(/\/index$/,'').replace(/\/$/,'') || '/'; if (!docs.has(target)) continue; assert.ok(elements(parseHTML(target === route(page,lang) ? html : docs.get(target))).some(n => n.attrs.id === decodeURIComponent(url.hash.slice(1))),`${note}: fragment ${link.attrs.href}`); }
}
function checkRoundTwo(nodes, page, lang, note) {
  const hero = one(nodes, n => n.attrs.id === 'hero', `${note}: hero`);
  const free = one(elements(hero), n => n.attrs['data-i18n'] === 'site.cta.free', `${note}: hero free call`);
  assert.equal(free.tag, 'p', `${note}: free call paragraph`);
  assert.ok(cls(free, 'site-cta-note'), `${note}: free call style`);
  const parent = one(elements(hero), n => children(n).includes(free), `${note}: free call parent`);
  const siblings = children(parent), previous = siblings[siblings.indexOf(free) - 1];
  assert.ok(previous?.tag === 'a' && cls(previous, 'site-button'), `${note}: free call directly after booking`);
  const actions = elements(hero).find(n => cls(n, 'site-actions'));
  if (actions) {
    assert.ok(parent !== actions && elements(actions).includes(parent), `${note}: booking and note share wrapper inside actions`);
    const check = elements(actions).find(n => cls(n, 'site-check-link'));
    if (check) assert.ok(elements(actions).indexOf(free) < elements(actions).indexOf(check), `${note}: note before check link`);
  }
  const toggle = one(nodes, n => cls(n, 'site-menu-toggle'), `${note}: menu toggle`);
  for (const key of ['site.nav.menu', 'site.nav.close']) one(children(toggle), n => n.tag === 'span' && n.attrs['data-i18n'] === key, `${note}: ${key} label`);
  if (page === 'websites') {
    const packages = nodes.filter(n => cls(n, 'site-package'));
    assert.deepEqual(packages.map(n => n.attrs.id), ['landing-page', 'website-refresh', 'larger-site'], `${note}: package IDs`);
    for (const card of packages) {
      const parts = children(card);
      assert.deepEqual(parts.map(n => n.tag), ['h3', 'p', 'ul', 'dl', 'a'], `${note}: package order`);
      assert.ok(cls(parts[1], 'site-package-price'), `${note}: package price class`);
      assert.ok(cls(parts[4], 'site-button'), `${note}: package booking`);
    }
    assert.deepEqual(packages.filter(n => cls(n, 'site-package-featured')).map(n => n.attrs.id), ['website-refresh'], `${note}: featured refresh`);
    const offers = nodes.find(n => n.attrs.id === 'offers');
    const heading = elements(offers).find(n => n.attrs['data-i18n'] === 'web.offers.h2');
    const offerParts = children(elements(offers).find(n => children(n).includes(heading)));
    const own = offerParts[offerParts.indexOf(heading) + 1];
    assert.ok(own?.tag === 'p' && cls(own, 'site-lead') && own.attrs['data-i18n'] === 'web.own', `${note}: ownership lead below heading`);
    const payment = one(elements(offers), n => n.tag === 'a' && n.attrs['data-i18n'] === 'faq.pay.q', `${note}: payment link`);
    assert.equal(payment.attrs.href, '#payment', `${note}: payment link target`);
    assert.ok(elements(offers).indexOf(payment) > elements(offers).indexOf(packages.at(-1)), `${note}: payment below cards`);
    const detail = one(nodes, n => n.tag === 'details' && n.attrs.id === 'payment', `${note}: payment details`);
    one(children(detail), n => n.tag === 'summary' && n.attrs['data-i18n'] === 'faq.pay.q', `${note}: payment summary`);
    for (const [index, id] of ['landing-page', 'website-refresh', 'larger-site'].entries()) {
      const link = one(nodes, n => n.attrs['data-i18n'] === `web.fit.a${index + 1}`, `${note}: fit answer`);
      assert.equal(link.tag, 'a', `${note}: fit answer link`); assert.equal(link.attrs.href, `#${id}`, `${note}: fit answer target`);
    }
    for (const key of ['web.care.h2', 'web.extra.h3']) assert.equal(one(nodes, n => n.attrs['data-i18n'] === key, `${note}: care heading`).tag, 'h2', `${note}: care h2`);
    const care = one(nodes, n => cls(n, 'site-care-price'), `${note}: care price`);
    assert.ok(elements(care).some(n => n.attrs['data-price-chf'] === '195'), `${note}: care price amount`);
    const proof = nodes.find(n => n.attrs.id === 'proof');
    assert.ok(proof && !cls(proof, 'site-sand'), `${note}: cream proof`);
    const home = elements(parseHTML(docs.get(route('index', lang))));
    const project = one(elements(proof), n => cls(n, 'site-project'), `${note}: proof project`);
    assert.equal(norm(serialize(project)), norm(serialize(home.find(n => cls(n, 'site-project')))), `${note}: proof matches home project`);
    const quote = one(elements(proof), n => cls(n, 'site-quote'), `${note}: proof quote`);
    assert.equal(norm(serialize(quote)), norm(serialize(home.find(n => cls(n, 'site-quote')))), `${note}: proof matches home quote`);
    const link = one(elements(proof), n => n.tag === 'a' && n.attrs['data-i18n'] === 'home.work.link', `${note}: proof work link`);
    assert.equal(link.attrs.href, route('work', lang), `${note}: proof work URL`);
  }
  if (page === 'index') {
    const figure = one(elements(hero), n => n.tag === 'figure', `${note}: portrait figure`);
    const parts = children(figure);
    assert.equal(parts[0]?.tag, 'div', `${note}: portrait wrapper`);
    assert.ok(cls(parts[0], 'site-portrait') && !cls(figure, 'site-portrait'), `${note}: crop on wrapper only`);
    assert.ok(parts[1]?.tag === 'figcaption' && parts[1].attrs['data-i18n'] === 'site.portrait.caption', `${note}: portrait caption`);
  }
  if (page === 'work') {
    const image = one(elements(nodes.find(n => n.attrs.id === 'jahresanzeigen')), n => n.tag === 'img', `${note}: first screenshot`);
    assert.notEqual(image.attrs.loading, 'lazy', `${note}: first screenshot eager`);
    assert.equal(image.attrs.fetchpriority, 'high', `${note}: first screenshot priority`);
  }
  if (page === 'ai') {
    const coaching = one(nodes, node => node.attrs.id === 'coaching', `${note}: coaching section`);
    const coachingRow = one(elements(coaching), node => cls(node, 'site-ai-coaching'), `${note}: coaching row`);
    assert.ok(!cls(coachingRow, 'site-ai-offer'), `${note}: coaching is not a numbered step`);
    const coachingPrice = one(elements(coachingRow), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${note}: coaching price`);
    assert.deepEqual(['chf','eur','usd'].map(currency => coachingPrice.attrs[`data-price-${currency}`]), contracts.ai.prices[0], `${note}: coaching price table`);
    assert.equal(text(coachingPrice), 'CHF\u00a0900', `${note}: coaching static CHF`);
    const integration = one(nodes, node => node.attrs.id === 'integration', `${note}: integration section`);
    const offers = elements(integration).filter(node => cls(node, 'site-ai-offer'));
    assert.equal(offers.length, 3, `${note}: AI steps`);
    assert.deepEqual(nodes.filter(node => cls(node, 'site-ai-offer')), offers, `${note}: AI steps stay in integration`);
    for (const offer of offers) {
      const parts = children(offer);
      assert.deepEqual(parts.map(n => n.tag), ['h3', 'p', 'p'], `${note}: AI step order`);
      assert.ok(cls(parts[2], 'site-ai-price') && elements(parts[2]).some(n => n.attrs['data-price-chf']), `${note}: AI step price`);
    }
    for (const [offer, expectedPrice] of offers.map((offer, index) => [offer, contracts.ai.prices[index + 1]])) {
      const price = one(elements(offer), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${note}: AI step price occurrence`);
      assert.deepEqual(['chf','eur','usd'].map(currency => price.attrs[`data-price-${currency}`]), expectedPrice, `${note}: AI step price table`);
    }
    one(elements(children(offers[0])[2]), n => n.tag === 'small' && n.attrs['data-i18n'] === 'ai.bsr.note', `${note}: credit note in price`);
    const descriptions = nodes.filter(node => node.tag === 'meta' && node.attrs.name === 'description');
    const description = one(descriptions, () => true, `${note}: description`).attrs.content;
    const descriptionPrice = description.match(/\bCHF\s+([\d’]+)/)?.[1];
    assert.ok(descriptionPrice, `${note}: description coaching CHF`);
    assert.equal(Number(descriptionPrice.replaceAll('’', '')), Number(coachingPrice.attrs['data-price-chf']), `${note}: description coaching CHF agrees`);
    const services = jsonLdObjects(nodes, note).filter(object => (Array.isArray(object['@type']) ? object['@type'].includes('Service') : object['@type'] === 'Service'));
    const coachingService = one(services, service => service.name === 'AI coaching', `${note}: AI coaching service`);
    const coachingOffer = one(Array.isArray(coachingService.offers) ? coachingService.offers : [coachingService.offers], offer => offer?.['@type'] === 'Offer', `${note}: AI coaching offer`);
    assert.equal(coachingOffer.price, coachingPrice.attrs['data-price-chf'], `${note}: coaching page and JSON-LD CHF agree`);
    for (const [section, position] of [[coaching, 'coaching'], [integration, 'implementation']]) {
      const href = action('book', 'ai', position, lang);
      const booking = one(elements(section), node => node.tag === 'a' && node.attrs.href === href, `${note}: ${position} booking`);
      one(elements(booking), node => node.attrs['data-i18n'] === 'site.cta.book', `${note}: ${position} booking label`);
    }
    const aiSections = elements(one(nodes, node => node.tag === 'main' && node.attrs.id === 'main', `${note}: main`)).filter(node => node.tag === 'section');
    for (let index = 0; index < aiSections.length - 1; index++) if (cls(aiSections[index], 'site-sand')) assert.ok(!cls(aiSections[index + 1], 'site-sand'), `${note}: no neighboring sand sections`);
  }
}
function checkForm(html, lang) {
  const nodes = elements(parseHTML(html)), form = one(nodes,n => n.tag === 'form' && n.attrs.id === 'case-study-form',`${lang}/ai: form`), fields = elements(form);
  const fieldset = one(fields,n => n.tag === 'fieldset',`${lang}/ai: fieldset`); one(elements(fieldset),n => n.tag === 'legend' && n.attrs['data-i18n'] === 'ai.cases.legend',`${lang}/ai: legend`);
  for (const value of ['cs1','cs2','cs3']) one(elements(fieldset),n => n.tag === 'input' && n.attrs.type === 'checkbox' && n.attrs.value === value,`${lang}/ai: ${value}`);
  for (const [name,error] of [['firstName','caseform.name_missing'],['email','caseform.email_bad']]) {
    const input = one(fields,n => n.tag === 'input' && n.attrs.name === name,`${lang}/ai: ${name}`);
    assert.ok(input.attrs.autocomplete,`${lang}/ai: ${name} autocomplete`);
    const message = one(fields,n => n.attrs.id === `${input.attrs.id}-error` && n.attrs['data-i18n'] === error,`${lang}/ai: ${name} error`);
    assert.ok(Object.hasOwn(message.attrs,'hidden'),`${lang}/ai: ${name} error hidden`);
  }
  for (const field of [fieldset, ...fields.filter(n => n.tag === 'input' && ['cases', 'firstName', 'email'].includes(n.attrs.name))]) {
    for (const attribute of ['aria-describedby', 'aria-invalid']) assert.ok(!Object.hasOwn(field.attrs, attribute), `${lang}/ai: no hidden-error ${attribute}`);
  }
  assert.equal(fields.find(n => n.attrs.name === 'email').attrs.spellcheck, 'false', `${lang}/ai: email spellcheck`);
  const company = one(fields,n => n.tag === 'input' && n.attrs.name === 'company',`${lang}/ai: company`); assert.ok(company.attrs.autocomplete,`${lang}/ai: company autocomplete`);
  const selectionError = one(elements(fieldset), n => n.attrs.id === 'caseform-cases-error' && n.attrs['data-i18n'] === 'caseform.pick', `${lang}/ai: selection error inside fieldset`);
  assert.equal(children(fieldset)[0].tag, 'legend', `${lang}/ai: legend first`);
  assert.equal(children(fieldset)[1], selectionError, `${lang}/ai: selection error after legend`);
  const honey = one(fields,n => n.tag === 'input' && n.attrs.name === 'website',`${lang}/ai: honeypot`); assert.ok(Object.hasOwn(honey.attrs,'hidden') || honey.attrs['aria-hidden'] === 'true',`${lang}/ai: hidden honeypot`);
  for (const key of ['caseform.pick','caseform.error','caseform.done','caseform.sending']) { const message = one(nodes,n => n.attrs['data-i18n'] === key,`${lang}/ai: ${key}`); assert.ok(Object.hasOwn(message.attrs,'hidden'),`${lang}/ai: ${key} hidden`); }
  const serverError = one(fields,n => n.attrs['data-i18n'] === 'caseform.error',`${lang}/ai: server error`); assert.equal(serverError.attrs.role,'alert',`${lang}/ai: server error alert`);
  const sending = fields.find(n => n.attrs['data-i18n'] === 'caseform.sending'); assert.equal(sending.attrs.role, 'status', `${lang}/ai: sending status`);
  const done = one(nodes,n => n.attrs['data-i18n'] === 'caseform.done',`${lang}/ai: completion`); assert.equal(done.attrs.role,'status',`${lang}/ai: completion status`); assert.ok(done.attrs.tabindex,`${lang}/ai: completion focusable`);
  const submit = one(fields, n => n.tag === 'button' && n.attrs.type === 'submit', `${lang}/ai: submit`);
  assert.ok(!Object.hasOwn(submit.attrs, 'disabled'), `${lang}/ai: submit focusable`);
  const formParts = children(form), privacy = formParts[formParts.indexOf(submit) - 1];
  assert.equal(privacy?.tag, 'p', `${lang}/ai: privacy paragraph directly before submit`);
  one(children(privacy), n => n.tag === 'span' && n.attrs['data-i18n'] === 'caseform.privacy', `${lang}/ai: privacy statement`);
  const privacyLink = one(children(privacy), n => n.tag === 'a' && n.attrs['data-i18n'] === 'site.footer.privacy', `${lang}/ai: privacy link`);
  assert.equal(privacyLink.attrs.href, `${lang === 'en' ? '' : `/${lang}`}/legal#privacy`, `${lang}/ai: localized form privacy`);
}
function checkResources(html) {
  assert.doesNotMatch(html, /recovered|Always-on|Full-Time/, 'resources: no running-assistant claim');
  const nodes = elements(parseHTML(html));
  const hero = one(nodes, n => cls(n, 'hero-stat') && elements(n).some(child => child.attrs['data-i18n'] === 'resources_stat_3'), 'resources: tradeshow hero stat');
  const heroHours = text(one(elements(hero), n => n.tag === 'strong', 'resources: hero hours')).trim();
  const card = one(nodes, n => n.attrs['data-i18n'] === 'resources_card_1_stat', 'resources: card 1 stat');
  const cardHours = text(card).match(/\b\d+(?:-\d+)? hrs\b/)?.[0];
  assert.equal(heroHours, cardHours, 'resources: hero hours equal card 1 hours');
}
for (const page of pages) for (const lang of langs) checkPage(docs.get(route(page,lang)),lang,page);
for (const lang of langs) checkForm(docs.get(route('ai',lang)),lang);
const resourcesHtml = await read('resources.html'); checkResources(resourcesHtml);
const partials = [await read('scripts/partials/header.html'),await read('scripts/partials/footer.html')].join('\n');
const used = new Set([...pages.map(page => docs.get(route(page,'en'))),partials].flatMap(source => elements(parseHTML(source)).flatMap(n => [n.attrs['data-i18n'],n.attrs['data-i18n-ph']]).filter(Boolean)));
for (const key of Object.keys(copy)) assert.ok(used.has(key),`copy key used: ${key}`);
let mutations = 0;
for (const page of ['calculator','legal','operators','resources']) for (const lang of page === 'resources' ? ['en'] : langs) {
  const source = await read(file(page,lang));
  checkStructuredData(elements(parseHTML(source)),page,`${lang}/${page}`);
  assert.throws(() => checkStructuredData(elements(parseHTML(source.replace('Website redesign, new websites and landing pages for owner-run businesses, plus AI coaching and implementation.','Old description'))),page,`${lang}/${page}`),/organization description/);
  mutations++;
}
assert.throws(() => checkResources(resourcesHtml.replace('Working demo · Multilingual', '2-4 hrs/day recovered · Always-on')), error => { assert.match(error.message.split('\n')[0], /resources: no running-assistant claim$/, 'resources old line fired a different assertion'); return true; }, 'resources: old running-assistant line'); mutations++;
assert.throws(() => checkResources(resourcesHtml.replace('<strong>5-15 hrs</strong>', '<strong>15 hrs</strong>')), error => { assert.match(error.message.split('\n')[0], /resources: hero hours equal card 1 hours$/, 'resources old hero hours fired a different assertion'); return true; }, 'resources: old hero hours'); mutations++;
for (const page of pages) for (const lang of langs) {
  const html = docs.get(route(page,lang));
  const reject = (mutate,note,expectedPattern) => { const tree = parseHTML(html); mutate(tree,elements(tree)); const expected = expectedPattern && (error => { assert.match(error.message.split('\n')[0], expectedPattern, `${lang}/${page}: ${note} fired a different assertion`); return true; }); assert.throws(() => checkPage(serialize(tree),lang,page),expected,`${lang}/${page}: ${note}`); mutations++; };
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
  if (contracts[page].prices.length) {
    reject((_,nodes) => { const price = nodes.find(n => Object.hasOwn(n.attrs,'data-price-chf')); for (const currency of ['chf','eur','usd']) delete price.attrs[`data-price-${currency}`]; }, 'missing price occurrence');
    reject((_,nodes) => { const price = nodes.find(n => Object.hasOwn(n.attrs,'data-price-chf')); nodes.find(n => n.tag === 'main').children.push(structuredClone(price)); }, 'extra price occurrence');
  }
  reject((_,nodes) => { nodes.find(n => n.attrs.href === '#main').attrs.href = '#missing'; },'fragment target');
  reject((_,nodes) => { nodes.find(n => n.attrs['data-i18n'] === 'site.nav.websites').attrs.href = '/wrong'; },'menu link');
  reject((_,nodes) => { delete nodes.find(n => n.tag === 'a' && n.attrs.hreflang === lang).attrs['aria-current']; },'language current');
  reject((_,nodes) => { nodes.find(n => n.tag === 'a').attrs.onclick = 'return false'; },'inline event');
  reject((_,nodes) => { nodes.find(n => cls(n,'site-button')).attrs.class = 'site-check-link'; },'booking presentation');
  reject((_,nodes) => { nodes.find(n => (n.attrs.src ?? '').startsWith('/site.js')).attrs.src = '/site.js?v=stale'; },'script hash');
  reject((_,nodes) => { nodes.find(n => (n.attrs.href ?? '').startsWith('/site.css')).attrs.href = '/site.css?v=stale'; },'stylesheet hash');
  reject((_,nodes) => { delete nodes.find(n => (n.attrs.src ?? '').startsWith('/site.js')).attrs.defer; },'script defer');
  reject((_,nodes) => { delete nodes.find(n => cls(n,'site-bar')).attrs.inert; },'bar inert');
  const findKey = (nodes, key) => nodes.find(n => n.attrs['data-i18n'] === key);
  for (const change of [n => { delete n.attrs['data-i18n']; }, n => { n.tag = 'span'; }, n => { n.attrs.class = ''; }]) reject((_,nodes) => change(findKey(nodes, 'site.cta.free')), 'hero free-call contract');
  reject((_,nodes) => { const free = findKey(nodes, 'site.cta.free'), parent = nodes.find(n => children(n).includes(free)); parent.children.unshift(...parent.children.splice(parent.children.indexOf(free), 1)); }, 'hero note adjacency');
  if (['index', 'websites'].includes(page)) reject((_,nodes) => { const free = findKey(nodes, 'site.cta.free'), wrapper = nodes.find(n => children(n).includes(free)), actions = nodes.find(n => children(n).includes(wrapper)); actions.children.splice(actions.children.indexOf(wrapper), 1, ...wrapper.children); }, 'hero note wrapper');
  for (const key of ['site.nav.menu', 'site.nav.close']) reject((_,nodes) => { const toggle = nodes.find(n => cls(n, 'site-menu-toggle')); delete elements(toggle).find(n => n.attrs['data-i18n'] === key).attrs['data-i18n']; }, 'menu labels');
  if (page === 'websites') {
    reject((_,nodes) => { nodes.find(node => node.tag === 'title').children = [{type:'text', value:'Old title'}]; }, 'old Websites title', /title names redesign$/);
    reject((_,nodes) => { const question = findKey(nodes, 'faq.move.q'); const details = nodes.find(node => children(node).includes(question)); details.children = details.children.filter(node => node !== question); }, 'move question removed', /move question$/);
    for (const id of ['landing-page', 'website-refresh', 'larger-site']) {
      reject((_,nodes) => { const card = nodes.find(n => n.attrs.id === id); card.children.reverse(); }, 'package order');
      reject((_,nodes) => { children(nodes.find(n => n.attrs.id === id))[1].attrs.class = ''; }, 'package price style');
      reject((_,nodes) => { nodes.find(n => n.attrs.id === id).attrs.id = 'wrong'; }, 'package target');
    }
    reject((_,nodes) => { nodes.find(n => cls(n, 'site-package-featured')).attrs.class = 'site-package'; }, 'refresh highlighted');
    reject((_,nodes) => { findKey(nodes, 'web.own').attrs.class = ''; }, 'ownership lead');
    reject((_,nodes) => { const own = findKey(nodes, 'web.own'), parent = nodes.find(n => children(n).includes(own)); parent.children.push(...parent.children.splice(parent.children.indexOf(own), 1)); }, 'ownership below heading');
    reject((_,nodes) => { nodes.find(n => n.tag === 'a' && n.attrs['data-i18n'] === 'faq.pay.q').attrs.href = '#offers'; }, 'payment destination');
    reject((_,nodes) => { const link = nodes.find(n => n.tag === 'a' && n.attrs['data-i18n'] === 'faq.pay.q'), parent = nodes.find(n => children(n).includes(link)); parent.children.unshift(...parent.children.splice(parent.children.indexOf(link), 1)); }, 'payment below cards');
    reject((_,nodes) => { nodes.find(n => n.attrs.id === 'payment').attrs.id = 'other'; }, 'payment details id');
    for (const index of [1, 2, 3]) {
      reject((_,nodes) => { findKey(nodes, `web.fit.a${index}`).tag = 'span'; }, 'fit answer link');
      reject((_,nodes) => { findKey(nodes, `web.fit.a${index}`).attrs.href = '#offers'; }, 'fit answer destination');
    }
    for (const key of ['web.care.h2', 'web.extra.h3']) reject((_,nodes) => { findKey(nodes, key).tag = 'h3'; }, 'matching care headings');
    reject((_,nodes) => { nodes.find(n => cls(n, 'site-care-price')).attrs.class = ''; }, 'care price style');
    reject((_,nodes) => { nodes.find(n => n.attrs.id === 'proof').attrs.class += ' site-sand'; }, 'proof cream');
    for (const className of ['site-project', 'site-quote']) reject((_,nodes) => { const proof = nodes.find(n => n.attrs.id === 'proof'); elements(proof).find(n => cls(n, className)).children.pop(); }, 'proof matches Home');
    reject((_,nodes) => { findKey(elements(nodes.find(n => n.attrs.id === 'proof')), 'home.work.link').attrs.href = route('story', lang); }, 'proof work destination');
  }
  if (page === 'index') {
    reject((_,nodes) => { nodes.find(node => node.tag === 'title').children = [{type:'text', value:'Old title'}]; }, 'old Home title', /title names redesign$/);
    reject((_,nodes) => { findKey(nodes, 'home.eyebrow').children = [{type:'text', value:'Websites and landing pages'}]; }, 'old Home eyebrow', /first screen names redesign$/);
    reject((_,nodes) => { findKey(nodes, 'site.portrait.caption').tag = 'p'; }, 'portrait caption');
    reject((_,nodes) => { const figure = elements(nodes.find(n => n.attrs.id === 'hero')).find(n => n.tag === 'figure'); children(figure)[0].tag = 'figure'; }, 'portrait wrapper');
    reject((_,nodes) => { const figure = elements(nodes.find(n => n.attrs.id === 'hero')).find(n => n.tag === 'figure'); figure.attrs.class = 'site-portrait'; }, 'portrait frame excludes caption');
  }
  if (page === 'work') for (const [key,value] of [['loading','lazy'], ['fetchpriority','auto']]) reject((_,nodes) => { elements(nodes.find(n => n.attrs.id === 'jahresanzeigen')).find(n => n.tag === 'img').attrs[key] = value; }, 'first screenshot priority');
  if (page === 'ai') {
    reject((_,nodes) => { const main = nodes.find(node => node.tag === 'main'); main.children = main.children.filter(node => node.attrs?.id !== 'coaching'); }, 'coaching section removed', /section order$/);
    reject((_,nodes) => { const main = nodes.find(node => node.tag === 'main'), cases = main.children.findIndex(node => node.attrs?.id === 'cases'), who = main.children.findIndex(node => node.attrs?.id === 'who'); [main.children[cases], main.children[who]] = [main.children[who], main.children[cases]]; }, 'cases after who', /section order$/);
    const coachingPrice = nodes => elements(nodes.find(node => node.attrs.id === 'coaching')).find(node => Object.hasOwn(node.attrs, 'data-price-chf'));
    const reviewPriceRow = nodes => { const credit = findKey(nodes, 'ai.bsr.note'); return nodes.find(node => cls(node, 'site-ai-price') && children(node).includes(credit)); };
    const reviewPrice = nodes => elements(reviewPriceRow(nodes)).find(node => Object.hasOwn(node.attrs, 'data-price-chf'));
    reject((_,nodes) => { const price = coachingPrice(nodes); for (const currency of ['chf','eur','usd']) delete price.attrs[`data-price-${currency}`]; }, 'coaching price missing', /coaching price$/);
    reject((_,nodes) => { coachingPrice(nodes).attrs['data-price-usd'] = '1'; }, 'coaching price USD 1', /coaching price table$/);
    reject((_,nodes) => { const coaching = coachingPrice(nodes), review = reviewPrice(nodes); for (const currency of ['chf','eur','usd']) [coaching.attrs[`data-price-${currency}`], review.attrs[`data-price-${currency}`]] = [review.attrs[`data-price-${currency}`], coaching.attrs[`data-price-${currency}`]]; [coaching.children, review.children] = [review.children, coaching.children]; }, 'coaching and review prices swapped', /coaching price table$/);
    reject((_,nodes) => { const booking = elements(nodes.find(node => node.attrs.id === 'coaching')).find(node => node.tag === 'a' && node.attrs.href === action('book', 'ai', 'coaching', lang)); const parent = nodes.find(node => children(node).includes(booking)); parent.children = parent.children.filter(node => node !== booking); }, 'coaching booking removed', /exact book actions$/);
    reject((_,nodes) => { const booking = elements(nodes.find(node => node.attrs.id === 'integration')).find(node => node.tag === 'a' && node.attrs.href === action('book', 'ai', 'implementation', lang)); const parent = nodes.find(node => children(node).includes(booking)); parent.children = parent.children.filter(node => node !== booking); }, 'implementation booking removed', /exact book actions$/);
    for (const [section, position] of [['coaching', 'coaching'], ['integration', 'implementation']]) reject((_,nodes) => { const booking = elements(nodes.find(node => node.attrs.id === section)).find(node => node.tag === 'a' && node.attrs.href === action('book', 'ai', position, lang)); delete elements(booking).find(node => node.attrs['data-i18n'] === 'site.cta.book').attrs['data-i18n']; }, `${position} booking label removed`, new RegExp(`${position} booking label$`));
    reject((_,nodes) => { const coaching = elements(nodes.find(node => node.attrs.id === 'coaching')).find(node => node.tag === 'a' && node.attrs.href === action('book', 'ai', 'coaching', lang)); const implementation = elements(nodes.find(node => node.attrs.id === 'integration')).find(node => node.tag === 'a' && node.attrs.href === action('book', 'ai', 'implementation', lang)); [coaching.attrs.href, implementation.attrs.href] = [implementation.attrs.href, coaching.attrs.href]; }, 'coaching and implementation labels swapped', /coaching booking$/);
    if (lang === 'de') {
      reject((_,nodes) => { const booking = elements(nodes.find(node => node.attrs.id === 'coaching')).find(node => node.tag === 'a' && node.attrs.href === action('book', 'ai', 'coaching', lang)); booking.attrs.href = action('book', 'ai', 'coaching', 'en'); }, 'German coaching booking uses English calendar', /exact book actions$/);
      reject((_,nodes) => { const booking = elements(nodes.find(node => node.attrs.id === 'integration')).find(node => node.tag === 'a' && node.attrs.href === action('book', 'ai', 'implementation', lang)); booking.attrs.href = action('book', 'ai', 'implementation', 'en'); }, 'German implementation booking uses English calendar', /exact book actions$/);
    }
    reject((_,nodes) => { elements(nodes.find(node => node.attrs.id === 'coaching')).find(node => cls(node, 'site-ai-coaching')).attrs.class += ' site-ai-offer'; }, 'coaching row made a numbered step', /coaching is not a numbered step$/);
    reject((_,nodes) => { findKey(nodes, 'ai.cs3.name').children = [{type:'text', value:'A customer assistant built in 3 hours'}]; }, 'case study 3 old running-assistant name', /ai\.cs3\.name says demo$/);
    reject((_,nodes) => { findKey(nodes, 'ai.cs3.text').children = [{type:'text', value:'A multilingual chatbot that answers recurring customer questions around the clock.'}]; }, 'case study 3 old running-assistant text', /ai\.cs3\.text says demo$/);
    reject((tree,nodes) => { const script = nodes.find(node => node.tag === 'script' && node.attrs.type === 'application/ld+json'); const value = JSON.parse(script.children.map(child => child.value ?? serialize(child)).join('')); const objects = value['@graph'] ?? value; const service = objects.find(entry => entry.name === 'AI coaching'); service.offers.price = '901'; script.children = [{type:'text', value:JSON.stringify(value)}]; }, 'AI coaching JSON-LD price 901', /coaching page and JSON-LD CHF agree$/);
    reject((_,nodes) => { const question = findKey(nodes, 'ai.faq5.q'); const details = nodes.find(node => children(node).includes(question)); details.children = details.children.filter(node => node !== question); }, 'AI confidential-data question removed', /AI confidential-data question$/);
    reject((_,nodes) => { nodes.find(n => cls(n, 'site-ai-offer')).children.reverse(); }, 'AI step order');
    reject((_,nodes) => { reviewPriceRow(nodes).attrs.class = ''; }, 'AI price class');
    reject((_,nodes) => { findKey(nodes, 'ai.bsr.note').tag = 'p'; }, 'AI credit note');
    reject((_,nodes) => { const price = reviewPriceRow(nodes), offer = nodes.find(n => children(n).includes(price)), credit = findKey(nodes, 'ai.bsr.note'); price.children = price.children.filter(n => n !== credit); offer.children.push(credit); }, 'AI credit placement');
  }

}
// Form mutations run separately so every accessibility/privacy rule is exercised.
for (const lang of langs) {
  const html = docs.get(route('ai',lang));
  const reject = (mutate, note) => { const tree = parseHTML(html); mutate(elements(tree)); assert.throws(() => checkForm(serialize(tree), lang), undefined, `${lang}/ai: ${note}`); mutations++; };
  for (const target of ['fieldset', 'cs1', 'cs2', 'cs3', 'firstName', 'email']) for (const attribute of ['aria-describedby', 'aria-invalid']) reject(nodes => { const field = nodes.find(n => target === 'fieldset' ? n.tag === 'fieldset' : n.attrs.value === target || n.attrs.name === target); field.attrs[attribute] = attribute === 'aria-invalid' ? 'false' : 'caseform-cases-error'; }, 'hidden errors not described');
  reject(nodes => { nodes.find(n => n.attrs.name === 'email').attrs.spellcheck = 'true'; }, 'email spellcheck');
  reject(nodes => { const fieldset = nodes.find(n => n.tag === 'fieldset'); fieldset.children.reverse(); }, 'selection error order');
  reject(nodes => { const fieldset = nodes.find(n => n.tag === 'fieldset'), error = nodes.find(n => n.attrs.id === 'caseform-cases-error'); fieldset.children = fieldset.children.filter(n => n !== error); nodes.find(n => n.tag === 'form').children.push(error); }, 'selection error containment');
  reject(nodes => { delete nodes.find(n => n.attrs.id === 'caseform-sending').attrs.role; }, 'sending status');
  reject(nodes => { nodes.find(n => n.tag === 'button' && n.attrs.type === 'submit').attrs.disabled = ''; }, 'submit focus retained');
  reject(nodes => { const form = nodes.find(n => n.tag === 'form'), link = elements(form).find(n => n.attrs['data-i18n'] === 'site.footer.privacy'); link.attrs.href = lang === 'en' ? '/de/legal#privacy' : '/legal#privacy'; }, 'localized privacy URL');
  reject(nodes => { const statement = nodes.find(n => n.attrs['data-i18n'] === 'caseform.privacy'); statement.tag = 'div'; }, 'privacy statement span');
  reject(nodes => { const form = nodes.find(n => n.tag === 'form'), paragraph = children(form).find(n => elements(n).some(n => n.attrs['data-i18n'] === 'caseform.privacy')); form.children.push(...form.children.splice(form.children.indexOf(paragraph), 1)); }, 'privacy directly above submit');
}
const changed = structuredClone(copy); changed['home.h1'].en = 'Changed'; assert.throws(() => checkPage(docs.get('/'),'en','index',changed),/exact|drift/,'copy mutation fails'); mutations++;
const absent = new Set(used); absent.delete(Object.keys(copy)[0]); assert.throws(() => { for (const key of Object.keys(copy)) assert.ok(absent.has(key),`copy key used: ${key}`); },/copy key used/,'coverage mutation fails'); mutations++;
const css = await read('site.css'); assert.ok(!css.includes('html.js'),'menu no html.js'); assert.match(css,/@media\s*\(max-width:\s*959px\)[\s\S]*?\.site-menu\s*\{\s*display:\s*none/s,'menu default closed'); assert.match(css,/\.site-menu\.site-menu-open\s*\{\s*display:\s*flex/s,'menu open class'); assert.match(css,/@media\s*\(scripting:\s*none\)[\s\S]*?\.site-menu\s*\{\s*display:\s*flex/s,'noscript menu'); assert.match(css,/@media\s*\(max-width:\s*479px\)[\s\S]*?body\.site\s+\.site-header-row\s*>\s*\.site-button\s*\{\s*display:\s*none/s,'specific mobile header hide');
function checkCSSDeclarations(source) {
  const seen = new Map();
  // Read rule blocks recursively, excluding media-specific and keyframe rules.
  function visit(input) {
    let offset = 0;
    while (offset < input.length) {
      const open = input.indexOf('{', offset); if (open < 0) break;
      const selector = input.slice(offset, open).trim();
      let depth = 1, end = open + 1;
      while (end < input.length && depth) { if (input[end] === '{') depth++; if (input[end] === '}') depth--; end++; }
      const body = input.slice(open + 1, end - 1);
      offset = end;
      if (selector.startsWith('@media') || selector.startsWith('@keyframes')) continue;
      if (selector.startsWith('@')) { visit(body); continue; }
      const selectors = []; let start = 0, parentheses = 0;
      for (let index = 0; index <= selector.length; index++) {
        if (selector[index] === '(') parentheses++;
        if (selector[index] === ')') parentheses--;
        if (index === selector.length || (selector[index] === ',' && parentheses === 0)) { selectors.push(selector.slice(start,index).trim()); start = index + 1; }
      }
      for (const entry of selectors) {
        if (!seen.has(entry)) seen.set(entry, new Set());
        for (const declaration of body.split(';').filter(value => value.trim())) {
          const property = declaration.slice(0, declaration.indexOf(':')).trim();
          assert.ok(!seen.get(entry).has(property), `duplicate CSS property: ${entry} / ${property}`);
          seen.get(entry).add(property);
        }
      }
    }
  }
  visit(source.replace(/\/\*[\s\S]*?\*\//g, ''));
}
checkCSSDeclarations(css);
assert.throws(() => checkCSSDeclarations(`${css}\nbody.site p { max-width: 68ch; }`), /duplicate CSS property/); mutations++;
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
