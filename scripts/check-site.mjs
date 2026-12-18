#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { parseHTML, serialize, decode, localizeAction, loadSiteCopy, assertEnglishCopyDrift, patchPartial, stampLocalAssetVersions } from './build-lang-pages.mjs';
import { renderNotes } from './build-notes.mjs';
import { checkLook, scrollKeyframeProperties } from './check-look.mjs';

const root = new URL('../', import.meta.url), origin = 'https://www.gamperklimmek.com';
const rootPath = fileURLToPath(root);
// Keep the private name out of this public repository's source.
const privateName = ['Matt', 'hias'].join('');
const read = name => readFile(new URL(name, root), 'utf8');
const allowed = (await read('.vercelignore')).trim().split(/\r?\n/).slice(1).map(line => line.slice(2));
const copy = JSON.parse(await read('scripts/site-copy.json')).copy;
const notesRenderContext = await (async () => {
  const meta = JSON.parse(await read('scripts/lang-meta.json')), bindings = JSON.parse(await read('scripts/lang-bindings.json'));
  const source = await read('i18n.js'), engine = source.indexOf('/* ── ENGINE');
  assert.ok(engine >= 0, 'Notes fixture translations engine boundary');
  const translations = vm.runInNewContext(source.slice(0, engine) + '\ntranslations;', {}, { timeout: 1000 }); await loadSiteCopy(translations);
  return { meta, bindings, translations, header: await read('scripts/partials/header.html'), footer: await read('scripts/partials/footer.html') };
})();
// This checker deliberately has its own, small Notes inventory.  It tests the
// published content rather than agreeing with the generator about what it did.
let notesIndex = JSON.parse(await read('scripts/notes/index.json'));
const noteDate = value => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number), date = new Date(`${value}T00:00:00Z`);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};
let publishedNotes = (notesIndex.articles ?? []).filter(article => noteDate(article.date)).sort((a, b) => b.date.localeCompare(a.date));
const noteRoute = (article, lang) => lang === 'de' ? `/de/notes/${article.de.slug}` : `/notes/${article.en.slug}`;
let notesPresent = publishedNotes.length > 0;
function setNotesContent(value) { notesIndex = value; publishedNotes = (notesIndex.articles ?? []).filter(article => noteDate(article.date)).sort((a, b) => b.date.localeCompare(a.date)); notesPresent = publishedNotes.length > 0; }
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
const hashes = Object.fromEntries(await Promise.all(['site.js', 'currency.js', 'cookie-consent.js', 'site.css', 'fonts.css'].map(async name => [name, createHash('sha256').update(await read(name)).digest('hex').slice(0, 10)])));
const contracts = {
  index: { sections: [['hero','home.h1'],['words','words.h2'],['build','home.work.h2'],['work','home.live.h2'],['offers','site.offer.wr.name'],['jess','home.jess.h2'],['beyond','home.beyond.h2'],['check','home.check.h2'],['close','close.h2']], actions: { book: ['nav','menu','hero','bar','close'], check: ['menu','check','close'] }, prices: [['4900','4900','5700'],['2900','2900','3400'],['4900','4900','5700'],['2900','2900','3400'],['900','900','940']] },
  websites: { sections: [['hero','web.h1'],['offers','web.offers.h2'],['campaign','web.camp.h2'],['process','web.process.h2'],['proof','web.proof.h2'],['care','web.care.h2'],['count','web.count.h2'],['questions','site.faq.h2'],['close','close.h2']], actions: { book: ['nav','menu','hero','offers-landing','offers-refresh','offers-larger','campaign','bar','close'], check: ['menu','hero','close'] }, prices: [['4900','4900','5700'],['2900','2900','3400'],['195','195','230']] },
  work: { sections: [['hero','work.h1'],['jahresanzeigen','work.ja.text'],['xolo','work.xolo.text'],['planet-scuba-mexico','work.psm.text'],['planet-scuba-travel','work.pst.text'],['200bar','work.200.text'],['close','close.h2']], actions: { book: ['nav','menu','hero','bar','close'], check: ['menu','close'] }, prices: [] },
  story: { sections: [['hero','story.h1'],['why','story.why.h2'],['timeline','story.time.h2'],['close','close.h2']], actions: { book: ['nav','menu','hero','bar','close'], check: ['menu','close'] }, prices: [] },
  ai: { sections: [['hero','ai.h1'],['coaching','ai.coach.h2'],['integration','ai.int.h2'],['who','ai.who.h2'],['cases','ai.cases.h2'],['questions','site.faq.h2'],['close','ai.close.h2']], actions: { book: ['nav','menu','hero','coaching','implementation','bar','close'], check: ['menu'] }, prices: [['900','900','940'],['950','950','990'],['2900','2900','3000'],['390','390','390']] }
};

// Literal baseline action addresses and labels. Do not derive these from page markup.
const literalActions = {
 "index:en": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-nav"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-menu"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-menu"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-hero"],
  ["self","self-check","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-self-check"],
  ["check","check","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-check"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-close"],
  ["check","close","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-close"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-footer"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-footer"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-bar"],
 ],
 "index:de": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-nav-de&lang=de"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-menu-de&lang=de"],
  ["check","menu","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-menu-de"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-hero-de&lang=de"],
  ["self","self-check","https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-self-check-de"],
  ["check","check","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-check-de"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-close-de&lang=de"],
  ["check","close","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-close-de"],
  ["self","footer","https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-footer-de"],
  ["check","footer","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-footer-de"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-bar-de&lang=de"],
 ],
 "index:fr": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-nav-fr"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-menu-fr"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-menu-fr"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-hero-fr"],
  ["self","self-check","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-self-check-fr"],
  ["check","check","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-check-fr"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-close-fr"],
  ["check","close","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-close-fr"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-footer-fr"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-footer-fr"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=home-bar-fr"],
 ],
 "websites:en": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-nav"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-menu"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-menu"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-hero"],
  ["check","hero","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-hero"],
  ["book","offers-refresh","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-offers-refresh"],
  ["book","offers-landing","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-offers-landing"],
  ["book","offers-larger","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-offers-larger"],
  ["book","campaign","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-campaign"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-close"],
  ["check","close","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-close"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-footer"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-footer"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-bar"],
 ],
 "websites:de": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-nav-de&lang=de"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-menu-de&lang=de"],
  ["check","menu","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-menu-de"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-hero-de&lang=de"],
  ["check","hero","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-hero-de"],
  ["book","offers-refresh","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-offers-refresh-de&lang=de"],
  ["book","offers-landing","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-offers-landing-de&lang=de"],
  ["book","offers-larger","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-offers-larger-de&lang=de"],
  ["book","campaign","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-campaign-de&lang=de"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-close-de&lang=de"],
  ["check","close","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-close-de"],
  ["self","footer","https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-footer-de"],
  ["check","footer","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-footer-de"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-bar-de&lang=de"],
 ],
 "websites:fr": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-nav-fr"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-menu-fr"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-menu-fr"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-hero-fr"],
  ["check","hero","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-hero-fr"],
  ["book","offers-refresh","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-offers-refresh-fr"],
  ["book","offers-landing","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-offers-landing-fr"],
  ["book","offers-larger","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-offers-larger-fr"],
  ["book","campaign","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-campaign-fr"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-close-fr"],
  ["check","close","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-close-fr"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-footer-fr"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-footer-fr"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=websites-bar-fr"],
 ],
 "work:en": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-nav"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-menu"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-menu"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-hero"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-close"],
  ["check","close","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-close"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-footer"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-footer"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-bar"],
 ],
 "work:de": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-nav-de&lang=de"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-menu-de&lang=de"],
  ["check","menu","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-menu-de"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-hero-de&lang=de"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-close-de&lang=de"],
  ["check","close","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-close-de"],
  ["self","footer","https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-footer-de"],
  ["check","footer","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-footer-de"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-bar-de&lang=de"],
 ],
 "work:fr": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-nav-fr"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-menu-fr"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-menu-fr"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-hero-fr"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-close-fr"],
  ["check","close","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-close-fr"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-footer-fr"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-footer-fr"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=work-bar-fr"],
 ],
 "story:en": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-nav"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-menu"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-menu"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-hero"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-close"],
  ["check","close","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-close"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-footer"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-footer"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-bar"],
 ],
 "story:de": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-nav-de&lang=de"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-menu-de&lang=de"],
  ["check","menu","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-menu-de"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-hero-de&lang=de"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-close-de&lang=de"],
  ["check","close","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-close-de"],
  ["self","footer","https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-footer-de"],
  ["check","footer","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-footer-de"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-bar-de&lang=de"],
 ],
 "story:fr": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-nav-fr"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-menu-fr"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-menu-fr"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-hero-fr"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-close-fr"],
  ["check","close","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-close-fr"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-footer-fr"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-footer-fr"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=story-bar-fr"],
 ],
 "ai:en": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-nav"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-menu"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-menu"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-hero"],
  ["book","coaching","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-coaching"],
  ["book","implementation","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-implementation"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-close"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-footer"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-footer"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-bar"],
 ],
 "ai:de": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-nav-de&lang=de"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-menu-de&lang=de"],
  ["check","menu","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-menu-de"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-hero-de&lang=de"],
  ["book","coaching","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-coaching-de&lang=de"],
  ["book","implementation","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-implementation-de&lang=de"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-close-de&lang=de"],
  ["self","footer","https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-footer-de"],
  ["check","footer","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-footer-de"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-bar-de&lang=de"],
 ],
 "ai:fr": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-nav-fr"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-menu-fr"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-menu-fr"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-hero-fr"],
  ["book","coaching","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-coaching-fr"],
  ["book","implementation","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-implementation-fr"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-close-fr"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-footer-fr"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-footer-fr"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=ai-bar-fr"],
 ],
 "operators:en": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-nav"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-menu"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-menu"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-hero"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-close"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-footer"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-footer"],
 ],
 "operators:de": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-nav-de&lang=de"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-menu-de&lang=de"],
  ["check","menu","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-menu-de"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-hero-de&lang=de"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-close-de&lang=de"],
  ["self","footer","https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-footer-de"],
  ["check","footer","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-footer-de"],
 ],
 "operators:fr": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-nav-fr"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-menu-fr"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-menu-fr"],
  ["book","hero","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-hero-fr"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-close-fr"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-footer-fr"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=operators-footer-fr"],
 ],
 "calculator:en": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-nav"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-menu"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-menu"],
  ["book","results","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-results"],
  ["book","workflows","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-workflows"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-footer"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-footer"],
 ],
 "calculator:de": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-nav-de&lang=de"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-menu-de&lang=de"],
  ["check","menu","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-menu-de"],
  ["book","results","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-results-de&lang=de"],
  ["book","workflows","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-workflows-de&lang=de"],
  ["self","footer","https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-footer-de"],
  ["check","footer","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-footer-de"],
 ],
 "calculator:fr": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-nav-fr"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-menu-fr"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-menu-fr"],
  ["book","results","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-results-fr"],
  ["book","workflows","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-workflows-fr"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-footer-fr"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=calculator-footer-fr"],
 ],
 "legal:en": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-nav"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-menu"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-menu"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-footer"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-footer"],
 ],
 "legal:de": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-nav-de&lang=de"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-menu-de&lang=de"],
  ["check","menu","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-menu-de"],
  ["self","footer","https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-footer-de"],
  ["check","footer","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-footer-de"],
 ],
 "legal:fr": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-nav-fr"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-menu-fr"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-menu-fr"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-footer-fr"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=legal-footer-fr"],
 ],
 "resources:en": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=resources-nav"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=resources-menu"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=resources-menu"],
  ["book","success","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=resources-success"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=resources-footer"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=resources-footer"],
 ],
 "404:en": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=404-nav"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=404-menu"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=404-menu"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=404-footer"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=404-footer"],
 ],
 "notes:en": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-nav"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-menu"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-menu"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-close"],
  ["check","close","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-close"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-footer"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-footer"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-bar"],
 ],
 "notes:de": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-nav-de&lang=de"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-menu-de&lang=de"],
  ["check","menu","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-menu-de"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-close-de&lang=de"],
  ["check","close","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-close-de"],
  ["self","footer","https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-footer-de"],
  ["check","footer","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-footer-de"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-bar-de&lang=de"],
 ],
 "notes-article:en": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-nav"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-menu"],
  ["check","menu","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-menu"],
  ["self","notes-article","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-close"],
  ["check","close","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-close"],
  ["self","footer","https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-footer"],
  ["check","footer","https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-footer"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-bar"],
 ],
 "notes-article:de": [
  ["book","nav","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-nav-de&lang=de"],
  ["book","menu","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-menu-de&lang=de"],
  ["check","menu","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-menu-de"],
  ["self","notes-article","https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-de"],
  ["book","close","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-close-de&lang=de"],
  ["check","close","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-close-de"],
  ["self","footer","https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-footer-de"],
  ["check","footer","https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-footer-de"],
  ["book","bar","https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-bar-de&lang=de"],
 ],
};

const docs = new Map(); for (const page of pages) for (const lang of langs) docs.set(route(page, lang), await read(file(page, lang)));
const actionOrder = (page, lang) => literalActions[`${page}:${lang}`];
const actionExpect = (page, lang, kind) => actionOrder(page, lang)?.filter(([type]) => type === kind);
const expected = (kind, page, lang) => {
  const actions = actionExpect(page, lang, kind);
  assert.ok(actions?.length, `${page}:${lang}: literal ${kind} actions`);
  return actions.map(([, , href]) => href);
};
const expectedAt = (kind, page, lang, position) => one(actionExpect(page, lang, kind) ?? [], ([, at]) => at === position, `${page}:${lang}: literal ${kind} ${position}`)[2];

// Article prose has its own closed set of actions.  Keep these literal: article
// copy may name any action, so a host is not enough to tell us which one it is.
const articleToolAddresses = {
  en: [
    'https://link.gamperklimmek.com/widget/bookings/30min_conversation?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article',
    'https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article',
    'https://audit.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article'
  ],
  de: [
    'https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-de&lang=de',
    'https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-de',
    'https://audit.gamperklimmek.com/de/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-de'
  ]
};
const firstArticleLinks = {
  en: [
    ['7-question Website Self-Check', 'https://check.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article'],
    ['Website Refresh', 'https://refresh.gamperklimmek.com/?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article']
  ],
  de: [
    ['Website-Selbstcheck mit 7 Fragen', 'https://check.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-de'],
    ['Website Refresh', 'https://refresh.gamperklimmek.com/de?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=notes-article-de']
  ]
};

// These navigation addresses are deliberately independent of the shared
// partials.  Order is part of the contract: a correct destination in the
// wrong footer slot is still a regression.
const literalNavigationLinks = {
  en: [['site.nav.websites', 'www.gamperklimmek.com', '/websites'], ['site.nav.work', 'www.gamperklimmek.com', '/work'], ['site.nav.about', 'www.gamperklimmek.com', '/story'], ['site.nav.ai', 'www.gamperklimmek.com', '/ai'], ['site.nav.notes', 'www.gamperklimmek.com', '/notes']],
  de: [['site.nav.websites', 'www.gamperklimmek.com', '/de/websites'], ['site.nav.work', 'www.gamperklimmek.com', '/de/work'], ['site.nav.about', 'www.gamperklimmek.com', '/de/story'], ['site.nav.ai', 'www.gamperklimmek.com', '/de/ai'], ['site.nav.notes', 'www.gamperklimmek.com', '/de/notes']],
  fr: [['site.nav.websites', 'www.gamperklimmek.com', '/fr/websites'], ['site.nav.work', 'www.gamperklimmek.com', '/fr/work'], ['site.nav.about', 'www.gamperklimmek.com', '/fr/story'], ['site.nav.ai', 'www.gamperklimmek.com', '/fr/ai'], ['site.nav.notes', 'www.gamperklimmek.com', '/notes']]
};
const literalFooterLinks = {
  en: [['site.nav.websites', 'www.gamperklimmek.com', '/websites'], ['site.nav.work', 'www.gamperklimmek.com', '/work'], ['site.nav.about', 'www.gamperklimmek.com', '/story'], ['site.nav.ai', 'www.gamperklimmek.com', '/ai'], ['site.nav.notes', 'www.gamperklimmek.com', '/notes'], ['check.self.h3', 'check.gamperklimmek.com', '/'], ['check.site.h3', 'audit.gamperklimmek.com', '/'], ['site.footer.calculator', 'www.gamperklimmek.com', '/calculator'], [null, '', 'hello@gamperklimmek.com'], ['site.footer.legal', 'www.gamperklimmek.com', '/legal'], ['site.footer.privacy', 'www.gamperklimmek.com', '/legal#privacy']],
  de: [['site.nav.websites', 'www.gamperklimmek.com', '/de/websites'], ['site.nav.work', 'www.gamperklimmek.com', '/de/work'], ['site.nav.about', 'www.gamperklimmek.com', '/de/story'], ['site.nav.ai', 'www.gamperklimmek.com', '/de/ai'], ['site.nav.notes', 'www.gamperklimmek.com', '/de/notes'], ['check.self.h3', 'check.gamperklimmek.com', '/de'], ['check.site.h3', 'audit.gamperklimmek.com', '/de/'], ['site.footer.calculator', 'www.gamperklimmek.com', '/de/calculator'], [null, '', 'hello@gamperklimmek.com'], ['site.footer.legal', 'www.gamperklimmek.com', '/de/legal'], ['site.footer.privacy', 'www.gamperklimmek.com', '/de/legal#privacy']],
  fr: [['site.nav.websites', 'www.gamperklimmek.com', '/fr/websites'], ['site.nav.work', 'www.gamperklimmek.com', '/fr/work'], ['site.nav.about', 'www.gamperklimmek.com', '/fr/story'], ['site.nav.ai', 'www.gamperklimmek.com', '/fr/ai'], ['site.nav.notes', 'www.gamperklimmek.com', '/notes'], ['check.self.h3', 'check.gamperklimmek.com', '/'], ['check.site.h3', 'audit.gamperklimmek.com', '/'], ['site.footer.calculator', 'www.gamperklimmek.com', '/fr/calculator'], [null, '', 'hello@gamperklimmek.com'], ['site.footer.legal', 'www.gamperklimmek.com', '/fr/legal'], ['site.footer.privacy', 'www.gamperklimmek.com', '/fr/legal#privacy']]
};
const literalFooterLabels = { index: 'home', websites: 'websites', work: 'work', story: 'story', ai: 'ai', operators: 'operators', calculator: 'calculator', legal: 'legal', resources: 'resources', '404': '404', notes: 'notes', 'notes-article': 'notes-article' };
const literalCheckCopy = {
  'check.self.get': {
    en: 'Your result on screen. For your three priorities in order, we ask for your first name and email.',
    de: 'Ihr Ergebnis auf dem Bildschirm. Für Ihre drei Prioritäten in der richtigen Reihenfolge fragen wir nach Vorname und E-Mail.',
    fr: 'Votre résultat à l’écran. Pour vos trois priorités dans l’ordre, nous vous demandons votre prénom et votre e-mail.'
  },
  'web.camp.price': {
    en: 'A separate quote after the call', de: 'Separate Offerte nach dem Gespräch', fr: 'Devis séparé après l’appel'
  }
};
function checkLiteralCheckCopy(source, note = 'copy') {
  for (const [key, values] of Object.entries(literalCheckCopy)) for (const lang of langs) assert.equal(source[key]?.[lang], values[lang], `${note}: exact ${key} ${lang}`);
}
function linkAddress(node) {
  const url = new URL(node.attrs.href, origin);
  return [node.attrs['data-i18n'] ?? null, url.hostname, `${url.pathname}${url.hash}`];
}
function navigationFor(lang) {
  return notesPresent ? literalNavigationLinks[lang] : literalNavigationLinks[lang].filter(([key]) => key !== 'site.nav.notes');
}
function footerFor(lang) {
  return notesPresent ? literalFooterLinks[lang] : literalFooterLinks[lang].filter(([key]) => key !== 'site.nav.notes');
}
function checkSharedDestinations(header, footer, page, lang, note) {
  const navigation = navigationFor(lang), footerExpected = footerFor(lang);
  for (const name of ['site-nav', 'site-menu']) {
    const nav = one(elements(header), node => cls(node, name), `${note}: ${name}`);
    const links = elements(nav).filter(node => node.tag === 'a' && navigation.some(([key]) => node.attrs['data-i18n'] === key));
    assert.deepEqual(links.map(linkAddress), navigation, `${note}: ${name} ordered destinations`);
  }
  const footerLinks = elements(footer).filter(node => node.tag === 'a');
  assert.deepEqual(footerLinks.map(linkAddress), footerExpected, `${note}: footer ordered destinations`);
  if (!notesPresent) assert.ok(![...elements(header), ...footerLinks].some(node => node.tag === 'a' && node.attrs['data-i18n'] === 'site.nav.notes'), `${note}: no Notes link without published articles`);
  const label = literalFooterLabels[page];
  assert.ok(label, `${note}: literal footer label`);
  for (const [key, host] of [['check.self.h3', 'check.gamperklimmek.com'], ['check.site.h3', 'audit.gamperklimmek.com']]) {
    const link = one(footerLinks, node => node.attrs['data-i18n'] === key, `${note}: footer ${key}`);
    const url = new URL(link.attrs.href, origin);
    assert.equal(url.hostname, host, `${note}: footer ${key} host`);
    assert.equal(url.searchParams.get('utm_content'), `${label}-footer${lang === 'en' ? '' : `-${lang}`}`, `${note}: footer ${key} label`);
  }
}

function checkHeader(nodes, page, lang, note) {
  const header = one(nodes, n => cls(n,'site-header'), `${note}: header`), footer = one(nodes, n => cls(n,'site-footer'), `${note}: footer`);
  const bar = one(nodes, n => cls(n,'site-bar'), `${note}: phone bar`); assert.ok(Object.hasOwn(bar.attrs,'inert'), `${note}: bar starts inert`);
  checkSharedDestinations(header, footer, page, lang, note);
  for (const alternate of langs) {
    const links = elements(header).filter(n => n.tag === 'a' && n.attrs.hreflang === alternate); assert.equal(links.length,2,`${note}: ${alternate} alternates`);
    for (const link of links) { assert.equal(link.attrs.lang,alternate,`${note}: alternate lang`); assert.equal(link.attrs.href,route(page,alternate),`${note}: alternate URL`); assert.equal(text(link),alternate.toUpperCase(),`${note}: alternate label`); assert.equal(link.attrs['aria-current'],alternate === lang ? 'true' : undefined,`${note}: alternate current`); }
  }
}

function checkChecksFacts(nodes, lang, note) {
  const self = one(nodes, node => node.attrs.id === 'self-check', `${note}: self-check panel`);
  const audit = one(nodes, node => node.attrs.id === 'site-check', `${note}: website-check panel`);
  const facts = {
    en: ['Seven questions', 'About three minutes', 'First results in about a minute', 'private link to the full report by email'],
    de: ['Sieben Fragen', 'Etwa drei Minuten', 'Erste Ergebnisse nach etwa einer Minute', 'privaten Link zum vollständigen Bericht'],
    fr: ['Sept questions', 'Environ trois minutes', 'Premiers résultats en une minute environ', 'lien privé vers le rapport complet par e-mail']
  }[lang];
  const selfText = norm(text(self)), auditText = norm(text(audit));
  for (const value of facts.slice(0, 2)) assert.ok(selfText.includes(value), `${note}: self-check fact ${value}`);
  for (const value of facts.slice(2)) assert.ok(auditText.includes(value), `${note}: website-check fact ${value}`);
  assert.doesNotMatch(selfText, /(?:email|e-mail|courriel).{0,50}(?:report|bericht|rapport)|(?:report|bericht|rapport).{0,50}(?:email|e-mail|courriel)/i, `${note}: self-check promises no emailed report`);
}

const sentenceBlocks = new Set(['p', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'dd', 'dt', 'div', 'section', 'article', 'figcaption', 'button', 'summary', 'blockquote', 'td', 'th', 'legend', 'main', 'header', 'footer', 'nav', 'ul', 'ol', 'form', 'fieldset']);
// Every occurrence is reviewed text, not a guessed outcome.  Notes entries are
// allowed to go unused because an owner may unpublish an article.
const reviewedPromiseBlocks = {
  en: new Set([
    'The content of this website has been compiled with the utmost care and to the best of our knowledge. However, we cannot guarantee the accuracy, completeness, or timeliness of the content. As a service provider, we are responsible for our own content on these pages in accordance with Swiss law.',
    'We can’t guarantee a number of inquiries. We agree beforehand what we measure.',
    'We don’t guarantee traffic, leads or revenue. We stand behind everything we agree to deliver.',
    'We build your pages with a clear structure, search-friendly content and the technical basics in place, so search engines and AI tools can understand what you do and who you help. It’s a strong foundation, not a full search campaign, and we don’t guarantee rankings, AI recommendations or traffic.',
    'I’m not going to promise that fixing these things will automatically bring you more traffic, leads or sales. But a website that’s current, clear and easy to use is a much better thing to share than one that needs an apology attached.',
    'If you’re interested in a January project, ask about availability. We’ll confirm the timing and whether the offer is a good fit before making any promises.'
  ]),
  de: new Set([
    'Rechtsgrundlage & Übermittlung. Die Verarbeitung erfolgt auf Grundlage Ihrer Einwilligung (Art. 6 revDSG). Google LLC ist unter dem Swiss–US und EU–US Data Privacy Framework zertifiziert, was eine angemessene Garantie für die Übermittlung in die USA bietet. Mit Google besteht ein Auftragsverarbeitungsvertrag.',
    'Einige Auftragsverarbeiter haben ihren Sitz in den USA. Der Bundesrat entscheidet gemäss Anhang 1 der Datenschutzverordnung, welche Länder einen angemessenen Datenschutz gewährleisten. Wo kein Angemessenheitsbeschluss gilt, verwenden wir geeignete Garantien wie Standardvertragsklauseln. Unsere Buchungs-, CRM- und Newsletter-Plattform (GoHighLevel / LeadConnector, USA) stützt sich auf solche Garantien. Unsere Schriften werden selbst gehostet, sodass keine Schriftdaten unseren Server verlassen. Wir übermitteln nur, was für die Funktion des jeweiligen Dienstes notwendig ist.',
    'Eine bestimmte Zahl an Anfragen können wir nicht garantieren. Was wir messen, vereinbaren wir vorher.',
    'Wir garantieren keine Besucherzahlen, Anfragen oder Umsätze. Für die vereinbarten Leistungen stehen wir ein.',
    'Wir bauen Ihre Seiten mit klarer Struktur, suchmaschinenfreundlichen Inhalten und den technischen Grundlagen, damit Suchmaschinen und KI-Tools verstehen, was Sie tun und wem Sie helfen. Das ist eine solide Grundlage, keine umfassende Kampagne für Suchmaschinen, und wir garantieren weder Rankings noch KI-Empfehlungen noch Besucherzahlen.',
    'Ich verspreche Ihnen nicht, dass diese Korrekturen automatisch mehr Besuche, Anfragen oder Umsatz bringen. Aber eine Website, die aktuell, klar und leicht zu nutzen ist, teilt man viel lieber als eine, für die man sich vorher entschuldigen muss.',
    'Wenn Sie sich für ein Projekt im Januar interessieren, fragen Sie nach der Verfügbarkeit. Wir bestätigen den Zeitplan und ob das Angebot zu Ihnen passt, bevor wir etwas versprechen.'
  ]),
  fr: new Set([
    "Le contenu de ce site web a été élaboré avec le plus grand soin et au mieux de nos connaissances. Nous ne pouvons toutefois garantir l'exactitude, l'exhaustivité ou l'actualité du contenu. En tant que prestataire de services, nous sommes responsables de nos propres contenus sur ces pages conformément au droit suisse.",
    'Base légale & transferts. Le traitement repose sur votre consentement (art. 6 nLPD). Google LLC est certifié au titre des cadres Swiss–US et EU–US Data Privacy Framework, ce qui constitue une garantie adéquate pour le transfert vers les États-Unis. Un contrat de sous-traitance est en place avec Google.',
    'Certains sous-traitants sont basés aux États-Unis. Le Conseil fédéral détermine, conformément à l’annexe 1 de l’ordonnance sur la protection des données, quels pays assurent une protection adéquate. Lorsqu’aucune décision d’adéquation ne s’applique, nous utilisons des garanties appropriées, telles que les clauses contractuelles types. Notre plateforme de réservation, de CRM et de newsletter (GoHighLevel / LeadConnector, États-Unis) s’appuie sur ces garanties. Nos polices sont auto-hébergées, de sorte qu’aucune donnée de police ne quitte notre serveur. Nous ne transférons que ce qui est nécessaire au fonctionnement de chaque service.',
    'Nous ne pouvons pas garantir un nombre de demandes. Nous convenons au préalable de ce que nous mesurons.',
    'Nous ne garantissons ni trafic, ni demandes, ni chiffre d’affaires. Nous répondons de tout ce que nous nous engageons à livrer.',
    'Nous construisons vos pages avec une structure claire, des contenus adaptés aux moteurs de recherche et les bases techniques nécessaires, pour que ces moteurs et les outils d’IA comprennent ce que vous faites et pour qui. C’est une base solide, pas une campagne de référencement complète, et nous ne garantissons ni classement, ni recommandations par l’IA, ni trafic.'
  ])
};
const notePromiseBlocks = new Set([
  ...reviewedPromiseBlocks.en.values(), ...reviewedPromiseBlocks.de.values()
].filter(value => /(?:I’m not going|If you’re interested|Ich verspreche|Wenn Sie sich)/u.test(value)));
const usedReviewedPromiseBlocks = new Set();
const atWordStart = source => new RegExp(`(?<![\\p{L}\\p{N}])${source}`, 'iu');
const promiseWords = [atWordStart('guarant'), atWordStart('promis'), atWordStart('garant'), atWordStart('versprech'), atWordStart('versprich'), atWordStart('versproch'), atWordStart('zusicher'), atWordStart('zugesichert'), atWordStart('promet')];
function textBlocks(tree) {
  const found = [];
  const clean = value => value.replace(/\s+/g, ' ').trim();
  const buffer = record => { let value = ''; return { add: text => { value += text; }, flush: () => { const result = clean(value); value = ''; if (result && record) found.push(result); } }; };
  const walk = (node, current) => {
    if (node.type === 'text') { current.add(decode(node.value)); return; }
    if (node.type !== 'element' && node.type !== 'root') return;
    if (node.type === 'element' && ['script', 'style', 'noscript'].includes(node.tag)) return;
    if (node.type === 'element' && node.tag === 'br') { current.add(' '); return; }
    if (node.type === 'element' && sentenceBlocks.has(node.tag)) {
      current.flush(); const local = buffer(true); for (const child of node.children ?? []) walk(child, local); local.flush(); current.flush(); return;
    }
    for (const child of node.children ?? []) walk(child, current);
  };
  walk(tree, buffer(false));
  return found;
}
const sentencesOf = block => block.split(/(?<=[.!?])(?:\s+|$)/u).map(value => value.trim()).filter(Boolean);
function checkNoOutcomeGuarantees(tree, lang, note, usedPromiseBlocks = new Set()) {
  const blocks = textBlocks(tree), promised = blocks.filter(block => promiseWords.some(pattern => pattern.test(block)) || sentencesOf(block).some(sentence => /(?<![\p{L}\p{N}])sicher(?:n|e|t|te|ten)(?![\p{L}\p{N}]).*?(?<![\p{L}\p{N}])zu(?![\p{L}\p{N}])/iu.test(sentence)));
  const unreviewed = promised.filter(block => !reviewedPromiseBlocks[lang].has(block));
  assert.deepEqual(unreviewed, [], `${note}: every text with a promise word must be on the reviewed list; read it and add it only if it promises no customer outcome: ${unreviewed.join(' | ')}`);
  for (const block of promised) usedPromiseBlocks.add(block);
  const numericClaims = /(?:will|shall|you['’]ll|vous\s+(?:aurez|obtiendrez)|sie\s+(?:erhalten|bekommen)|wir\s+(?:bringen|liefern)).{0,55}\b\d+[\d ,.’']*\s*(?:inquir|lead|visitor|sales|revenue|anfrag|besucher|umsatz|demand|visiteur|vente|chiffre)/iu;
  const numericFindings = blocks.flatMap(sentencesOf).filter(sentence => numericClaims.test(sentence));
  assert.deepEqual(numericFindings, [], `${note}: no numbered customer outcome is announced: ${numericFindings.join(' | ')}`);
}
function checkActions(nodes, page, lang, note) {
  const links = nodes.filter(n => n.tag === 'a' && n.attrs.href);
  for (const [kind,host] of [['book','link.gamperklimmek.com'],['self','check.gamperklimmek.com'],['check','audit.gamperklimmek.com']]) {
    const actual = links.filter(n => new URL(n.attrs.href,origin).hostname === host).map(n => n.attrs.href);
    assert.deepEqual(actual,expected(kind,page,lang),`${note}: exact ${kind} actions`);
    for (const link of links.filter(n => new URL(n.attrs.href,origin).hostname === host)) { if (kind === 'book') assert.ok(cls(link,'site-button'),`${note}: booking presentation`); assert.ok(!link.attrs.target,`${note}: same tab action`); }
  }
}

// Notes are content inventory, not a frozen release inventory.  Retain the
// published address of the first article while it remains published.  Its
// draft addresses of 16 December 2026 redirect permanently (redirectPairs).
const historicalNoteAddresses = {
  'five-minute-check': { en: '/notes/five-minute-website-check', de: '/de/notes/5-minuten-website-check' }
};
const noteIndexPath = lang => lang === 'de' ? 'de/notes.html' : 'notes.html';
for (const article of notesIndex.articles ?? []) if (noteDate(article.date) && historicalNoteAddresses[article.id]) {
  assert.equal(noteRoute(article, 'en'), historicalNoteAddresses[article.id].en, `${article.id}: published English address stays stable`);
  assert.equal(noteRoute(article, 'de'), historicalNoteAddresses[article.id].de, `${article.id}: published German address stays stable`);
}
const makeInventory = () => [
  ...['index', 'websites', 'work', 'story', 'ai', 'operators', 'calculator', 'legal'].flatMap(page => langs.map(lang => ({ page, lang, path: file(page, lang) }))),
  ...['resources', '404'].map(page => ({ page, lang: 'en', path: `${page}.html` })),
  ...(notesPresent ? ['en', 'de'].flatMap(lang => [
    { page: 'notes', lang, path: noteIndexPath(lang) },
    ...publishedNotes.map(article => ({ page: 'notes-article', lang, article, path: `${noteRoute(article, lang).slice(1)}.html` }))
  ]) : [])
];
let inventory = makeInventory();
if (!notesPresent) for (const path of ['notes.html', 'de/notes.html']) assert.ok(!existsSync(new URL(path, root)), `no published Notes means no ${path}`);
function inventoryPosition(node, ancestors) {
  if (ancestors.some(parent => cls(parent, 'site-footer'))) return 'footer';
  if (ancestors.some(parent => cls(parent, 'site-bar'))) return 'bar';
  if (ancestors.some(parent => cls(parent, 'site-menu'))) return 'menu';
  if (ancestors.some(parent => cls(parent, 'site-header'))) return 'nav';
  if (node.attrs?.id === 'calcCtaBtn') return 'results';
  if (ancestors.some(parent => cls(parent, 'workflow-audit'))) return 'workflows';
  if (ancestors.some(parent => cls(parent, 'site-note-article'))) return 'notes-article';
  for (const parent of [...ancestors].reverse()) {
    if (parent.attrs?.id === 'hero' || cls(parent, 'site-hero')) return 'hero';
    if (parent.attrs?.id === 'self-check') return 'self-check';
    if (parent.attrs?.id === 'site-check') return 'check';
    if (parent.attrs?.id === 'campaign') return 'campaign';
    if (parent.attrs?.id === 'website-refresh') return 'offers-refresh';
    if (parent.attrs?.id === 'landing-page') return 'offers-landing';
    if (parent.attrs?.id === 'larger-site') return 'offers-larger';
    if (parent.attrs?.id === 'coaching') return 'coaching';
    if (parent.attrs?.id === 'integration') return 'implementation';
    if (parent.attrs?.id === 'results') return 'results';
    if (parent.attrs?.id === 'workflows') return 'workflows';
    if (parent.attrs?.id === 'success-box') return 'success';
    if (cls(parent, 'site-close')) return 'close';
  }
  return undefined;
}
function descendantsWithAncestors(node, ancestors = [], result = []) {
  if (node.type === 'element') result.push({ node, ancestors });
  for (const child of node.children ?? []) descendantsWithAncestors(child, node.type === 'element' ? [...ancestors, node] : ancestors, result);
  return result;
}
function actionsForInventoryEntry(entry) {
  const actions = actionOrder(entry.page, entry.lang) ?? [];
  return entry.page === 'notes-article'
    ? actions.filter(([, position]) => position !== 'notes-article') : actions;
}
const noteMonths = { en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'], de: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'] };
function noteVisibleDate(date, lang) { const [year, month, day] = date.split('-').map(Number); return lang === 'de' ? `${day}. ${noteMonths.de[month - 1]} ${year}` : `${day} ${noteMonths.en[month - 1]} ${year}`; }
assert.equal(noteVisibleDate('2026-12-17', 'en'), '17 December 2026', 'Notes date formatter English fixture');
assert.equal(noteVisibleDate('2026-12-17', 'de'), '17. Dezember 2026', 'Notes date formatter German fixture');
function noteMeta(nodes, predicate, note) { return one(nodes, node => node.tag === 'meta' && predicate(node), note).attrs.content; }
function noteJSONLD(nodes, note) { const script = one(nodes, node => node.tag === 'script' && node.attrs.type === 'application/ld+json', `${note}: JSON-LD`); return JSON.parse(script.children.map(node => node.value ?? serialize(node)).join('')); }
const ownHosts = new Set(['www.gamperklimmek.com', 'gamperklimmek.com']);
const jpegDimensions = buffer => {
  assert.ok(buffer?.length >= 4 && buffer[0] === 0xff && buffer[1] === 0xd8, 'share picture: JPEG');
  for (let offset = 2; offset + 8 < buffer.length;) {
    if (buffer[offset++] !== 0xff) continue;
    let marker = buffer[offset++]; while (marker === 0xff) marker = buffer[offset++];
    if (marker === 0xd8 || marker === 0xd9) continue;
    const length = buffer.readUInt16BE(offset); assert.ok(length >= 2 && offset + length <= buffer.length, 'share picture: JPEG segment');
    if ([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(marker)) return [buffer.readUInt16BE(offset + 5), buffer.readUInt16BE(offset + 3)];
    offset += length;
  }
  assert.fail('share picture: JPEG size frame');
};
function pageCandidates(pathname) {
  try { pathname = decodeURIComponent(pathname); } catch { return []; }
  if (pathname.includes('\\') || pathname.split('/').some(part => part === '..' || part === '.')) return [];
  if (pathname === '/') return ['index.html'];
  const clean = pathname.slice(1).replace(/\/+$/u, '');
  if (clean.endsWith('.html')) return [clean];
  return [`${clean}.html`, `${clean}/index.html`];
}
function makeSiteLookup(renderedPages = new Map(), renderedAssets = new Map()) {
  return ({ type, path }) => {
    if (type === 'page') {
      for (const candidate of pageCandidates(path)) {
        if (renderedPages.has(candidate)) return { content: renderedPages.get(candidate), path: candidate, rendered: true };
      }
      for (const candidate of pageCandidates(path)) {
        if (!allowed.some(entry => candidate === entry || candidate.startsWith(`${entry}/`))) continue;
        const file = new URL(candidate, root);
        if (existsSync(file) && statSync(file).isFile()) return { content: readFileSync(file, 'utf8'), path: candidate, rendered: false };
      }
      return null;
    }
    if (type === 'asset') {
      if (renderedAssets.has(path)) return { content: renderedAssets.get(path), path, rendered: true };
      const file = new URL(path, root);
      return existsSync(file) && statSync(file).isFile() ? { content: readFileSync(file), path, rendered: false } : null;
    }
    assert.fail(`site lookup: unknown ${type}`);
  };
}
const repositoryLookup = makeSiteLookup();
function articleGermanRoute(pathname) {
  const routePath = decodeURIComponent(pathname).replace(/\/index\.html$/u, '').replace(/\.html$/u, '').replace(/\/+$/u, '') || '/';
  for (const article of publishedNotes) if ([noteRoute(article, 'en'), noteRoute(article, 'de')].includes(routePath)) return noteRoute(article, 'de');
  const neutral = routePath.replace(/^\/(?:en|fr)(?=\/|$)/, '') || '/';
  return neutral === '/' ? '/de' : `/de${neutral}`;
}
function checkArticleInternalLinks(nodes, entry, note, lookup) {
  const prose = one(nodes, node => cls(node, 'site-prose'), `${note}: article body`);
  const bodyLinks = elements(prose).filter(node => node.tag === 'a' && Object.hasOwn(node.attrs, 'href'));
  for (const link of bodyLinks) {
    const href = link.attrs.href;
    const absolute = /^[a-z][a-z0-9+.-]*:/iu.test(href) || href.startsWith('//');
    const parsed = new URL(href, origin);
    if (absolute && !ownHosts.has(parsed.hostname)) continue;
    assert.ok(!href.split('#')[0].includes('\\') && /^(?:#[^\s#?]+|\/(?!\/)[^\s?#]*(?:#[^\s#?]+)?)$/u.test(href), `${note}: internal link must use #id, /path or /path#id: ${href}`);
    const targetPath = href.startsWith('#') ? noteRoute(entry.article, entry.lang) : parsed.pathname;
    assert.ok(targetPath.startsWith('/'), `${note}: internal link path: ${href}`);
    const target = lookup({ type: 'page', path: targetPath });
    assert.ok(target, `${note}: internal link is a served HTML page: ${href}`);
    if (entry.lang === 'de' && !href.startsWith('#') && !/^\/de(?:\/|$)/u.test(targetPath)) {
      const german = articleGermanRoute(targetPath);
      if (lookup({ type: 'page', path: german })) assert.equal(targetPath, german, `${note}: internal link uses the German page where it exists: ${href}`);
    }
    if (parsed.hash) {
      let fragment;
      try { fragment = decodeURIComponent(parsed.hash.slice(1)); }
      catch { assert.fail(`${note}: internal fragment decodes: ${href}`); }
      const destination = href.startsWith('#') || target.path === entry.path ? nodes : elements(parseHTML(target.content));
      assert.ok(destination.some(node => node.attrs.id === fragment), `${note}: internal fragment exists on target: ${href}`);
    }
  }
}
function checkArticleTools(nodes, entry, note) {
  const prose = one(nodes, node => cls(node, 'site-prose'), `${note}: article body`);
  const links = elements(prose).filter(node => node.tag === 'a' && node.attrs.href);
  if (entry.article.id === 'five-minute-check') {
    assert.deepEqual(links.map(link => [norm(text(link)), link.attrs.href]), firstArticleLinks[entry.lang], `${note}: first article literal links`);
  }
  const toolHosts = new Set(['link.gamperklimmek.com', 'check.gamperklimmek.com', 'audit.gamperklimmek.com']);
  for (const link of links) {
    const url = new URL(link.attrs.href, origin);
    const label = norm(text(link));
    if (/(?:self-check|selbstcheck)/iu.test(label)) assert.equal(link.attrs.href, articleToolAddresses[entry.lang][1], `${note}: Self-Check name leads to Self-Check`);
    if (/(?:ai check|ki-check)/iu.test(label)) assert.equal(link.attrs.href, articleToolAddresses[entry.lang][2], `${note}: Website and AI check name leads to Website and AI check`);
    if (toolHosts.has(url.hostname)) assert.ok(articleToolAddresses[entry.lang].includes(link.attrs.href), `${note}: article tool has one literal localized address`);
  }
}
function checkSharePictures(article, note, lookup) {
  for (const lang of ['en', 'de']) {
    const path = `assets/img/site/${article.image}-share-${lang}.jpg`, asset = lookup({ type: 'asset', path });
    assert.ok(asset, `${note}: ${lang} share picture exists`);
    assert.deepEqual(jpegDimensions(asset.content), [1200, 630], `${note}: ${lang} share picture is 1200 x 630`);
  }
}
function checkNotesContent(html, entry, lookup = repositoryLookup) {
  const note = `${entry.path}: Notes content`, nodes = elements(parseHTML(html)), lang = entry.lang, article = entry.article;
  const current = article ? noteRoute(article, lang) : (lang === 'de' ? '/de/notes' : '/notes');
  const alternates = article ? { en: noteRoute(article, 'en'), de: noteRoute(article, 'de') } : { en: '/notes', de: '/de/notes' };
  assert.equal(one(nodes, node => node.tag === 'html', `${note}: html`).attrs.lang, lang === 'de' ? 'de-CH' : lang, `${note}: language`);
  assert.equal(one(nodes, node => node.tag === 'link' && node.attrs.rel === 'canonical', `${note}: canonical`).attrs.href, `${origin}${current}`, `${note}: canonical address`);
  assert.deepEqual(nodes.filter(node => node.tag === 'link' && node.attrs.rel === 'alternate').map(node => [node.attrs.hreflang, node.attrs.href]), [['en', `${origin}${alternates.en}`], ['de', `${origin}${alternates.de}`], ['x-default', `${origin}${alternates.en}`]], `${note}: exact alternates`);
  const h1 = one(nodes, node => node.tag === 'h1', `${note}: h1`), imageArticle = article ?? publishedNotes[0], share = `${origin}/assets/img/site/${imageArticle.image}-share-${lang}.jpg`;
  assert.equal(noteMeta(nodes, node => node.attrs.property === 'og:image', `${note}: share picture`), share, `${note}: share picture`);
  if (article) {
    assert.equal(norm(text(h1)), article[lang].title, `${note}: title h1`);
    const time = one(nodes, node => node.tag === 'time', `${note}: date`); assert.equal(time.attrs.datetime, article.date, `${note}: datetime`); assert.equal(norm(text(time)), noteVisibleDate(article.date, lang), `${note}: visible date`);
    assert.ok(nodes.some(node => norm(text(node)) === article.author), `${note}: author`);
    const graph = (noteJSONLD(nodes, note)['@graph'] ?? []), post = one(graph, node => node['@type'] === 'BlogPosting', `${note}: BlogPosting`);
    assert.equal(post.headline, article[lang].title, `${note}: JSON-LD title`); assert.equal(post.datePublished, article.date, `${note}: JSON-LD date`); assert.equal(post.author?.name, article.author, `${note}: JSON-LD author`); assert.equal(post.image, share, `${note}: JSON-LD image`);
    checkArticleTools(nodes, entry, note); checkArticleInternalLinks(nodes, entry, note, lookup); checkSharePictures(article, note, lookup);
  } else {
    assert.equal(norm(text(h1)), notesIndex.ui[lang].h1, `${note}: index h1`);
    const articles = nodes.filter(node => node.tag === 'article');
    assert.equal(articles.length, publishedNotes.length, `${note}: every published article once`);
    assert.deepEqual(articles.map(node => one(elements(node), child => child.tag === 'a', `${note}: article link`).attrs.href), publishedNotes.map(value => noteRoute(value, lang)), `${note}: newest-first article routes`);
    assert.ok(cls(articles[0], 'site-note-first'), `${note}: newest opening`); assert.ok(articles.slice(1).every(node => cls(node, 'site-note-row')), `${note}: older article rows`);
    for (const [index, value] of publishedNotes.entries()) { const time = one(elements(articles[index]), node => node.tag === 'time', `${note}: ${value.id} date`); assert.equal(time.attrs.datetime, value.date, `${note}: ${value.id} datetime`); assert.equal(norm(text(time)), noteVisibleDate(value.date, lang), `${note}: ${value.id} visible date`); }
    const graph = noteJSONLD(nodes, note)['@graph'] ?? [], blog = one(graph, node => node['@type'] === 'Blog', `${note}: Blog JSON-LD`);
    assert.deepEqual(blog.blogPost.map(post => post.mainEntityOfPage['@id']), publishedNotes.map(value => `${origin}${noteRoute(value, lang)}`), `${note}: Blog JSON-LD order`);
  }
  const gates = nodes.filter(node => cls(node, 'gk-consent-gate'));
  if (!notesIndex.signup) { assert.equal(gates.length, 0, `${note}: no signup gate`); assert.ok(!html.includes(notesIndex.forms[lang]), `${note}: no signup address`); }
  else { assert.equal(gates.length, 1, `${note}: one signup gate`); const address = `https://link.gamperklimmek.com/widget/form/${notesIndex.forms[lang]}`; assert.equal(gates[0].attrs['data-consent-src'], address, `${note}: localized signup address behind gate`); assert.equal(nodes.filter(node => node.tag === 'iframe').length, 0, `${note}: no live signup iframe`); assert.equal((html.match(new RegExp(address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) ?? []).length, 1, `${note}: signup address only in consent gate`); }
}
function checkInventoryPage(html, entry, lookup = repositoryLookup) {
  const note = `${entry.path}: inventory`, tree = parseHTML(html), listed = descendantsWithAncestors(tree), nodes = listed.map(item => item.node);
  checkNoOutcomeGuarantees(tree, entry.lang, note, usedReviewedPromiseBlocks);
  assert.equal(nodes.filter(node => node.tag === 'h1').length, 1, `${note}: one h1`);
  const header = one(nodes, node => cls(node, 'site-header'), `${note}: header`), footer = one(nodes, node => cls(node, 'site-footer'), `${note}: footer`);
  checkSharedDestinations(header, footer, entry.page, entry.lang, note);
  const allActions = actionsForInventoryEntry(entry);
  assert.ok(allActions?.length, `${note}: literal action order`);
  const actionNodes = listed.filter(({ node }) => node.tag === 'a' && node.attrs.href && ['link.gamperklimmek.com', 'check.gamperklimmek.com', 'audit.gamperklimmek.com'].includes(new URL(node.attrs.href, origin).hostname));
  const bodyActions = entry.page === 'notes-article' ? actionNodes.filter(({ ancestors }) => ancestors.some(node => cls(node, 'site-prose'))) : [];
  const shellActions = actionNodes.filter(item => !bodyActions.includes(item));
  assert.deepEqual(shellActions.map(({ node }) => node.attrs.href), allActions.map(([, , href]) => href), `${note}: all action addresses in document order`);
  assert.deepEqual(shellActions.map(({ node, ancestors }) => inventoryPosition(node, ancestors)), allActions.map(([, position]) => position), `${note}: all action positions`);
  for (const [kind, host] of [['book', 'link.gamperklimmek.com'], ['self', 'check.gamperklimmek.com'], ['check', 'audit.gamperklimmek.com']]) {
    const found = shellActions.filter(({ node }) => new URL(node.attrs.href, origin).hostname === host), actions = allActions.filter(([type]) => type === kind);
    assert.deepEqual(found.map(({ node }) => node.attrs.href), actions.map(([, , href]) => href), `${note}: ${kind} addresses in document order`);
    assert.deepEqual(found.map(({ node, ancestors }) => inventoryPosition(node, ancestors)), actions.map(([, position]) => position), `${note}: ${kind} positions`);
  }
  if (entry.page === 'notes' || entry.page === 'notes-article') checkNotesContent(html, entry, lookup);
}
function checkRevFour(html,nodes,sections,page,lang,note,expectedCopy) {
  const toggle=one(nodes,n=>cls(n,'site-menu-toggle'),`${note}: menu toggle`); for(const key of ['site.nav.menu','site.nav.close'])one((toggle.children??[]).filter(n=>n.type==='element'),n=>n.tag==='span'&&n.attrs['data-i18n']===key,`${note}: ${key} label`);
  const hero = one(sections, n => n.attrs.id === 'hero', `${note}: hero`), h1 = one(elements(hero), n => n.tag === 'h1', `${note}: hero h1`);
  const struck = elements(hero).filter(n => cls(n,'site-struck'));
  assert.equal(struck.length,1,`${note}: one struck hero sentence`);
  assert.ok(elements(hero).indexOf(struck[0]) < elements(hero).indexOf(h1),`${note}: struck sentence before h1`);
  one(elements(struck[0]), n => cls(n,'site-vh'), `${note}: struck introduction`);
  const del = one(elements(struck[0]), n => n.tag === 'del', `${note}: struck deletion`);
  const key = {index:'home.struck',websites:'web.struck',work:'work.struck',story:'story.struck',ai:'ai.struck'}[page];
  assert.equal(del.attrs['data-i18n'],key,`${note}: localized struck key`); assert.equal(norm(text(del)),norm(expectedCopy[key][lang]),`${note}: localized struck text`);
  const free = one(elements(hero),n => n.attrs['data-i18n'] === 'site.cta.free',`${note}: hero free call`); assert.equal(free.tag,'p',`${note}: free call paragraph`); assert.ok(cls(free,'site-cta-note'),`${note}: free call class`); const bookingParent=one(elements(hero),n => (n.children??[]).includes(free),`${note}: free call wrapper`), previous=(bookingParent.children??[]).filter(n=>n.type==='element').at(-2); assert.ok(previous?.tag==='a'&&cls(previous,'site-button'),`${note}: free call after booking`);
  if (['index','websites'].includes(page)) { const actions=one(elements(hero),n=>cls(n,'site-actions'),`${note}: hero actions`);assert.ok(bookingParent!==actions&&elements(actions).includes(bookingParent),`${note}: hero note wrapper`); }
  if (page === 'index') { const lead = one(elements(hero),n => n.attrs['data-i18n'] === 'home.lead',`${note}: first-screen lead`); assert.match(`${text(h1)} ${text(lead)}`,lang === 'fr' ? /refonte/i : /redesign/i,`${note}: first screen names redesign`); }
  for (const image of nodes.filter(n => n.tag === 'img')) for (const attr of ['width','height','alt']) assert.ok(Object.hasOwn(image.attrs,attr),`${note}: image ${attr}`);
  assert.ok(!nodes.some(n => n.tag === 'img' && /^https?:/i.test(n.attrs.src ?? '')),`${note}: no outside image`);
  if (page === 'index') {
    const build = one(sections,n => n.attrs.id === 'build',`${note}: build`), stack = one(elements(build),n => cls(n,'site-stack'),`${note}: build stack`);
    assert.equal(build.attrs['data-scene'],'pin',`${note}: build pin`); assert.equal(stack.attrs['aria-hidden'],'true',`${note}: build stack aria hidden`);
    for (const image of elements(stack).filter(n => n.tag === 'img')) { assert.equal(image.attrs.loading,'lazy',`${note}: build image lazy`); assert.equal(image.attrs.alt,'',`${note}: build image alt`); }
    const outside = elements(build).filter(n => !elements(stack).includes(n)); assert.ok(outside.some(n => n.tag === 'h2') && outside.filter(n => n.tag === 'li').length === 4 && outside.some(n => n.tag === 'a'),`${note}: build copy outside picture stack`);
    const source = serialize(build), good = lang === 'de' ? '-de-' : '-en-', bad = lang === 'de' ? '-en-' : '-de-'; assert.ok(source.includes(good) && !source.includes(bad),`${note}: localized build layers`);
  }
  if (page === 'work') {
    const urls = {jahresanzeigen:'https://jahresanzeigen.de',xolo:'https://www.energybyxolo.com/en','planet-scuba-mexico':'https://www.planetscubamexico.com','planet-scuba-travel':'https://www.planet-scuba-travel.com','200bar':'https://www.200bar.ai'};
    for (const [id,href] of Object.entries(urls)) { const section = one(sections,n => n.attrs.id === id,`${note}: ${id}`), links = elements(section).filter(n => n.tag === 'a' && n.attrs.href === href); const picture = one(links,n => n.attrs['aria-hidden'] === 'true',`${note}: ${id} linked picture`); assert.equal(picture.attrs.tabindex,'-1',`${note}: ${id} picture tabindex`); assert.ok(elements(section).some(n => n.tag === 'h2' && elements(n).some(x => x.tag === 'a' && x.attrs.href === href && !Object.hasOwn(x.attrs,'aria-hidden'))),`${note}: ${id} project-name link`); }
    assert.ok(!html.includes('planetscubatravel.com'),`${note}: no wrong Planet Scuba domain`);
    const first = one(elements(one(sections,n => n.attrs.id === 'jahresanzeigen',`${note}: first case`)),n => n.tag === 'img' && n.attrs.fetchpriority === 'high',`${note}: eager first work image`); assert.equal(first.attrs.loading,undefined,`${note}: first work image eager`);
  }
}
function checkScenes(html, css, note) {
  const names = new Set(), used = new Set([...css.matchAll(/(?:--m\s*:\s*|animation\s*:\s*)(sc-[\w-]+)/g)].map(m => m[1]));
  for (const match of css.matchAll(/@keyframes\s+(sc-[\w-]+)\s*\{/g)) {
    names.add(match[1]); let level=1, at=match.index + match[0].length;
    for (; at < css.length && level; at++) { if (css[at] === '{') level++; else if (css[at] === '}') level--; }
    const body=css.slice(match.index + match[0].length,at-1);
    for (const declaration of body.matchAll(/(?:^|[;{])\s*([\w-]+)\s*:/gm)) assert.ok(scrollKeyframeProperties.includes(declaration[1]),`${note}: ${match[1]} only changes approved properties`);
  }
  for (const name of used) assert.ok(names.has(name),`${note}: ${name} keyframes exist`); for (const name of names) assert.ok(used.has(name),`${note}: ${name} is used`);
  function walk(node,inScene=false) { const scene=inScene || (node.type === 'element' && Object.hasOwn(node.attrs,'data-scene')); if (node.type === 'element' && (Object.hasOwn(node.attrs,'data-move') || Object.hasOwn(node.attrs,'data-moves'))) assert.ok(scene,`${note}: moving part inside scene`); for (const child of node.children ?? []) walk(child,scene); }
  walk(parseHTML(html));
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
function checkRevTwoPageText(nodes, sections, page, lang, note) {
  const title = one(nodes, node => node.tag === 'title', `${note}: title`);
  if (page === 'index' || page === 'websites') assert.match(text(title), redesignWord[lang], `${note}: title names redesign`);
  if (page === 'index') {
    const hero = sections.find(section => section.attrs.id === 'hero');
    const lead = one(elements(hero), node => node.attrs['data-i18n'] === 'home.lead', `${note}: home lead`);
    assert.match(text(lead), redesignWord[lang], `${note}: first screen lead names redesign`);
  }
  if (page === 'websites') {
    const questions = sections.find(section => section.attrs.id === 'questions');
    const first = one(elements(questions), node => node.tag === 'summary' && node.attrs['data-i18n'] === 'faq.move.q', `${note}: move question`);
    assert.equal(elements(questions).filter(node => node.tag === 'summary')[0], first, `${note}: move question first`);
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
  }
}
const priceTable = values => ['chf', 'eur', 'usd'].map(currency => values[currency]);
function checkOfferPrice(owner, name, values, note, priceMatches = node => Object.hasOwn(node.attrs, 'data-price-chf')) {
  const price = one(elements(owner), priceMatches, `${note}: ${name} price`);
  assert.deepEqual(['chf', 'eur', 'usd'].map(currency => price.attrs[`data-price-${currency}`]), priceTable(values), `${note}: ${name} price table`);
  return price;
}
function checkNamedOfferPrices(nodes, page, note) {
  if (page === 'index') {
    const hero = one(nodes, node => node.attrs.id === 'hero', `${note}: opening`);
    const openingRefresh = one(elements(hero), node => node.tag === 'strong' && elements(node).some(child => child.attrs['data-i18n'] === 'site.offer.wr.name'), `${note}: opening Website Refresh`);
    checkOfferPrice(openingRefresh, 'opening Website Refresh', {chf:'4900', eur:'4900', usd:'5700'}, note);
    const openingLanding = one(elements(hero), node => cls(node, 'price-item') && elements(node).some(child => child.attrs['data-i18n'] === 'site.offer.lp.name'), `${note}: opening Landing page`);
    checkOfferPrice(openingLanding, 'opening Landing page', {chf:'2900', eur:'2900', usd:'3400'}, note);

    const offers = one(nodes, node => node.attrs.id === 'offers', `${note}: offers`);
    const offerParts = children(one(children(offers), node => cls(node, 'site-wrap'), `${note}: offers named wrapper`));
    const refreshName = one(offerParts, node => node.tag === 'h2' && node.attrs['data-i18n'] === 'site.offer.wr.name', `${note}: offers Website Refresh name`);
    const refreshPrice = one(offerParts, node => cls(node, 'site-price-huge'), `${note}: offers Website Refresh price wrapper`);
    assert.equal(offerParts[offerParts.indexOf(refreshName) + 1], refreshPrice, `${note}: offers Website Refresh price follows its name`);
    checkOfferPrice(refreshPrice, 'offers Website Refresh', {chf:'4900', eur:'4900', usd:'5700'}, note);
    const offersLanding = one(elements(offers), node => cls(node, 'site-offer-row') && elements(node).some(child => child.attrs['data-i18n'] === 'site.offer.lp.name'), `${note}: offers Landing page`);
    checkOfferPrice(offersLanding, 'offers Landing page', {chf:'2900', eur:'2900', usd:'3400'}, note);

    const ai = one(nodes, node => node.attrs.id === 'beyond', `${note}: Home AI`);
    const aiCoaching = one(elements(ai), node => node.tag === 'strong' && elements(node).some(child => child.attrs['data-i18n'] === 'ai.coach.h2'), `${note}: Home AI coaching`);
    checkOfferPrice(aiCoaching, 'Home AI coaching', {chf:'900', eur:'900', usd:'940'}, note);
  }
  if (page === 'websites') {
    const packages = nodes.filter(node => cls(node, 'site-package'));
    const refresh = one(packages, node => node.attrs.id === 'website-refresh', `${note}: Website Refresh package`);
    one(elements(refresh), node => node.attrs['data-i18n'] === 'site.offer.wr.name', `${note}: Website Refresh name`);
    checkOfferPrice(refresh, 'Website Refresh', {chf:'4900', eur:'4900', usd:'5700'}, note);
    const landing = one(packages, node => node.attrs.id === 'landing-page', `${note}: Landing page package`);
    one(elements(landing), node => node.attrs['data-i18n'] === 'site.offer.lp.name', `${note}: Landing page name`);
    checkOfferPrice(landing, 'Landing page', {chf:'2900', eur:'2900', usd:'3400'}, note);
    const larger = one(packages, node => node.attrs.id === 'larger-site', `${note}: larger-site package`);
    one(elements(larger), node => node.attrs['data-i18n'] === 'site.offer.xl.name', `${note}: larger-site name`);
    assert.equal(elements(larger).filter(node => Object.hasOwn(node.attrs, 'data-price-chf')).length, 0, `${note}: larger-site quoted after call`);
    const care = one(nodes, node => cls(node, 'site-care-price'), `${note}: Website Care`);
    assert.match(text(care), /Website Care/, `${note}: Website Care name`);
    checkOfferPrice(care, 'Website Care', {chf:'195', eur:'195', usd:'230'}, note);
  }
  if (page === 'ai') {
    const coaching = one(nodes, node => node.attrs.id === 'coaching', `${note}: AI coaching`);
    one(elements(coaching), node => node.attrs['data-i18n'] === 'ai.coach.h2', `${note}: AI coaching name`);
    checkOfferPrice(coaching, 'AI coaching', {chf:'900', eur:'900', usd:'940'}, note);
    const integration = one(nodes, node => node.attrs.id === 'integration', `${note}: AI implementation`);
    const expected = [
      ['Business Systems Review', {chf:'950', eur:'950', usd:'990'}],
      ['Implementation Sprint', {chf:'2900', eur:'2900', usd:'3000'}],
      ['Care Plan', {chf:'390', eur:'390', usd:'390'}]
    ];
    const offers = elements(integration).filter(node => cls(node, 'site-ai-offer'));
    assert.equal(offers.length, expected.length, `${note}: AI named steps`);
    for (const [offer, [name, values]] of offers.map((offer, index) => [offer, expected[index]])) {
      assert.equal(text(one(children(offer), node => node.tag === 'h3', `${note}: ${name} name`)), name, `${note}: ${name} name`);
      checkOfferPrice(offer, name, values, note);
    }
  }
}
const descriptionOffers = {
  websites: [
    { price: '2900', names: { en: 'Landing page', de: 'Landingpage', fr: 'Landing page' }, shown(nodes, note) { return one(elements(one(nodes, node => node.attrs.id === 'landing-page', `${note}: description Landing page package`)), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${note}: description Landing page price`).attrs['data-price-chf']; } },
    { price: '4900', names: { en: 'Website Refresh', de: 'Website Refresh', fr: 'Website Refresh' }, shown(nodes, note) { return one(elements(one(nodes, node => node.attrs.id === 'website-refresh', `${note}: description Website Refresh package`)), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${note}: description Website Refresh price`).attrs['data-price-chf']; } }
  ],
  ai: [
    { price: '900', names: { en: 'Coaching', de: 'Coaching', fr: 'Coaching' }, shown(nodes, note) { return one(elements(one(nodes, node => node.attrs.id === 'coaching', `${note}: description coaching section`)), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${note}: description coaching price`).attrs['data-price-chf']; } },
    { price: '950', names: { en: 'systems review', de: 'Review', fr: 'Review' }, shown(nodes, note) { const integration = one(nodes, node => node.attrs.id === 'integration', `${note}: description integration section`); return one(elements(one(elements(integration).filter(node => cls(node, 'site-ai-offer')), node => text(one(children(node), child => child.tag === 'h3', `${note}: description systems-review name`)) === 'Business Systems Review', `${note}: description systems-review offer`)), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${note}: description systems-review price`).attrs['data-price-chf']; } }
  ]
};
function descriptionSources(nodes, note) {
  const sources = [
    ['description', one(nodes, node => node.tag === 'meta' && node.attrs.name === 'description', `${note}: description`).attrs.content],
    ['og description', one(nodes, node => node.tag === 'meta' && node.attrs.property === 'og:description', `${note}: og description`).attrs.content],
    ['twitter description', one(nodes, node => node.tag === 'meta' && node.attrs.name === 'twitter:description', `${note}: twitter description`).attrs.content]
  ];
  const webPage = one(jsonLdObjects(nodes, note), item => (Array.isArray(item['@type']) ? item['@type'] : [item['@type']]).includes('WebPage'), `${note}: WebPage JSON-LD`);
  if (webPage.description !== undefined) sources.push(['JSON-LD description', webPage.description]);
  return sources;
}
function chfAmounts(source) {
  const amounts = [];
  const expression = /\bCHF(?:\s|\u00a0)+([\d’',.]+)/gu;
  for (const match of source.matchAll(expression)) {
    const raw = match[1];
    // A full stop or comma may finish the surrounding clause; separators within
    // a number remain part of the amount and are consequently rejected below.
    const value = raw.replace(/[,.]+$/u, '');
    amounts.push({ value, start: match.index, end: match.index + match[0].length });
  }
  return amounts;
}
const literal = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function checkDescriptionPrices(nodes, page, lang, note) {
  const offers = descriptionOffers[page] ?? [];
  const sources = descriptionSources(nodes, note);
  const description = sources[0][1];
  assert.equal(sources[1][1], description, `${note}: og description agrees`);
  assert.equal(sources[2][1], description, `${note}: twitter description agrees`);
  if (sources[3]) assert.equal(sources[3][1], description, `${note}: JSON-LD description agrees`);
  for (const [sourceName, source] of sources) {
    const amounts = chfAmounts(source);
    assert.equal((source.match(/\bCHF\b/gu) ?? []).length, amounts.length, `${note}: ${sourceName} reads every CHF amount`);
    for (const amount of amounts) assert.match(amount.value, /^\d{1,3}(?:’\d{3})*$/u, `${note}: ${sourceName} CHF grouping`);
    assert.deepEqual(amounts.map(amount => amount.value.replaceAll('’', '')), offers.map(offer => offer.price), `${note}: ${sourceName} CHF amounts and order`);
    for (const [index, offer] of offers.entries()) {
      const binding = source.slice(index ? amounts[index - 1].end : 0, amounts[index].start);
      assert.match(binding, new RegExp(literal(offer.names[lang]), 'iu'), `${note}: ${sourceName} ${offer.names[lang]} precedes CHF ${offer.price}`);
      for (const other of offers.filter((_, otherIndex) => otherIndex !== index)) assert.doesNotMatch(binding, new RegExp(literal(other.names[lang]), 'iu'), `${note}: ${sourceName} CHF ${offer.price} excludes ${other.names[lang]}`);
      assert.equal(offer.shown(nodes, note), offer.price, `${note}: shown ${offer.names[lang]} price agrees with ${sourceName}`);
    }
  }
}
function checkEditorialCopy(source, note = 'copy') {
  const keys = Object.keys(source).filter(key => key.endsWith('.struck') || /^(?:faq\..+|ai\.faq.+)\.q$/.test(key));
  assert.ok(keys.length > 0, `${note}: editorial copy keys`);
  for (const key of keys) {
    const value = source[key];
    for (const lang of langs) assert.ok(value?.[lang]?.trim(), `${note}: ${key} ${lang} is not empty`);
    assert.notEqual(value.en, value.de, `${note}: ${key} German differs from English`);
    assert.notEqual(value.en, value.fr, `${note}: ${key} French differs from English`);
    assert.notEqual(value.de, value.fr, `${note}: ${key} French differs from German`);
  }
}
export function checkPage(html, lang, page, expectedCopy = copy) {
  const nodes = elements(parseHTML(html)), note = `${lang}/${page}`;
  const main = one(nodes,n => n.tag === 'main' && n.attrs.id === 'main',`${note}: main`); one(nodes,n => n.tag === 'h1',`${note}: h1`);
  assert.ok(!new RegExp(privateName, 'i').test(html),`${note}: no private name`); if (lang === 'de') assert.ok(!html.includes('ß'),`${note}: Swiss German`);
  assert.ok(!nodes.some(n => n.tag === 'script' && /(?:^|\/)i18n\.js(?:\?|$)/.test(n.attrs.src ?? '')),`${note}: no i18n`);
  for (const name of ['site.js','currency.js','cookie-consent.js']) { const script = one(nodes,n => n.tag === 'script' && (n.attrs.src ?? '').startsWith(`/${name}?v=`),`${note}: ${name}`); assert.ok(Object.hasOwn(script.attrs,'defer'),`${note}: deferred ${name}`); assert.equal(script.attrs.src,`/${name}?v=${hashes[name]}`,`${note}: current ${name}`); }
  one(nodes,n => n.tag === 'link' && n.attrs.rel === 'stylesheet' && n.attrs.href === `/site.css?v=${hashes['site.css']}`,`${note}: stylesheet`);
  one(nodes,n => n.tag === 'link' && n.attrs.rel === 'stylesheet' && n.attrs.href === `/fonts.css?v=${hashes['fonts.css']}`,`${note}: fonts stylesheet`);
  assert.ok(!nodes.some(n => Object.hasOwn(n.attrs,'onclick')),`${note}: no inline handlers`); checkHeader(nodes,page,lang,note); checkStructuredData(nodes,page,note);
  const sections = elements(main).filter(n => n.tag === 'section' || (page === 'websites' && n.attrs.id === 'campaign')); assert.deepEqual(sections.map(n => n.attrs.id),contracts[page].sections.map(([id]) => id),`${note}: section order`);
  checkActions(nodes,page,lang,note);
  checkRevFour(html,nodes,sections,page,lang,note,expectedCopy);
  checkRoundTwo(nodes,page,lang,note);
  checkNamedOfferPrices(nodes,page,note);
  checkDescriptionPrices(nodes,page,lang,note);
  if (page === 'ai') { checkCaseformFallbackCopy(expectedCopy, note); checkFormRevFour(html, lang, expectedCopy); }
  for (const [id,key] of contracts[page].sections) assert.ok(elements(sections.find(n => n.attrs.id === id)).some(n => n.attrs['data-i18n'] === key),`${note}: ${id} key`);
  checkRevTwoPageText(nodes,sections,page,lang,note);
  if (page === 'index') checkChecksFacts(nodes,lang,note);
  checkNoOutcomeGuarantees(parseHTML(html),lang,note,usedReviewedPromiseBlocks);
  for (const node of nodes.filter(n => Object.hasOwn(expectedCopy,n.attrs['data-i18n']))) { const key = node.attrs['data-i18n'], actual = node.attrs['data-i18n-attr'] ? node.attrs[node.attrs['data-i18n-attr']] : node.children.map(serialize).join(''); assert.equal(norm(actual),norm(expectedCopy[key][lang]),`${note}: exact ${key}`); }
  if (lang === 'en') assertEnglishCopyDrift(html,page,expectedCopy);
  const prices = nodes.filter(n => Object.hasOwn(n.attrs,'data-price-chf')); assert.deepEqual(prices.map(n => ['chf','eur','usd'].map(c => n.attrs[`data-price-${c}`])).sort(),contracts[page].prices.slice().sort(),`${note}: prices`);
  for (const price of prices) { assert.ok(!nodes.some(n => n.attrs['data-i18n'] && n !== price && elements(n).includes(price)),`${note}: price outside translation`); assert.equal(text(price),`CHF\u00a0${Number(price.attrs['data-price-chf']).toLocaleString('en-US').replaceAll(',','’')}`,`${note}: static price`); }
  for (const link of nodes.filter(n => n.tag === 'a' && n.attrs.href?.includes('#'))) { const url = new URL(link.attrs.href,origin + route(page,lang)); if (url.origin !== origin || !url.hash) continue; const target = url.pathname.replace(/\.html$/,'').replace(/\/index$/,'').replace(/\/$/,'') || '/'; if (!docs.has(target)) continue; assert.ok(elements(parseHTML(target === route(page,lang) ? html : docs.get(target))).some(n => n.attrs.id === decodeURIComponent(url.hash.slice(1))),`${note}: fragment ${link.attrs.href}`); }
}
function checkRoundTwo(nodes, page, lang, note) {
  if (page === 'websites') {
    const packages = nodes.filter(node => cls(node, 'site-package'));
    assert.deepEqual(packages.map(node => node.attrs.id), ['website-refresh', 'landing-page', 'larger-site'], `${note}: package IDs and order`);
    assert.deepEqual(packages.filter(node => cls(node, 'site-package-featured')).map(node => node.attrs.id), ['website-refresh'], `${note}: featured refresh`);
    for (const packageNode of packages) {
      one(elements(packageNode), node => node.tag === 'h2', `${note}: package heading`);
      one(elements(packageNode), node => node.tag === 'a' && cls(node, 'site-button'), `${note}: package booking`);
      one(elements(packageNode), node => node.tag === 'ul', `${note}: package list`);
      one(elements(packageNode), node => node.tag === 'dl', `${note}: package metadata`);
    }
    const refresh = one(packages, node => node.attrs.id === 'website-refresh', `${note}: refresh package`);
    assert.ok(cls(one(elements(refresh), node => node.attrs['data-i18n'] === 'home.offers.wr', `${note}: refresh lead`), 'site-lead'), `${note}: refresh ownership lead`);
    const offers = one(nodes, node => node.attrs.id === 'offers', `${note}: offers`);
    assert.equal(elements(offers).filter(node => node.attrs['data-i18n'] === 'web.own').length, 2, `${note}: ownership statements`);
    const payment = one(elements(offers), node => node.tag === 'a' && node.attrs['data-i18n'] === 'faq.pay.q', `${note}: payment link`);
    assert.equal(payment.attrs.href, '#payment', `${note}: payment link target`);
    const detail = one(nodes, node => node.tag === 'details' && node.attrs.id === 'payment', `${note}: payment details`);
    one(children(detail), node => node.tag === 'summary' && node.attrs['data-i18n'] === 'faq.pay.q', `${note}: payment summary`);
    for (const key of ['web.care.h2', 'web.extra.h3']) assert.equal(one(nodes, node => node.attrs['data-i18n'] === key, `${note}: care heading`).tag, 'h2', `${note}: care heading level`);
    const care = one(nodes, node => cls(node, 'site-care-price'), `${note}: care price`);
    assert.ok(elements(care).some(node => node.attrs['data-price-chf'] === '195'), `${note}: care price amount`);
    const proof = one(nodes, node => node.attrs.id === 'proof', `${note}: proof`);
    const home = elements(parseHTML(docs.get(route('index', lang))));
    const proofProject = one(elements(proof), node => cls(node, 'site-project'), `${note}: proof project`);
    const homeProject = home.find(node => cls(node, 'site-project') && elements(node).some(link => link.tag === 'a' && link.attrs.href === `${route('work',lang)}#jahresanzeigen`));
    assert.ok(homeProject, `${note}: home project`);
    for (const key of ['project.ja.short']) assert.equal(norm(text(one(elements(proofProject), node => node.attrs['data-i18n'] === key, `${note}: proof ${key}`))), norm(text(one(elements(homeProject), node => node.attrs['data-i18n'] === key, `${note}: home ${key}`))), `${note}: proof ${key} matches Home`);
    const proofQuote = one(elements(proof), node => cls(node, 'site-quote'), `${note}: proof quote`);
    const homeQuote = elements(homeProject).find(node => cls(node, 'site-quote'));
    assert.ok(homeQuote, `${note}: home quote`);
    assert.equal(norm(text(proofQuote)), norm(text(homeQuote)), `${note}: proof quote matches Home`);
    assert.equal(one(elements(proof), node => node.tag === 'a' && node.attrs['data-i18n'] === 'home.work.link', `${note}: proof work link`).attrs.href, route('work', lang), `${note}: proof work URL`);
    const careSection = one(nodes, node => node.attrs.id === 'care', `${note}: care section`);
    const pageOfferPrices = new Map([
      ['Website Refresh', one(elements(refresh), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${note}: refresh page price`).attrs['data-price-chf']],
      ['Website Care', one(elements(careSection), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${note}: care page price`).attrs['data-price-chf']]
    ]);
    const services = jsonLdObjects(nodes, note).filter(object => (Array.isArray(object['@type']) ? object['@type'].includes('Service') : object['@type'] === 'Service'));
    for (const [name, price] of pageOfferPrices) {
      const service = one(services, item => item.name === name, `${note}: ${name} service`);
      const offer = one(Array.isArray(service.offers) ? service.offers : [service.offers], item => item?.['@type'] === 'Offer', `${note}: ${name} offer`);
      assert.equal(offer.price, price, `${note}: ${name} page and JSON-LD CHF agree`);
    }
  }
  if (page === 'ai') {
    const coaching = one(nodes, node => node.attrs.id === 'coaching', `${note}: coaching section`);
    const coachingPrice = one(elements(coaching), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${note}: coaching price`);
    assert.deepEqual(['chf', 'eur', 'usd'].map(currency => coachingPrice.attrs[`data-price-${currency}`]), contracts.ai.prices[0], `${note}: coaching price table`);
    const integration = one(nodes, node => node.attrs.id === 'integration', `${note}: integration section`);
    const offers = elements(integration).filter(node => cls(node, 'site-ai-offer'));
    assert.equal(offers.length, 3, `${note}: AI steps`);
    assert.deepEqual(nodes.filter(node => cls(node, 'site-ai-offer')), offers, `${note}: AI steps stay in integration`);
    for (const [offer, expectedPrice] of offers.map((offer, index) => [offer, contracts.ai.prices[index + 1]])) {
      const parts = children(offer);
      assert.deepEqual(parts.map(part => part.tag), ['h3', 'p', 'p'], `${note}: AI step order`);
      const price = one(elements(offer), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${note}: AI step price`);
      assert.deepEqual(['chf', 'eur', 'usd'].map(currency => price.attrs[`data-price-${currency}`]), expectedPrice, `${note}: AI step price table`);
    }
    one(elements(children(offers[0])[2]), node => node.tag === 'small' && node.attrs['data-i18n'] === 'ai.bsr.note', `${note}: credit note in price`);
    const services = jsonLdObjects(nodes, note).filter(object => (Array.isArray(object['@type']) ? object['@type'].includes('Service') : object['@type'] === 'Service'));
    const service = one(services, item => item.name === 'AI coaching', `${note}: AI coaching service`);
    const offer = one(Array.isArray(service.offers) ? service.offers : [service.offers], item => item?.['@type'] === 'Offer', `${note}: AI coaching offer`);
    assert.equal(offer.price, coachingPrice.attrs['data-price-chf'], `${note}: coaching page and JSON-LD CHF agree`);
    const review = one(services, item => item.name === 'Business Systems Review', `${note}: systems-review service`);
    const reviewOffer = one(Array.isArray(review.offers) ? review.offers : [review.offers], item => item?.['@type'] === 'Offer', `${note}: systems-review offer`);
    const reviewPrice = one(elements(offers[0]), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${note}: systems-review page price`);
    assert.equal(reviewOffer.price, reviewPrice.attrs['data-price-chf'], `${note}: systems-review page and JSON-LD CHF agree`);
    for (const [section, position] of [[coaching, 'coaching'], [integration, 'implementation']]) {
      const booking = one(elements(section), node => node.tag === 'a' && node.attrs.href === expectedAt('book', 'ai', lang, position), `${note}: ${position} booking`);
      one(elements(booking), node => node.attrs['data-i18n'] === 'site.cta.book', `${note}: ${position} booking label`);
    }
  }
}

function checkCaseformFallbackCopy(expectedCopy, note = 'copy') {
  const fallback = expectedCopy['caseform.fallback'];
  assert.ok(fallback, `${note}: caseform fallback key`);
  for (const lang of langs) assert.ok(fallback[lang]?.trim(), `${note}: caseform fallback ${lang}`);
  assert.notEqual(fallback.en, fallback.de, `${note}: caseform fallback German differs from English`);
  assert.notEqual(fallback.en, fallback.fr, `${note}: caseform fallback French differs from English`);
  assert.notEqual(fallback.de, fallback.fr, `${note}: caseform fallback French differs from German`);
}
function checkFormRevFour(html, lang, expectedCopy = copy) {
  const nodes = elements(parseHTML(html)), note = `${lang}/ai`, form = one(nodes,n => n.tag === 'form' && n.attrs.id === 'case-study-form',`${note}: form`), fields = elements(form);
  assert.equal(form.attrs.method,'post',`${note}: form POST`); assert.equal(form.attrs.action,undefined,`${note}: no native action`);
  const fieldset = one(fields,n => n.tag === 'fieldset',`${note}: case list`), contact = one(fields,n => n.attrs.id === 'caseform-contact',`${note}: contact`), fallback = one(fields,n => n.attrs.id === 'caseform-fallback',`${note}: fallback`);
  assert.ok(Object.hasOwn(contact.attrs,'hidden'),`${note}: contact hidden`); assert.ok(!Object.hasOwn(fallback.attrs,'hidden'),`${note}: fallback visible`);
  const fallbackSpan=one(children(fallback),n=>n.tag==='span'&&n.attrs['data-i18n']==='caseform.fallback',`${note}: fallback span`), fallbackMail=one(children(fallback),n => n.tag === 'a',`${note}: fallback mail`);
  assert.equal(text(fallbackSpan),expectedCopy['caseform.fallback'][lang],`${note}: fallback agrees with copy`);
  assert.ok(text(fallbackSpan).trim().length > 0, `${note}: fallback text before mail`);
  assert.ok(fallback.children.indexOf(fallbackSpan) < fallback.children.indexOf(fallbackMail), `${note}: fallback span precedes mail`);
  assert.equal(fallbackMail.attrs.href,'mailto:hello@gamperklimmek.com',`${note}: fallback destination`);
  assert.equal(norm(text(fallbackMail)),'hello@gamperklimmek.com',`${note}: fallback visible address`);
  one(elements(fieldset),n => n.tag === 'legend' && n.attrs['data-i18n'] === 'ai.cases.legend',`${note}: legend`);
  const selectionError=one(elements(fieldset),n=>n.attrs.id==='caseform-cases-error'&&n.attrs['data-i18n']==='caseform.pick',`${note}: selection error`); const fieldsetChildren=children(fieldset); assert.equal(fieldsetChildren[0].tag,'legend',`${note}: legend first`);assert.equal(fieldsetChildren[1],selectionError,`${note}: selection error after legend`);
  for (const value of ['cs1','cs2','cs3']) { const input = one(elements(fieldset),n => n.tag === 'input' && n.attrs.type === 'checkbox' && n.attrs.value === value,`${note}: ${value}`); assert.ok(Object.hasOwn(input.attrs,'disabled'),`${note}: ${value} disabled`); assert.ok(!elements(contact).includes(input),`${note}: ${value} outside hidden contact`); }
  for (const [name,error] of [['firstName','caseform.name_missing'],['email','caseform.email_bad']]) { const input=one(elements(contact),n=>n.tag==='input'&&n.attrs.name===name,`${note}: ${name}`);assert.ok(input.attrs.autocomplete,`${note}: ${name} autocomplete`);const message=one(elements(contact),n=>n.attrs.id===`${input.attrs.id}-error`&&n.attrs['data-i18n']===error,`${note}: ${name} error`);assert.ok(Object.hasOwn(message.attrs,'hidden'),`${note}: ${name} error hidden`); }
  for (const field of [fieldset,...fields.filter(n=>n.tag==='input'&&['cases','firstName','email'].includes(n.attrs.name))]) for (const attr of ['aria-describedby','aria-invalid']) assert.ok(!Object.hasOwn(field.attrs,attr),`${note}: hidden errors not described`);
  assert.equal(one(elements(contact),n=>n.attrs.name==='email',`${note}: email`).attrs.spellcheck,'false',`${note}: email spellcheck`); one(elements(contact),n=>n.attrs.name==='company'&&n.attrs.autocomplete,`${note}: company autocomplete`);
  const honey=one(elements(contact),n=>n.attrs.name==='website',`${note}: honeypot`);assert.ok(Object.hasOwn(honey.attrs,'hidden')||honey.attrs['aria-hidden']==='true',`${note}: honeypot hidden`);
  const submit=one(elements(contact),n=>n.tag==='button'&&n.attrs.type==='submit',`${note}: submit`);assert.ok(Object.hasOwn(submit.attrs,'disabled'),`${note}: submit disabled`);
  const server=one(elements(contact),n=>n.attrs['data-i18n']==='caseform.error',`${note}: server error`);assert.equal(server.attrs.role,'alert',`${note}: server alert`); const sending=one(elements(contact),n=>n.attrs['data-i18n']==='caseform.sending',`${note}: sending`);assert.equal(sending.attrs.role,'status',`${note}: sending status`);
  const done=one(nodes,n=>n.attrs.id==='caseform-done'&&n.attrs['data-i18n']==='caseform.done',`${note}: done`);assert.equal(done.attrs.role,'status',`${note}: done status`);assert.ok(done.attrs.tabindex,`${note}: done focusable`);
  const privacy=one(elements(contact),n=>cls(n,'site-form-privacy'),`${note}: privacy`);one(elements(privacy),n=>n.tag==='span'&&n.attrs['data-i18n']==='caseform.privacy',`${note}: privacy text`);assert.equal(one(elements(privacy),n=>n.tag==='a'&&n.attrs['data-i18n']==='site.footer.privacy',`${note}: privacy link`).attrs.href,`${lang==='en'?'':`/${lang}`}/legal#privacy`,`${note}: localized privacy`);
  const contactChildren=children(contact); assert.equal(contactChildren[contactChildren.indexOf(submit)-1],privacy,`${note}: privacy directly above submit`);
}
function checkResources(html) {
  assert.doesNotMatch(html, /recovered|Always-on|Full-Time/, 'resources: no running-assistant claim');
  const nodes = elements(parseHTML(html));
  const card = one(nodes, n => n.attrs['data-i18n'] === 'resources_card_1_stat', 'resources: card 1 stat');
  assert.equal(norm(text(card)), 'Estimated 5-15 hrs of manual research saved', 'resources: research-hours stat');
  const cards = nodes.filter(node => cls(node, 'card'));
  assert.equal(cards.length, 3, 'resources: three case cards');
  for (const [index, caseCard] of cards.entries()) {
    const describedBy = (caseCard.attrs['aria-describedby'] ?? '').trim().split(/\s+/).filter(Boolean);
    assert.equal(describedBy.length, 2, `resources: card ${index + 1} has description and result`);
    assert.equal(new Set(describedBy).size, 2, `resources: card ${index + 1} described by distinct entries`);
    const description = one(children(caseCard), node => node.tag === 'p' && /^resources_card_\d+_body$/.test(node.attrs['data-i18n'] ?? ''), `resources: card ${index + 1} description`);
    const result = one(children(caseCard), node => cls(node, 'card-stat') && /^resources_card_\d+_stat$/.test(node.attrs['data-i18n'] ?? ''), `resources: card ${index + 1} result`);
    assert.ok(describedBy.includes(description.attrs.id), `resources: card ${index + 1} description id referenced`);
    assert.ok(describedBy.includes(result.attrs.id), `resources: card ${index + 1} result id referenced`);
    for (const id of describedBy) {
      const target = one(nodes, node => node.attrs.id === id, `resources: card ${index + 1} described-by ${id} exists once`);
      assert.ok(elements(caseCard).includes(target), `resources: card ${index + 1} described-by ${id} stays in card`);
    }
  }
  const fallback = one(nodes, node => node.attrs.id === 'resources-form-fallback', 'resources: form fallback');
  assert.equal(fallback.tag, 'p', 'resources: fallback paragraph');
  const fallbackMail = one(children(fallback), node => node.tag === 'a', 'resources: fallback mail link');
  const mailIndex = fallback.children.indexOf(fallbackMail);
  assert.ok(mailIndex > 0 && norm(fallback.children.slice(0, mailIndex).map(text).join('')).length > 0, 'resources: fallback text before mail');
  assert.equal(fallbackMail.attrs.href, 'mailto:hello@gamperklimmek.com', 'resources: fallback mail destination');
  assert.equal(norm(text(fallbackMail)), 'hello@gamperklimmek.com', 'resources: fallback visible address');
  const hide = /document\.getElementById\(['"]resources-form-fallback['"]\)\.hidden\s*=\s*true\s*;?/g;
  const match = [...html.matchAll(hide)].at(-1);
  assert.ok(match, 'resources: script hides fallback after starting');
  assert.ok(match.index > html.lastIndexOf('document.addEventListener'), 'resources: fallback hidden at end of successful start');
}
function checkQuiz(html) {
  const booking='https://link.gamperklimmek.com/widget/bookings/30min_gespraech?utm_source=website&utm_medium=site&utm_campaign=main-site&utm_content=event-quiz-de&lang=de';
  assert.ok(html.includes(`/fonts.css?v=${hashes['fonts.css']}`),'event quiz: fonts cache version');
  assert.ok(html.includes(booking.replaceAll('&','&amp;')),'event quiz: German booking URL');
  assert.match(html,/\.serif-h1 em\s*\{[^}]*color:\s*#1a6b7a/i,'event quiz: headline teal');
}
checkEditorialCopy(copy);
checkCaseformFallbackCopy(copy);
checkLiteralCheckCopy(copy);
for (const obsolete of ['home.ai.', 'ai.nl.']) assert.ok(!Object.keys(copy).some(key => key.startsWith(obsolete)), `copy drops obsolete ${obsolete} keys`);
for (const [path, html] of docs) {
  assert.ok(!html.includes('#newsletter'), `${path}: no old newsletter link`);
  assert.ok(!html.includes('id="newsletter"'), `${path}: no newsletter section`);
  assert.ok(!html.includes('href="/#ai"') && !html.includes('href="/ai#newsletter"'), `${path}: no old Home AI link`);
}
for (const page of pages) for (const lang of langs) checkPage(docs.get(route(page,lang)),lang,page);
const inventoryErrors = [];
let mutations = 0;
for (const entry of inventory) {
  try { checkInventoryPage(await read(entry.path), entry); }
  catch (error) { inventoryErrors.push(error); }
}
// Report page defects before auditing list maintenance: an obsolete entry must
// never mask the unreviewed block (or another page contract) that caused it.
assert.deepEqual(inventoryErrors, [], `inventory checks:\n${inventoryErrors.map(error => error.message).join('\n\n')}`);
function checkReviewedUsage(reviewed, used) {
  for (const [lang, blocks] of Object.entries(reviewed)) for (const block of blocks) {
    if (!notePromiseBlocks.has(block)) assert.ok(used.has(block), `reviewed ${lang} promise text is still used: ${block}`);
  }
}
checkReviewedUsage(reviewedPromiseBlocks, usedReviewedPromiseBlocks);
const unusedReview = { ...reviewedPromiseBlocks, en: new Set([...reviewedPromiseBlocks.en, 'We promise nothing.']) };
assert.notDeepEqual(unusedReview.en, reviewedPromiseBlocks.en, 'unused reviewed entry: mutation adds its target');
assert.throws(() => checkReviewedUsage(unusedReview, usedReviewedPromiseBlocks), error => {
  assert.ok(error instanceof assert.AssertionError);
  assert.match(error.message.split('\n')[0], /reviewed en promise text is still used: We promise nothing\./);
  return true;
}); mutations++;
checkReviewedUsage(reviewedPromiseBlocks, new Set([...usedReviewedPromiseBlocks].filter(block => !notePromiseBlocks.has(block))));
// Render changing real-index content in memory.  The page contract above owns
// the inventory; rendering merely supplies the pages a build would produce.
const realNoteBodies = new Map(await Promise.all((notesIndex.articles ?? []).flatMap(article => ['en', 'de'].map(async lang => [`${article.id}.${lang}`, await read(`scripts/notes/${article.id}.${lang}.html`)]))));
function fixtureArticle(id, date) {
  return { id, date, author: `${id} Author`, image: `note-${id}`, en: { slug: `${id}-en`, title: `${id} English title`, metaTitle: `${id} English title | GKC`, description: `A practical ${id} article with enough words to be a valid Notes description.`, imageAlt: `${id} English image`, category: `${id} category` }, de: { slug: `${id}-de`, title: `${id} deutscher Titel`, metaTitle: `${id} deutscher Titel | GKC`, description: `Ein praktischer ${id} Artikel mit genügend Wörtern für die Notes-Beschreibung.`, imageAlt: `${id} deutsches Bild`, category: `${id} Kategorie` } };
}
async function renderedNoteVariant(name, data, bodies) {
  const assets = new Set(data.articles.flatMap(article => ['-2000.webp', '-900.webp', '-share-en.jpg', '-share-de.jpg'].map(suffix => `assets/img/site/${article.image}${suffix}`)));
  const result = await renderNotes({ root: rootPath, notes: structuredClone(data), bodies, assets, ...notesRenderContext, write: false });
  setNotesContent(data); inventory = makeInventory();
  const shareJPEG = (width = 1200, height = 630) => Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00, 0xff, 0xd9]);
  const renderedAssets = new Map(data.articles.flatMap(article => ['en', 'de'].map(lang => [`assets/img/site/${article.image}-share-${lang}.jpg`, shareJPEG()])));
  result.siteLookup = makeSiteLookup(result.outputs, renderedAssets);
  result.renderedAssets = renderedAssets;
  checkRenderedNotesInventory(result.outputs, inventory, name, result.siteLookup);
  if (!notesPresent) for (const page of ['index', 'websites', 'work', 'story', 'ai', 'operators', 'calculator', 'legal', 'resources', '404']) {
    const shell = await read(`${page}.html`), patched = patchPartial(patchPartial(shell, 'header', notesRenderContext.header, page, []), 'footer', notesRenderContext.footer, page, []), nodes = elements(parseHTML(patched));
    checkSharedDestinations(one(nodes, node => cls(node, 'site-header'), `${name}: ${page} header`), one(nodes, node => cls(node, 'site-footer'), `${name}: ${page} footer`), page, 'en', `${name}: ${page}`);
  }
  return result;
}
function checkRenderedNotesInventory(outputs, entries, name, lookup = repositoryLookup) {
  const expected = entries.filter(entry => entry.page === 'notes' || entry.page === 'notes-article');
  assert.equal(outputs.size, expected.length, `${name}: output inventory size`);
  for (const entry of expected) { const html = outputs.get(entry.path); assert.ok(html, `${name}: missing ${entry.path}`); checkInventoryPage(html, entry, lookup); }
}
const savedNotesContent = notesIndex, savedInventory = inventory;
try {
  const baseVariant = structuredClone(savedNotesContent);
  const fixtureId = prefix => {
    let suffix = 0, id;
    do { id = `${prefix}-${suffix++}`; } while (baseVariant.articles.some(article => article.id === id || ['en', 'de'].some(lang => article[lang].slug === `${id}-${lang}`)));
    return id;
  };
  const seed = structuredClone(baseVariant.articles[0] ?? fixtureArticle(fixtureId('round3-seed'), '2026-12-17'));
  seed.date ??= '2026-12-17';
  const shiftDate = (date, days) => { const value = new Date(`${date}T00:00:00Z`); value.setUTCDate(value.getUTCDate() + days); return value.toISOString().slice(0, 10); };
  const secondNewer = fixtureArticle(fixtureId('round3-second'), shiftDate(seed.date, 1));
  const secondOlder = fixtureArticle(fixtureId('round3-third'), shiftDate(seed.date, -1));
  const variantBodies = new Map(realNoteBodies);
  for (const article of [seed, secondNewer, secondOlder]) for (const lang of ['en', 'de']) if (!variantBodies.has(`${article.id}.${lang}`)) {
    variantBodies.set(`${article.id}.${lang}`, lang === 'en' ? `<p>${article.en.title}: a separate practical article without a check link.</p>` : `<p>${article.de.title}: ein eigener praktischer Artikel ohne Check-Link.</p>`);
  }
  const variant = (articles, signup = baseVariant.signup) => ({ ...structuredClone(baseVariant), signup, articles: structuredClone(articles) });
  for (const [name, data] of [
    ['date moved', variant([{ ...seed, date: '2027-01-05' }])],
    ['second newer', variant([seed, secondNewer])], ['second older', variant([seed, secondOlder])],
    ['signup on', variant([seed], true)], ['second newer signup on', variant([seed, secondNewer], true)],
    ['three shared date', variant([seed, { ...secondNewer, date: seed.date }, secondOlder])],
    ['first unpublished', variant([{ ...seed, date: null }, secondNewer])],
    ['nothing published', variant([{ ...seed, date: null }])],
    ['all unpublished', variant(baseVariant.articles.map(article => ({ ...article, date: null })))],
    ['empty Notes index', variant([])]
  ]) await renderedNoteVariant(name, data, variantBodies);
  // Later body links exercise the closed three-address contract.  An article
  // without any tool link is covered by the ordinary variants above.
  const optionalBodies = new Map(variantBodies);
  for (const lang of ['en', 'de']) optionalBodies.set(`${secondNewer.id}.${lang}`, variantBodies.get(`${secondNewer.id}.${lang}`) + `<p><a href="${articleToolAddresses[lang][0]}">Book a conversation</a> <a href="${articleToolAddresses[lang][1]}">${lang === 'de' ? 'Selbstcheck' : 'Self-Check'}</a> <a href="${articleToolAddresses[lang][2]}">${lang === 'de' ? 'Website- und KI-Check' : 'Website and AI check'}</a></p>`);
  await renderedNoteVariant('later article has all three localized tool links', variant([seed, secondNewer]), optionalBodies);
  const bookingOnlyBodies = new Map(variantBodies);
  for (const lang of ['en', 'de']) bookingOnlyBodies.set(`${secondNewer.id}.${lang}`, variantBodies.get(`${secondNewer.id}.${lang}`) + `<p><a href="${articleToolAddresses[lang][0]}">Book a conversation</a></p>`);
  await renderedNoteVariant('later article has a correct localized booking link', variant([seed, secondNewer]), bookingOnlyBodies);
  await renderedNoteVariant('later article has no tool link', variant([seed, secondNewer]), variantBodies);
  const brokenData = variant([{ ...seed, date: '2027-01-05' }, { ...secondNewer, date: '2027-01-06' }], true);
  const broken = await renderedNoteVariant('rendered mutation baseline', brokenData, variantBodies), brokenEntries = makeInventory();
  const englishIndex = brokenEntries.find(entry => entry.page === 'notes' && entry.lang === 'en');
  const englishArticle = brokenEntries.find(entry => entry.article?.id === seed.id && entry.lang === 'en');
  const germanSecond = brokenEntries.find(entry => entry.article?.id === secondNewer.id && entry.lang === 'de');
  const namedFailure = (run, pattern, name) => assert.throws(run, error => {
    assert.ok(error instanceof assert.AssertionError, `${name}: assertion, not a runtime error`);
    assert.match(error.message.split('\n')[0], pattern, `${name}: named failure`); return true;
  });
  const rejectRendered = (entry, mutate, pattern, name) => {
    const original = broken.outputs.get(entry.path); checkInventoryPage(original, entry, broken.siteLookup);
    const changed = mutate(original); assert.notEqual(changed, original, `${name}: mutation changes target`);
    namedFailure(() => checkInventoryPage(changed, entry, broken.siteLookup), pattern, name); mutations++;
  };
  const englishSecond = brokenEntries.find(entry => entry.article?.id === secondNewer.id && entry.lang === 'en');
  const firstEnglish = brokenEntries.find(entry => entry.article?.id === seed.id && entry.lang === 'en');
  const proseLink = (html, link) => html.replace('</div><a class="site-section-link"', `<p><a href="${link.href}">${link.text}</a></p></div><a class="site-section-link"`);
  const bodyLinkMutation = (entry, link, pattern, name) => rejectRendered(entry, html => proseLink(html, link), pattern, name);
  bodyLinkMutation(germanSecond, { href: articleToolAddresses.de[1].replace('notes-article-de', 'notes-article'), text: 'Tool öffnen' }, /article tool has one literal localized address/, 'German article tool label lacks -de');
  bodyLinkMutation(germanSecond, { href: '/websites#website-refresh', text: 'English website page' }, /uses the German page where it exists/, 'German article links to English localized page');
  for (const [lang, entry] of [['en', englishSecond], ['de', germanSecond]]) {
    const target = path => lang === 'de' && path.startsWith('/websites') ? `/de${path}` : path;
    for (const href of ['#main', target('/websites'), target('/websites#website%2Drefresh'), '/resources', '/event-quiz']) {
      checkInventoryPage(proseLink(broken.outputs.get(entry.path), { href, text: 'Read more' }), entry, broken.siteLookup);
    }
    const localPage = proseLink(broken.outputs.get(entry.path), { href: '#added-section', text: 'Local section' }).replace('<div class="site-prose">', '<div class="site-prose"><span id="added-section"></span>');
    checkInventoryPage(localPage, entry, broken.siteLookup);
    const missingLocalId = localPage.replace('id="added-section"', 'id="different-section"');
    assert.notEqual(missingLocalId, localPage, `${lang}: removed local ID changes target`);
    namedFailure(() => checkInventoryPage(missingLocalId, entry, broken.siteLookup), /internal fragment exists on target/, `${lang}: local fragment removed from current page`); mutations++;
    for (const [name, label] of [['Self-Check', 'Self-Check'], ['AI check', 'Website AI check']]) {
      const pattern = name === 'Self-Check' ? /Self-Check name leads to Self-Check/ : /Website and AI check name leads to Website and AI check/;
      bodyLinkMutation(entry, { href: target('/websites'), text: label }, pattern, `${lang}: ${name} name leads to internal page`);
      bodyLinkMutation(entry, { href: 'https://example.com', text: label }, pattern, `${lang}: ${name} name leads to external page`);
    }
    bodyLinkMutation(entry, { href: '/scripts/partials/header', text: 'Unserved HTML' }, /served HTML page/, `${lang}: internal HTML excluded from deployment`);
    bodyLinkMutation(entry, { href: articleToolAddresses[lang === 'en' ? 'de' : 'en'][0], text: 'Book a conversation' }, /article tool has one literal localized address/, `${lang}: booking link uses other calendar`);
    bodyLinkMutation(entry, { href: articleToolAddresses[lang][2], text: '7-question Website Self-Check' }, /Self-Check name leads to Self-Check/, `${lang}: Self-Check name leads to Website and AI check`);
    bodyLinkMutation(entry, { href: articleToolAddresses[lang][1], text: 'Website- und KI-Check' }, /Website and AI check name leads to Website and AI check/, `${lang}: KI-Check name leads to Self-Check`);
    bodyLinkMutation(entry, { href: articleToolAddresses[lang][2], text: 'Website <strong>SELF</strong>-CHECK' }, /Self-Check name leads to Self-Check/, `${lang}: split uppercase Self-Check name leads to Website and AI check`);
    bodyLinkMutation(entry, { href: target('/websites?'), text: 'Empty query path' }, /internal link must use/, `${lang}: internal empty query`);
    bodyLinkMutation(entry, { href: `https://www.gamperklimmek.com${target('/websites')}`, text: 'Full internal address' }, /internal link must use/, `${lang}: full own-domain address`);
    rejectRendered(entry, html => html.replace('</article>', `<a href="${articleToolAddresses[lang][1]}">Self-Check</a></article>`), /all action addresses in document order/, `${lang}: tool outside prose belongs to shell`);
    bodyLinkMutation(entry, { href: articleToolAddresses[lang === 'en' ? 'de' : 'en'][1], text: 'Try the tool' }, /article tool has one literal localized address/, `${lang}: later body check has the wrong language`);
    bodyLinkMutation(entry, { href: `${articleToolAddresses[lang][1].replace('notes-article-de', 'notes-article').replace('notes-article', 'notes-article-wrong')}`, text: 'Try the tool' }, /article tool has one literal localized address/, `${lang}: later body check has the wrong label`);
    bodyLinkMutation(entry, { href: articleToolAddresses[lang][1], text: 'Website <strong>KI</strong>-CHECK' }, /Website and AI check name leads to Website and AI check/, `${lang}: split uppercase KI-Check name leads to Self-Check`);
    bodyLinkMutation(entry, { href: target('/websites#missing-section'), text: 'Missing section' }, /internal fragment exists on target/, `${lang}: internal target missing section`);
    bodyLinkMutation(entry, { href: '/nowhere', text: 'Nowhere' }, /served HTML page/, `${lang}: internal path does not exist`);
    bodyLinkMutation(entry, { href: '#missing', text: 'Missing local section' }, /internal fragment exists on target/, `${lang}: local fragment does not exist`);
    bodyLinkMutation(entry, { href: 'websites', text: 'Relative path' }, /internal link must use/, `${lang}: relative internal path`);
    bodyLinkMutation(entry, { href: target('/websites?preview'), text: 'Query path' }, /internal link must use/, `${lang}: internal query`);
    bodyLinkMutation(entry, { href: '/scripts', text: 'Directory' }, /served HTML page/, `${lang}: internal directory`);
    bodyLinkMutation(entry, { href: '/site.js', text: 'Script' }, /served HTML page/, `${lang}: internal script`);
    bodyLinkMutation(entry, { href: '/\\evil.example', text: 'Backslash host' }, /internal link must use/, `${lang}: backslash cannot change internal host`);
  }
  const renderedWins = new Map(broken.outputs); renderedWins.set('websites.html', '<main><section id="rendered-only"></section></main>');
  const renderedLookup = makeSiteLookup(renderedWins, broken.renderedAssets), renderedTarget = proseLink(broken.outputs.get(englishSecond.path), { href: '/websites#rendered-only', text: 'Rendered page' });
  assert.doesNotThrow(() => checkInventoryPage(renderedTarget, englishSecond, renderedLookup), 'rendered page lookup precedes repository');
  for (const [lang, entry] of [['en', englishSecond], ['de', germanSecond]]) {
    const badShare = new Map(broken.renderedAssets); badShare.set(`assets/img/site/${secondNewer.image}-share-${lang}.jpg`, Buffer.from([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 0x08, 0x02, 0x76, 0x04, 0xb1, 0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00, 0xff, 0xd9]));
    assert.doesNotThrow(() => checkInventoryPage(broken.outputs.get(entry.path), entry, broken.siteLookup), `${lang}: later share picture baseline passes`);
    assert.notDeepEqual([...badShare], [...broken.renderedAssets], `${lang}: wrong-size picture changes target`);
    namedFailure(() => checkInventoryPage(broken.outputs.get(entry.path), entry, makeSiteLookup(broken.outputs, badShare)), /share picture is 1200 x 630/, `${lang}: later article share picture wrong size`); mutations++;
    const missingShare = new Map(broken.renderedAssets); missingShare.delete(`assets/img/site/${secondNewer.image}-share-${lang}.jpg`);
    checkInventoryPage(broken.outputs.get(entry.path), entry, broken.siteLookup);
    assert.notDeepEqual([...missingShare], [...broken.renderedAssets], `${lang}: missing picture changes target`);
    namedFailure(() => checkInventoryPage(broken.outputs.get(entry.path), entry, makeSiteLookup(broken.outputs, missingShare)), /share picture exists/, `${lang}: later article share picture missing`); mutations++;
  }
  if (seed.id === 'five-minute-check') for (const [lang, entry] of [['en', firstEnglish], ['de', brokenEntries.find(value => value.article?.id === seed.id && value.lang === 'de')]]) {
    const selfLabel = lang === 'de' ? 'Website-Selbstcheck mit 7 Fragen' : '7-question Website Self-Check';
    rejectRendered(entry, html => html.replace(selfLabel, `${selfLabel} changed`), /first article literal links/, `${lang}: first article changed link text`);
    rejectRendered(entry, html => html.replace(new RegExp(`(<a href=")[^"]+(">${selfLabel}<\\/a>)`, 'u'), `$1${articleToolAddresses[lang][2].replaceAll('&', '&amp;')}$2`), /first article literal links/, `${lang}: first article changed link address`);
    rejectRendered(entry, html => html.replace(lang === 'de' ? /<p>Wenn Sie für grössere Korrekturen lieber Unterstützung möchten,[\s\S]*?<\/p>/u : /<p>If you’d rather have help with the bigger fixes,[\s\S]*?<\/p>/u, ''), /first article literal links/, `${lang}: first article has one link fewer`);
  }
  rejectRendered(englishArticle, html => html.replace('datetime="2027-01-05"', 'datetime="2026-12-17"'), /datetime/, 'old article date');
  checkRenderedNotesInventory(broken.outputs, brokenEntries, 'missing German page unchanged input', broken.siteLookup);
  const withoutGerman = new Map(broken.outputs); assert.ok(withoutGerman.delete(germanSecond.path), 'missing German page: target removed');
  namedFailure(() => checkRenderedNotesInventory(withoutGerman, brokenEntries, 'missing German page', broken.siteLookup), /output inventory size/, 'missing German page'); mutations++;
  rejectRendered(englishIndex, html => html.replace(`widget/form/${brokenData.forms.en}`, `widget/form/${brokenData.forms.de}`), /localized signup address behind gate/, 'German form address on English page');
  rejectRendered(englishIndex, html => html.replace('</main>', `<iframe src="https://link.gamperklimmek.com/widget/form/${brokenData.forms.en}"></iframe></main>`), /no live signup iframe/, 'live form iframe beside gate');
  for (const lang of ['en', 'de']) {
    const entry = brokenEntries.find(value => value.page === 'notes' && value.lang === lang);
    const cardsOf = html => html.match(/<article class="site-note-(?:first|row)[\s\S]*?<\/article>/g) ?? [];
    const secondCard = html => one(cardsOf(html), card => card.includes(`href="${noteRoute(secondNewer, lang)}"`), `${lang}: second card mutation target`);
    rejectRendered(entry, html => html.replace(secondCard(html), ''), /every published article once/, `${lang}: omitted second article`);
    rejectRendered(entry, html => { const card = secondCard(html); return html.replace(card, card + card); }, /every published article once/, `${lang}: duplicated second article`);
    rejectRendered(entry, html => { const [newer, older] = cardsOf(html); assert.ok(newer && older, `${lang}: two order mutation targets`); return html.replace(newer, '@@newer-card@@').replace(older, newer).replace('@@newer-card@@', older); }, /newest-first article routes/, `${lang}: older article first`);
  }
} finally { setNotesContent(savedNotesContent); inventory = savedInventory; }
const notesInventory = inventory.find(entry => entry.path === 'notes.html'), frenchIndexInventory = inventory.find(entry => entry.path === 'fr/index.html');
const frenchIndexInventoryHTML = await read('fr/index.html');
if (notesPresent) {
  const notesInventoryHTML = await read('notes.html');
  assert.doesNotThrow(() => checkInventoryPage(notesInventoryHTML, notesInventory), 'Notes menu unchanged page passes');
  const notesMenuRemoved = notesInventoryHTML.replace('data-i18n="site.nav.notes"', 'data-i18n="site.nav.notes-removed"'); assert.notEqual(notesMenuRemoved, notesInventoryHTML, 'Notes menu mutation changes target');
  assert.throws(() => checkInventoryPage(notesMenuRemoved, notesInventory), /ordered destinations/, 'Notes link missing from the menu fails');
}
const footerSelfMissing = parseHTML(frenchIndexInventoryHTML), footerSelfNode = one(elements(footerSelfMissing), node => cls(node, 'site-footer'), 'footer self mutation footer');
one(elements(footerSelfNode), node => node.tag === 'a' && node.attrs['data-i18n'] === 'check.self.h3', 'footer self mutation link').attrs['data-i18n'] = 'check.self.removed';
assert.throws(() => checkInventoryPage(serialize(footerSelfMissing), frenchIndexInventory), /footer ordered destinations/, 'French footer self-check link fails');
const footerSwap = parseHTML(frenchIndexInventoryHTML), selfFooter = expectedAt('self', 'index', 'fr', 'footer'), auditFooter = expectedAt('check', 'index', 'fr', 'footer');
for (const node of elements(footerSwap).filter(node => node.tag === 'a')) if (node.attrs.href === selfFooter) node.attrs.href = auditFooter; else if (node.attrs.href === auditFooter) node.attrs.href = selfFooter;
assert.throws(() => checkInventoryPage(serialize(footerSwap), frenchIndexInventory), /footer ordered destinations/, 'interleaved footer self/audit actions fail');
const footerWorkWrong = parseHTML(frenchIndexInventoryHTML), footerWork = one(elements(footerWorkWrong), node => cls(node, 'site-footer'), 'footer Work mutation footer');
one(elements(footerWork), node => node.tag === 'a' && node.attrs['data-i18n'] === 'site.nav.work', 'footer Work mutation link').attrs.href = '/ai';
assert.throws(() => checkInventoryPage(serialize(footerWorkWrong), frenchIndexInventory), /footer ordered destinations/, 'footer Work routed to AI fails');
const footerOrder = parseHTML(frenchIndexInventoryHTML), footerOrderNode = one(elements(footerOrder), node => cls(node, 'site-footer'), 'footer order mutation footer');
const footerWorkLink = one(elements(footerOrderNode), node => node.tag === 'a' && node.attrs['data-i18n'] === 'site.nav.work', 'footer order mutation Work');
const footerAboutLink = one(elements(footerOrderNode), node => node.tag === 'a' && node.attrs['data-i18n'] === 'site.nav.about', 'footer order mutation About');
const footerNavigation = one(elements(footerOrderNode), node => children(node).includes(footerWorkLink) && children(node).includes(footerAboutLink), 'footer order mutation group');
const workIndex = footerNavigation.children.indexOf(footerWorkLink), aboutIndex = footerNavigation.children.indexOf(footerAboutLink);
[footerNavigation.children[workIndex], footerNavigation.children[aboutIndex]] = [footerNavigation.children[aboutIndex], footerNavigation.children[workIndex]];
assert.throws(() => checkInventoryPage(serialize(footerOrder), frenchIndexInventory), /footer ordered destinations/, 'footer link order swap fails');
for (const lang of langs) checkFormRevFour(docs.get(route('ai',lang)),lang);
const resourcesHtml = await read('resources.html'); checkResources(resourcesHtml);
const quizHtml = await read('event-quiz.html'); checkQuiz(quizHtml);
for (const name of ['operators.html','legal.html','resources.html','404.html','calculator.html']) assert.ok(!/<(?:img|source)\b[^>]+(?:src|srcset)=["'][^"']*https?:\/\//i.test(await read(name)),`${name}: no outside image`);
const partials = [await read('scripts/partials/header.html'),await read('scripts/partials/footer.html')].join('\n');
const used = new Set([...pages.map(page => docs.get(route(page,'en'))),partials].flatMap(source => elements(parseHTML(source)).flatMap(n => [n.attrs['data-i18n'],n.attrs['data-i18n-ph']]).filter(Boolean)));
for (const key of Object.keys(copy)) assert.ok(used.has(key),`copy key used: ${key}`);
assert.throws(() => checkPage(docs.get('/').replace('utm_content=home-self-check', 'utm_content=home-check'), 'en', 'index'), /exact self actions/, 'swapped action positions fail'); mutations++;
assert.throws(() => checkPage(docs.get('/').replace('https://check.gamperklimmek.com/', 'https://audit.gamperklimmek.com/'), 'en', 'index'), /exact self actions/, 'self-check routed to audit fails'); mutations++;
assert.throws(() => checkPage(docs.get('/de').replace('https://check.gamperklimmek.com/de?', 'https://check.gamperklimmek.com/?'), 'de', 'index'), /exact self actions/, 'German self-check path fails'); mutations++;
assert.doesNotThrow(() => checkNoOutcomeGuarantees(parseHTML('<p>Customers welcome.</p>'), 'en', 'promise-free fixture'), 'text without a promise word passes');
assert.doesNotThrow(() => checkNoOutcomeGuarantees(parseHTML('<p>Wir sichernfoo zu Kunden.</p>'), 'de', 'word-boundary fixture'), 'promise words require a word start');
assert.deepEqual(textBlocks(parseHTML('<p>We <strong>guarantee</strong><br> clarity &amp;eacute;</p><script>ignored</script><style>ignored</style><noscript>ignored</noscript>')), ['We guarantee clarity &eacute;'], 'promise blocks join inline markup, decode once, turn br into space, and skip raw elements');
assert.deepEqual(textBlocks(parseHTML('<p>before <span><div>nested</div></span> after</p>')), ['before', 'nested', 'after'], 'nested blocks end surrounding blocks through inline wrappers');
assert.deepEqual(textBlocks(parseHTML([...sentenceBlocks].map(tag => `<${tag}>${tag}</${tag}>`).join(''))), [...sentenceBlocks], 'every declared block element is a text boundary');
const promiseEntry = async (lang, block, name) => {
  const entry = inventory.find(item => item.page === 'index' && item.lang === lang);
  const source = await read(entry.path);
  assert.doesNotThrow(() => checkInventoryPage(source, entry), `${name}: unchanged page passes`);
  const changed = source.replace('</main>', `<p>${block}</p></main>`); assert.notEqual(changed, source, `${name}: mutation changes its target`);
  assert.throws(() => checkInventoryPage(changed, entry), /every text with a promise word must be on the reviewed list/, `${name}: page entry point rejects unreviewed promise text`);
  mutations++;
};
for (const [lang, block, name] of [
  ['en', 'We guarantee<br>more inquiries.', 'English br promise'], ['de', 'Wir garantieren<br>mehr Anfragen.', 'German br promise'], ['fr', 'Nous garantissons<br>plus de demandes.', 'French br promise'],
  ['en', 'We guarantee more traffic.', 'English traffic promise'], ['en', 'GKC Notes: We guarantee 10 inquiries.', 'Notes-title promise'], ['de', 'Eine bestimmte Zahl an Anfragen garantieren wir.', 'German inverted promise'], ['fr', 'Nous vous garantissons dix demandes par mois.', 'French request promise'],
  ['en', 'We promise more customers.', 'English promise'], ['en', "We can't promise rankings, but we guarantee new customers.", 'English mixed promise'], ['de', 'Wir sichern Ihnen mehr Kunden zu.', 'German separable promise'],
  ['en', 'We don’t guarantee traffic, leads or revenue. And we guarantee new customers.', 'Denial with appended promise']
]) await promiseEntry(lang, block, name);
const denialEntry = inventory.find(entry => entry.page === 'index' && entry.lang === 'en');
const reviewedDenial = 'We don’t guarantee traffic, leads or revenue. We stand behind everything we agree to deliver.';
const denialBaseline = (await read(denialEntry.path)).replace('</main>', `<p>${reviewedDenial}</p></main>`);
checkInventoryPage(denialBaseline, denialEntry);
const appendedDenial = denialBaseline.replace(`<p>${reviewedDenial}</p>`, `<p>${reviewedDenial} You get more customers.</p>`);
assert.notEqual(appendedDenial, denialBaseline, 'reviewed denial: sentence appended in the same paragraph');
assert.throws(() => checkInventoryPage(appendedDenial, denialEntry), error => {
  assert.ok(error instanceof assert.AssertionError);
  assert.match(error.message.split('\n')[0], /every text with a promise word must be on the reviewed list/);
  return true;
}); mutations++;
const numericEntry = inventory.find(item => item.page === 'index' && item.lang === 'de'), numericSource = await read(numericEntry.path), numericChanged = numericSource.replace('</main>', '<p>Sie erhalten 1.000 Anfragen.</p></main>');
assert.doesNotThrow(() => checkInventoryPage(numericSource, numericEntry), 'numbered outcome unchanged page passes'); assert.notEqual(numericChanged, numericSource, 'numbered outcome mutation changes target'); assert.throws(() => checkInventoryPage(numericChanged, numericEntry), /no numbered customer outcome is announced/, 'numbered outcome page entry point rejects 1.000'); mutations++;
assert.doesNotThrow(() => checkNoOutcomeGuarantees(parseHTML('<p>Sie erhalten eine Übersicht. 10 Anfragen wurden letztes Jahr erfasst.</p>'), 'de', 'numbered sentence fixture'), 'number without outcome wording passes per sentence');
for (const [lang, sentence] of [['en', 'You will get 10 inquiries.'], ['de', 'Sie erhalten 10 Anfragen.'], ['fr', 'Vous obtiendrez 10 demandes.']]) {
  assert.throws(() => checkNoOutcomeGuarantees(parseHTML(`<p>${sentence}</p>`), lang, 'numbered fixture'), /no numbered customer outcome is announced/, `${lang}: numbered customer-outcome promise fails`);
  mutations++;
}
const changedSelfGet = structuredClone(copy); changedSelfGet['check.self.get'].de = 'Ihr Ergebnis per E-Mail.';
assert.throws(() => checkLiteralCheckCopy(changedSelfGet, 'self-get mutation'), /exact check\.self\.get de/, 'German self-check email-delivery copy fails'); mutations++;
const changedCampaignPrice = structuredClone(copy); changedCampaignPrice['web.camp.price'].de = 'Im Preis inbegriffen';
assert.throws(() => checkLiteralCheckCopy(changedCampaignPrice, 'campaign price mutation'), /exact web\.camp\.price de/, 'German campaign included-price copy fails'); mutations++;
function withJsonLdOfferPrice(html, serviceName, price) {
  const tree = parseHTML(html), script = one(elements(tree), node => node.tag === 'script' && node.attrs.type === 'application/ld+json', 'JSON-LD mutation script');
  const value = JSON.parse(script.children.map(child => child.value ?? serialize(child)).join(''));
  const objects = value['@graph'] ?? value;
  const service = one(objects, item => item.name === serviceName, `JSON-LD ${serviceName} mutation service`);
  const offer = Array.isArray(service.offers) ? service.offers[0] : service.offers;
  offer.price = price;
  script.children = [{type: 'text', value: JSON.stringify(value)}];
  return serialize(tree);
}
function withDescriptions(html, change) {
  const tree = parseHTML(html), nodes = elements(tree);
  for (const node of nodes.filter(node => node.tag === 'meta' && (node.attrs.name === 'description' || node.attrs.property === 'og:description' || node.attrs.name === 'twitter:description'))) node.attrs.content = change(node.attrs.content);
  const script = one(nodes, node => node.tag === 'script' && node.attrs.type === 'application/ld+json', 'description mutation JSON-LD script');
  const value = JSON.parse(script.children.map(child => child.value ?? serialize(child)).join(''));
  for (const item of value['@graph'] ?? [value]) if ((Array.isArray(item['@type']) ? item['@type'] : [item['@type']]).includes('WebPage') && item.description !== undefined) item.description = change(item.description);
  script.children = [{type:'text', value:JSON.stringify(value)}];
  return serialize(tree);
}
const withDescriptionPrice = (html, from, to) => withDescriptions(html, description => description.replace(from, to));
for (const page of ['calculator','legal','operators','resources']) for (const lang of page === 'resources' ? ['en'] : langs) {
  const source = await read(file(page,lang));
  checkStructuredData(elements(parseHTML(source)),page,`${lang}/${page}`);
  assert.throws(() => checkStructuredData(elements(parseHTML(source.replace('Website redesign, new websites and landing pages for owner-run businesses, plus AI coaching and implementation.','Old description'))),page,`${lang}/${page}`),/organization description/);
  mutations++;
}
assert.throws(() => checkResources(resourcesHtml.replace('Working demo · Multilingual', '2-4 hrs/day recovered · Always-on')), error => { assert.match(error.message.split('\n')[0], /resources: no running-assistant claim$/, 'resources old line fired a different assertion'); return true; }, 'resources: old running-assistant line'); mutations++;
assert.throws(() => checkResources(resourcesHtml.replace('Estimated 5-15 hrs of manual research saved', 'Estimated 15 hrs of manual research saved')), /research-hours stat/, 'resources: changed research-hours stat'); mutations++;
{
  const tree = parseHTML(resourcesHtml), nodes = elements(tree), firstCard = nodes.find(node => cls(node, 'card'));
  assert.ok(firstCard, 'resources: described-by mutation card');
  delete firstCard.attrs['aria-describedby'];
  assert.throws(() => checkResources(serialize(tree)), /description and result/, 'resources: missing card described-by mutation'); mutations++;
}
{
  const tree = parseHTML(resourcesHtml), nodes = elements(tree), firstCard = nodes.find(node => cls(node, 'card'));
  assert.ok(firstCard, 'resources: description-id mutation card');
  one(children(firstCard), node => node.tag === 'p' && /^resources_card_\d+_body$/.test(node.attrs['data-i18n'] ?? ''), 'resources: description-id mutation target').attrs.id = 'changed-description-id';
  assert.throws(() => checkResources(serialize(tree)), /description id referenced/, 'resources: changed card description id mutation'); mutations++;
}
{
  const tree = parseHTML(resourcesHtml), nodes = elements(tree), fallback = one(nodes, node => node.attrs.id === 'resources-form-fallback', 'resources: fallback mutation target');
  const parent = one(nodes, node => children(node).includes(fallback), 'resources: fallback mutation parent');
  parent.children.splice(parent.children.indexOf(fallback), 1);
  assert.throws(() => checkResources(serialize(tree)), /form fallback/, 'resources: removed fallback mutation'); mutations++;
}
{
  const tree = parseHTML(resourcesHtml), fallback = one(elements(tree), node => node.attrs.id === 'resources-form-fallback', 'resources: fallback mail mutation target');
  fallback.children = fallback.children.filter(node => node.tag !== 'a');
  assert.throws(() => checkResources(serialize(tree)), /fallback mail link/, 'resources: removed fallback mail mutation'); mutations++;
}
for (const lang of langs) assert.throws(() => checkPage(withDescriptions(docs.get(route('index', lang)), description => `${description} CHF 900`), lang, 'index'), /CHF amounts and order/, `${lang}/index: description price mutation`), mutations++;
assert.throws(() => checkQuiz(quizHtml.replace('event-quiz-de','event-quiz-en')),/German booking URL/,'quiz booking mutation'); mutations++;
assert.throws(() => checkQuiz(quizHtml.replace(`/fonts.css?v=${hashes['fonts.css']}`,'/fonts.css')),/fonts cache version/,'quiz fonts version mutation'); mutations++;
for (const lang of langs) {
  const html=docs.get(route('index',lang));
  assert.throws(() => checkPage(html.replace('class="site-stack" data-move aria-hidden="true"','class="site-stack" data-move'),lang,'index'),/build stack aria hidden/,`${lang}/index: build stack aria mutation`);
  mutations++;
}
for (const lang of langs) {
  const html=docs.get(route('ai',lang));
  assert.throws(() => checkFormRevFour(html.replace('<fieldset>','<div id="caseform-contact" hidden><fieldset>'),lang),/case list|contact/,`${lang}/ai: cases moved into hidden contact`);
  mutations++;
}
assert.throws(() => checkPage(docs.get('/fr').replace('utm_content=home-close-fr','utm_content=home-close-removed'),'fr','index'),/exact book actions/,'fr home-close label mutation'); mutations++;
for (const lang of langs) {
  const tree = parseHTML(docs.get(route('index', lang))), nodes = elements(tree), hero = one(nodes, node => node.attrs.id === 'hero', `${lang}/index: opening price swap`);
  const refresh = one(elements(hero), node => node.tag === 'strong' && elements(node).some(child => child.attrs['data-i18n'] === 'site.offer.wr.name'), `${lang}/index: opening refresh price`);
  const landing = one(elements(hero), node => cls(node, 'price-item') && elements(node).some(child => child.attrs['data-i18n'] === 'site.offer.lp.name'), `${lang}/index: opening landing price`);
  const refreshPrice = one(elements(refresh), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${lang}/index: opening refresh price node`);
  const landingPrice = one(elements(landing), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${lang}/index: opening landing price node`);
  for (const currency of ['chf', 'eur', 'usd']) [refreshPrice.attrs[`data-price-${currency}`], landingPrice.attrs[`data-price-${currency}`]] = [landingPrice.attrs[`data-price-${currency}`], refreshPrice.attrs[`data-price-${currency}`]];
  assert.throws(() => checkPage(serialize(tree), lang, 'index'), /opening Website Refresh price table/, `${lang}/index: named home offer price swap mutation`); mutations++;
}
for (const lang of langs) {
  const tree = parseHTML(docs.get(route('index', lang)));
  const offers = one(elements(tree), node => node.attrs.id === 'offers', 'Home offer-name mutation');
  const wrapper = one(children(offers), node => cls(node, 'site-wrap'), 'Home offer-name wrapper');
  const heading = one(children(wrapper), node => node.tag === 'h2', 'Home offer-name heading');
  wrapper.children = wrapper.children.filter(node => node !== heading);
  wrapper.children.push(heading);
  assert.throws(() => checkNamedOfferPrices(elements(tree), 'index', `${lang}/index`), /price follows its name/, 'Home price cannot lose its adjacent offer name'); mutations++;
}
for (const lang of langs) {
  const websites = docs.get(route('websites', lang));
  assert.throws(() => checkPage(websites.replace('id="website-refresh"', 'id="refresh-removed"'), lang, 'websites'), /package IDs and order/, `${lang}/websites: package IDs mutation`); mutations++;
  assert.throws(() => checkPage(websites.replace('site-package-featured site-refresh', 'site-refresh'), lang, 'websites'), /featured refresh/, `${lang}/websites: featured refresh mutation`); mutations++;
  assert.throws(() => checkPage(websites.replace('href="#payment"', 'href="#offers"'), lang, 'websites'), /payment link target/, `${lang}/websites: payment target mutation`); mutations++;
  assert.throws(() => checkPage(websites.replace('data-price-chf="195"', 'data-price-chf="194"'), lang, 'websites'), /prices|care price amount/, `${lang}/websites: care price mutation`); mutations++;
  assert.throws(() => checkRoundTwo(elements(parseHTML(websites.replace('data-i18n="web.own"', 'data-i18n="web.own-removed"'))), 'websites', lang, `${lang}/websites`), /ownership statements/, `${lang}/websites: ownership mutation`); mutations++;
  const proofQuoteTree = parseHTML(websites);
  one(elements(proofQuoteTree), node => node.attrs['data-i18n'] === 'quote.nico', `${lang}/websites: proof quote mutation target`).children = [{type: 'text', value: 'Changed quote'}];
  assert.throws(() => checkRoundTwo(elements(proofQuoteTree), 'websites', lang, `${lang}/websites`), /proof quote matches Home/, `${lang}/websites: proof quote mutation`); mutations++;
  assert.throws(() => checkRoundTwo(elements(parseHTML(withJsonLdOfferPrice(websites, 'Website Refresh', '4800'))), 'websites', lang, `${lang}/websites`), /Website Refresh page and JSON-LD CHF agree/, `${lang}/websites: refresh JSON-LD mutation`); mutations++;
  assert.throws(() => checkRoundTwo(elements(parseHTML(withJsonLdOfferPrice(websites, 'Website Care', '194'))), 'websites', lang, `${lang}/websites`), /Website Care page and JSON-LD CHF agree/, `${lang}/websites: care JSON-LD mutation`); mutations++;
  const swappedOfferTree = parseHTML(websites), swappedOfferNodes = elements(swappedOfferTree);
  const refreshPrice = one(elements(one(swappedOfferNodes, node => node.attrs.id === 'website-refresh', `${lang}/websites: refresh swap target`)), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${lang}/websites: refresh price swap target`);
  const landingPrice = one(elements(one(swappedOfferNodes, node => node.attrs.id === 'landing-page', `${lang}/websites: landing swap target`)), node => Object.hasOwn(node.attrs, 'data-price-chf'), `${lang}/websites: landing price swap target`);
  for (const currency of ['chf', 'eur', 'usd']) [refreshPrice.attrs[`data-price-${currency}`], landingPrice.attrs[`data-price-${currency}`]] = [landingPrice.attrs[`data-price-${currency}`], refreshPrice.attrs[`data-price-${currency}`]];
  assert.throws(() => checkRoundTwo(elements(swappedOfferTree), 'websites', lang, `${lang}/websites`), /Website Refresh page and JSON-LD CHF agree/, `${lang}/websites: named offer price swap mutation`); mutations++;
  assert.throws(() => checkPage(withDescriptionPrice(websites, 'CHF 4’900', 'CHF 4’800'), lang, 'websites'), /CHF amounts and order/, `${lang}/websites: all descriptions refresh price mutation`); mutations++;
  for (const wrong of ['CHF 4’9000', 'CHF 4’900.50']) {
    assert.throws(() => checkPage(withDescriptionPrice(websites, 'CHF 4’900', wrong), lang, 'websites'), /CHF grouping/, `${lang}/websites: complete metadata amount mutation`); mutations++;
  }
  const landingName = descriptionOffers.websites[0].names[lang], refreshName = descriptionOffers.websites[1].names[lang];
  const swappedDescriptionNames = withDescriptions(websites, description => description.replace(landingName, '__landing__').replace(refreshName, landingName).replace('__landing__', refreshName));
  assert.throws(() => checkPage(swappedDescriptionNames, lang, 'websites'), /precedes CHF/, `${lang}/websites: description offer-name swap mutation`); mutations++;
  assert.throws(() => checkPage(websites.replace('CHF 4’900', 'CHF 4’800'), lang, 'websites'), /og description agrees/, `${lang}/websites: description-only refresh price mutation`); mutations++;
  const ogTree = parseHTML(websites), og = one(elements(ogTree), node => node.tag === 'meta' && node.attrs.property === 'og:description', `${lang}/websites: og description mutation target`);
  og.attrs.content = og.attrs.content.replace('CHF 4’900', 'CHF 4’800');
  assert.throws(() => checkPage(serialize(ogTree), lang, 'websites'), /og description agrees/, `${lang}/websites: og-only refresh price mutation`); mutations++;
  const ai = docs.get(route('ai', lang));
  for (const wrong of ['CHF 900.50', 'CHF 900,000', 'CHF 900’000']) {
    assert.throws(() => checkPage(withDescriptionPrice(ai, 'CHF 900', wrong), lang, 'ai'), /CHF grouping|CHF amounts and order/, `${lang}/ai: invalid coaching description amount mutation`); mutations++;
  }
  assert.throws(() => checkPage(withDescriptionPrice(ai, 'CHF 950', 'CHF 1'), lang, 'ai'), /CHF amounts and order/, `${lang}/ai: systems-review description amount mutation`); mutations++;
  assert.throws(() => checkPage(withDescriptionPrice(ai, 'CHF 950', 'CHF 950, CHF 950'), lang, 'ai'), /CHF amounts and order/, `${lang}/ai: extra description amount mutation`); mutations++;
  assert.throws(() => checkPage(ai.replace('data-price-usd="940"', 'data-price-usd="941"'), lang, 'ai'), /coaching price table|prices/, `${lang}/ai: coaching price mutation`); mutations++;
  assert.throws(() => checkRoundTwo(elements(parseHTML(withJsonLdOfferPrice(ai, 'AI coaching', '800'))), 'ai', lang, `${lang}/ai`), /coaching page and JSON-LD CHF agree/, `${lang}/ai: coaching JSON-LD mutation`); mutations++;
  assert.throws(() => checkRoundTwo(elements(parseHTML(withJsonLdOfferPrice(ai, 'Business Systems Review', '951'))), 'ai', lang, `${lang}/ai`), /systems-review page and JSON-LD CHF agree/, `${lang}/ai: systems-review JSON-LD mutation`); mutations++;
  assert.throws(() => checkPage(ai.replace('class="site-ai-offer"', 'class="site-ai-offer removed"').replace('class="site-ai-offer"', 'class="removed"'), lang, 'ai'), /AI steps/, `${lang}/ai: integration count mutation`); mutations++;
  assert.throws(() => checkPage(ai.replace('data-i18n="ai.bsr.note"', 'data-i18n="ai.bsr.note-removed"'), lang, 'ai'), /credit note in price/, `${lang}/ai: credit-note mutation`); mutations++;
}
for (const page of pages) for (const lang of langs) {
  const html = docs.get(route(page,lang));
  const namedFailures = {
    'site-header removed': ['header'], 'site-menu removed': ['site-menu'],
    'site-footer removed': ['footer'], 'site-bar removed': ['phone bar'],
    'main target removed': ['main'], 'second h1': ['h1'], 'runtime i18n added': ['no i18n'],
    'forbidden name': ['no private name'], 'German ß': ['Swiss German'],
    'action changed': ['exact book actions', 'exact check actions'], 'section order': ['section order'],
    'price table': [{ index: 'opening Website Refresh price table', websites: 'Website Refresh price table', ai: 'coaching price table' }[page]],
    'static CHF': ['static price'],
    'missing price occurrence': [{ index: 'opening Website Refresh price', websites: 'refresh page price', ai: 'coaching price' }[page]],
    'extra price occurrence': ['prices'], 'fragment target': ['fragment #missing'],
    'menu link': ['site-nav ordered destinations'], 'language current': ['alternate current'],
    'inline event': ['no inline handlers'], 'booking presentation': ['booking presentation'],
    'script hash': ['current site.js'], 'stylesheet hash': ['stylesheet'], 'script defer': ['deferred site.js'],
    'bar inert': ['bar starts inert'], 'hero free-call contract': ['hero free call', 'free call paragraph', 'free call class'],
    'hero note adjacency': ['free call after booking'],
    'hero note wrapper': [page === 'websites' ? 'free call after booking' : 'hero note wrapper'],
    'menu labels': ['site.nav.menu label', 'site.nav.close label'],
    'first screenshot priority': ['eager first work image', 'first work image eager']
  };
  for (const [id, key] of contracts[page].sections) {
    namedFailures[`${id} removed`] = ['section order'];
    namedFailures[`${key} removed`] = [{ 'site.offer.wr.name': 'offers Website Refresh name', 'web.care.h2': 'care heading', 'ai.coach.h2': 'AI coaching name' }[key] ?? `${id} key`];
  }
  const reject = (mutate, note, expectedPattern) => {
    const tree = parseHTML(html), before = serialize(tree);
    checkPage(before, lang, page);
    mutate(tree, elements(tree));
    const after = serialize(tree);
    assert.notEqual(after, before, `${lang}/${page}: ${note} changes its target`);
    assert.throws(() => checkPage(after, lang, page), error => {
      assert.ok(error instanceof assert.AssertionError, `${note}: named assertion, not a runtime error`);
      const firstLine = error.message.split('\n')[0];
      if (expectedPattern) assert.match(firstLine, expectedPattern, `${note}: named failure`);
      else assert.ok(namedFailures[note]?.includes(firstLine.replace(`${lang}/${page}: `, '')), `${lang}/${page}: ${note} fired a different assertion: ${firstLine}`);
      return true;
    }, `${lang}/${page}: ${note}`);
    mutations++;
  };
  for (const className of ['site-header','site-menu','site-footer','site-bar']) reject((_,nodes) => { nodes.find(n => cls(n,className)).attrs.class = 'gone'; },`${className} removed`);
  reject((_,nodes) => { delete nodes.find(n => n.tag === 'main').attrs.id; },'main target removed');
  reject(tree => { tree.children.push(parseHTML('<h1>extra</h1>')); },'second h1');
  reject(tree => { tree.children.push(parseHTML('<script src="/i18n.js"></script>')); },'runtime i18n added');
  reject(tree => { tree.children.push({type:'text',value:privateName}); },'forbidden name');
  if (lang === 'de') reject(tree => { tree.children.push({type:'text',value:'ß'}); },'German ß');
  for (const [id,key] of contracts[page].sections) { reject((_,nodes) => { nodes.find(n=>n.attrs.id===id).attrs.id = 'removed'; },`${id} removed`); reject((_,nodes) => { const section=nodes.find(n=>n.attrs.id===id); delete elements(section).find(n => n.attrs['data-i18n'] === key).attrs['data-i18n']; },`${key} removed`); }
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

  if (page === 'work') for (const [key,value] of [['loading','lazy'], ['fetchpriority','auto']]) reject((_,nodes) => { elements(nodes.find(n => n.attrs.id === 'jahresanzeigen')).find(n => n.tag === 'img').attrs[key] = value; }, 'first screenshot priority');


}
// Form mutations run separately so every accessibility/privacy rule is exercised.
for (const lang of langs) {
  const html = docs.get(route('ai',lang));
  checkFormRevFour(html,lang);
  const namedFailures = { 'hidden errors not described': 'hidden errors not described', 'email spellcheck': 'email spellcheck', 'selection error order': 'legend first', 'selection error containment': 'selection error', 'sending status': 'sending status', 'localized privacy URL': 'localized privacy', 'privacy statement span': 'privacy text', 'privacy directly above submit': 'privacy directly above submit' };
  const reject = (mutate, note) => {
    const tree = parseHTML(html), before = serialize(tree);
    checkFormRevFour(before, lang);
    mutate(elements(tree));
    const after = serialize(tree);
    assert.notEqual(after, before, `${lang}/ai: ${note} changes its target`);
    assert.throws(() => checkFormRevFour(after, lang), error => {
      assert.ok(error instanceof assert.AssertionError, `${note}: named assertion, not a runtime error`);
      assert.equal(error.message.split('\n')[0], `${lang}/ai: ${namedFailures[note]}`, `${note}: named failure`);
      return true;
    }, `${lang}/ai: ${note}`);
    mutations++;
  };
  for (const target of ['fieldset', 'cs1', 'cs2', 'cs3', 'firstName', 'email']) for (const attribute of ['aria-describedby', 'aria-invalid']) reject(nodes => { const field = nodes.find(n => target === 'fieldset' ? n.tag === 'fieldset' : n.attrs.value === target || n.attrs.name === target); field.attrs[attribute] = attribute === 'aria-invalid' ? 'false' : 'caseform-cases-error'; }, 'hidden errors not described');
  reject(nodes => { nodes.find(n => n.attrs.name === 'email').attrs.spellcheck = 'true'; }, 'email spellcheck');
  reject(nodes => { const fieldset = nodes.find(n => n.tag === 'fieldset'); fieldset.children.reverse(); }, 'selection error order');
  reject(nodes => { const fieldset = nodes.find(n => n.tag === 'fieldset'), error = nodes.find(n => n.attrs.id === 'caseform-cases-error'); fieldset.children = fieldset.children.filter(n => n !== error); nodes.find(n => n.tag === 'form').children.push(error); }, 'selection error containment');
  reject(nodes => { delete nodes.find(n => n.attrs.id === 'caseform-sending').attrs.role; }, 'sending status');
  reject(nodes => { const form = nodes.find(n => n.tag === 'form'), link = elements(form).find(n => n.attrs['data-i18n'] === 'site.footer.privacy'); link.attrs.href = lang === 'en' ? '/de/legal#privacy' : '/legal#privacy'; }, 'localized privacy URL');
  reject(nodes => { const statement = nodes.find(n => n.attrs['data-i18n'] === 'caseform.privacy'); statement.tag = 'div'; }, 'privacy statement span');
  reject(nodes => { const contact = nodes.find(n => n.attrs.id === 'caseform-contact'), paragraph = children(contact).find(n => elements(n).some(n => n.attrs['data-i18n'] === 'caseform.privacy')); contact.children.push(...contact.children.splice(contact.children.indexOf(paragraph), 1)); }, 'privacy directly above submit');
}
const changed = structuredClone(copy); changed['home.h1'].en = 'Changed'; assert.throws(() => checkPage(docs.get('/'),'en','index',changed),/exact|drift/,'copy mutation fails'); mutations++;
const changedFallback = structuredClone(copy); changedFallback['caseform.fallback'].en = 'Email us the case studies you would like:';
assert.doesNotThrow(() => checkPage(docs.get('/ai').replace(copy['caseform.fallback'].en, changedFallback['caseform.fallback'].en), 'en', 'ai', changedFallback), 'caseform fallback may change with its dictionary entry');
const duplicatedFallback = structuredClone(copy); duplicatedFallback['caseform.fallback'].de = duplicatedFallback['caseform.fallback'].en;
assert.throws(() => checkPage(docs.get('/de/ai').replace(copy['caseform.fallback'].de, duplicatedFallback['caseform.fallback'].de), 'de', 'ai', duplicatedFallback), /caseform fallback German differs from English/, 'German caseform fallback copied from English'); mutations++;
const editorialEdit = structuredClone(copy); editorialEdit['home.struck'].en = 'A changed struck sentence.';
assert.doesNotThrow(() => checkPage(docs.get('/').replace(copy['home.struck'].en, editorialEdit['home.struck'].en), 'en', 'index', editorialEdit), 'copy and English editorial sentence may change together');
const untranslatedEditorial = structuredClone(copy); untranslatedEditorial['home.struck'].de = untranslatedEditorial['home.struck'].en;
assert.throws(() => checkEditorialCopy(untranslatedEditorial), /German differs from English/, 'German struck sentence copied from English'); mutations++;
assert.throws(() => checkPage(docs.get('/').replace(copy['home.struck'].en, copy['home.struck'].de), 'en', 'index'), /localized struck text/, 'German struck sentence in English page'); mutations++;
const absent = new Set(used); absent.delete(Object.keys(copy)[0]); assert.throws(() => { for (const key of Object.keys(copy)) assert.ok(absent.has(key),`copy key used: ${key}`); },/copy key used/,'coverage mutation fails'); mutations++;
const css = await read('site.css'); assert.ok(!css.includes('html.js'),'menu no html.js'); assert.match(css,/@media\s*\(max-width:\s*1099px\)[\s\S]*?\.site-menu\s*\{\s*display:\s*none/s,'menu default closed at 1099px'); assert.match(css,/\.site-menu\.site-menu-open\s*\{\s*display:\s*flex/s,'menu open class'); assert.match(css,/@media\s*\(scripting:\s*none\)[\s\S]*?\.site-menu\s*\{\s*display:\s*flex/s,'noscript menu');
const siteSource = await read('site.js'); assert.match(siteSource,/matchMedia\('\(min-width: 1100px\)'\)/,'site.js desktop menu breakpoint is 1100px');
assert.throws(() => { assert.match(css.replaceAll('max-width: 1099px', 'max-width: 959px'), /@media\s*\(max-width:\s*1099px\)/); }, /1099px/, 'CSS menu breakpoint mutation fails'); mutations++;
assert.throws(() => { assert.match(siteSource.replace('min-width: 1100px', 'min-width: 1099px'), /min-width: 1100px/); }, /1100px/, 'site.js menu breakpoint mutation fails'); mutations++;
function checkMobileHeaderButton(source) {
  assert.match(source, /@media\s*\(max-width:\s*559px\)\s*\{[\s\S]*?\.site-header\s+\.site-header-row\s*>\s*\.site-button\s*\{\s*display:\s*none/s, 'mobile header booking button hidden');
}
checkMobileHeaderButton(css);
assert.throws(() => checkMobileHeaderButton(css.replace('.site-header .site-header-row > .site-button { display: none; }', '.site-header .site-header-row > .site-button { display: flex; }')), /mobile header booking button hidden/, 'mobile header booking mutation'); mutations++;
for (const page of pages) for (const lang of langs) checkScenes(docs.get(route(page,lang)),css,`${lang}/${page}`);
assert.throws(() => checkScenes(docs.get('/'),css.replace('@keyframes sc-price','@keyframes sc-price-renamed'),'mutation'),/sc-price keyframes exist/,'renamed scroll keyframe'); mutations++;
assert.throws(() => checkScenes(docs.get('/'),css.replace('@keyframes sc-price {','@keyframes sc-price { 0% { width: 1px; }'),'mutation'),/approved properties/,'forbidden scroll keyframe property'); mutations++;
assert.throws(() => checkScenes(docs.get('/'),css.replace('@keyframes sc-copy {','@keyframes sc-copy { 0% { visibility: hidden; }'),'mutation'),/approved properties/,'visibility in sc-copy mutation'); mutations++;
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
const booking = 'https://link.gamperklimmek.com/widget/bookings/30min_conversation', audit = 'https://audit.gamperklimmek.com/', selfCheck = 'https://check.gamperklimmek.com/';
for (const lang of ['de','fr']) for (const url of [booking,`${booking}?foo=bar&utm_content=home-hero#end`,audit,`${audit}?foo=bar&utm_content=home-check#end`,selfCheck,`${selfCheck}?foo=bar&utm_content=home-self-check#end`]) { const result = localizeAction(url,lang), before = new URL(url), actual = new URL(result); assert.equal(localizeAction(result,lang),result,'action idempotence'); assert.equal(actual.hash,before.hash); assert.equal(actual.searchParams.get('foo'),before.searchParams.get('foo')); assert.equal(actual.searchParams.get('utm_content'),before.searchParams.has('utm_content') ? `${before.searchParams.get('utm_content')}-${lang}` : null); const checkPath = url.startsWith(selfCheck) ? '/de' : '/de/'; assert.equal(actual.pathname,lang === 'de' ? (url.startsWith(booking) ? '/widget/bookings/30min_gespraech' : checkPath) : before.pathname); if (lang === 'de' && url.startsWith(booking)) assert.equal(actual.searchParams.get('lang'),'de'); }
for (const url of ['https://example.com/?utm_content=hero',`${audit}other?utm_content=hero`,`${selfCheck}other?utm_content=hero`,`${booking}-other?utm_content=hero`,'/work','#main','mailto:hello@example.com']) for (const lang of langs) assert.equal(localizeAction(url,lang),url,'foreign unchanged');
const fixture = '<input data-i18n="site.nav.menu" data-i18n-attr="aria-label" aria-label="Menu" data-i18n-ph="site.footer.currency" placeholder="Currency">'; assertEnglishCopyDrift(fixture,'fixture',copy); assert.throws(() => assertEnglishCopyDrift(fixture.replace('aria-label="Menu"','aria-label="wrong"'),'fixture',copy),/EN drift/); const dicts = {en:{},de:{},fr:{}}; await loadSiteCopy(dicts); assert.equal(dicts.de['home.h1'],copy['home.h1'].de); for (const language of ['en','de','fr']) { const collision = {en:{},de:{},fr:{}}; collision[language]['home.h1'] = 'collision'; await assert.rejects(() => loadSiteCopy(collision),/already exists/); }
const header = await read('scripts/partials/header.html'); assert.equal(patchPartial('untouched','header',header,'index'),'untouched'); assert.throws(() => patchPartial('<!-- site-header:start -->','header',header,'index'),/unclosed/);
for (const page of ['index','work','resources','404']) { const nodes = elements(parseHTML(patchPartial('<!-- site-header:start -->old<!-- site-header:end -->','header',header,page))); const languagePage = ['resources','404'].includes(page) ? 'index' : page; for (const lang of langs) assert.ok(nodes.some(n => n.tag === 'a' && n.attrs.hreflang === lang && n.attrs.href === route(languagePage,lang)),`${page}: alternate fallback ${lang}`); }
const version = '<SCRIPT defer src="/site.js?v=old"></SCRIPT><link href="/site.css?v=old" rel="stylesheet">'; assert.equal(await stampLocalAssetVersions(version,origin),version.replace('/site.js?v=old',`/site.js?v=${hashes['site.js']}`).replace('/site.css?v=old',`/site.css?v=${hashes['site.css']}`));
const redirectPairs = [['/businesses','/ai'],['/businesses.html','/ai'],['/insurance','/ai'],['/insurance.html','/ai'],['/start','/ai'],['/start.html','/ai'],['/de/businesses','/de/ai'],['/de/businesses.html','/de/ai'],['/fr/businesses','/fr/ai'],['/fr/businesses.html','/fr/ai'],['/notes/five-minute-website-check-before-january','/notes/five-minute-website-check'],['/notes/five-minute-website-check-before-january.html','/notes/five-minute-website-check'],['/de/notes/5-minuten-website-check-vor-dem-neuen-jahr','/de/notes/5-minuten-website-check'],['/de/notes/5-minuten-website-check-vor-dem-neuen-jahr.html','/de/notes/5-minuten-website-check']];
function checkRedirects(rules, files) { for (const [source,destination] of redirectPairs) { assert.ok(rules.some(rule => rule.source === source && rule.destination === destination && rule.permanent === true),`redirect ${source}`); assert.ok(files.has(`${destination.slice(1)}.html`),`deployed redirect target ${destination}`); } }
const redirects = JSON.parse(await read('vercel.json')).redirects ?? [];
const deleted = ['businesses.html','insurance.html','start.html','de/businesses.html','fr/businesses.html'];
function checkDeleted(files) { for (const name of deleted) assert.ok(!files.has(name),`deleted ${name}`); }
checkDeleted(new Set(deleted.filter(name => existsSync(new URL(name,root)))));
for (const name of deleted) { assert.throws(() => checkDeleted(new Set([name])),/deleted/); mutations++; }
const removed = new Set(execFileSync('git',['ls-files','--deleted'],{cwd:new URL('.',root),encoding:'utf8'}).split(/\r?\n/).filter(Boolean));
const deployed = execFileSync('git',['ls-files','--cached','--others','--exclude-standard'],{cwd:new URL('.',root),encoding:'utf8'}).split(/\r?\n/).filter(Boolean).filter(name => !removed.has(name) && allowed.some(entry => name === entry || name.startsWith(`${entry}/`)));
checkRedirects(redirects,new Set(deployed));
for (const [source,destination] of redirectPairs) {
  assert.throws(() => checkRedirects(redirects.filter(rule => rule.source !== source),new Set(deployed)),/redirect/); mutations++;
  const files = new Set(deployed); files.delete(`${destination.slice(1)}.html`); assert.throws(() => checkRedirects(redirects,files),/deployed redirect target/); mutations++;
}
function checkRemovedMedia(files, sources) {
  const removedNames = [
    'dmsans-italic.woff2', 'dmsans-normal.woff2', 'playfair-italic.woff2', 'playfair-normal.woff2', 'syne-normal.woff2',
    '200bar-1440.webp', '200bar-700.webp', 'jahresanzeigen-1400.webp', 'jahresanzeigen-700.webp', 'jess-1200.webp', 'jess-640.webp', 'jess-face-560.webp', 'logo.png',
    'planet-scuba-mexico-1400.webp', 'planet-scuba-mexico-700.webp', 'planet-scuba-travel-1400.webp', 'planet-scuba-travel-700.webp', 'xolo-1400.webp', 'xolo-700.webp'
  ];
  for (const name of removedNames) {
    assert.ok(!files.has(`fonts/${name}`) && !files.has(`assets/img/site/${name}`), `removed media absent: ${name}`);
    assert.ok(!sources.some(source => source.includes(name)), `removed media unreferenced: ${name}`);
  }
}
const deployedSources = await Promise.all(deployed.filter(name => /\.(?:html|css|js)$/.test(name)).map(read));
checkRemovedMedia(new Set(deployed), deployedSources);
assert.throws(() => checkRemovedMedia(new Set([...deployed, 'fonts/dmsans-normal.woff2']), deployedSources), /removed media absent: dmsans-normal\.woff2/, 'removed font mutation'); mutations++;
assert.throws(() => checkRemovedMedia(new Set(deployed), [...deployedSources, 'xolo-700.webp']), /removed media unreferenced: xolo-700\.webp/, 'removed image reference mutation'); mutations++;
function checkNoUnsplash(legal, i18n, vercel) {
  assert.ok(!legal.includes('legal_tech_images'), 'legal: removed technical-image paragraph');
  assert.ok(!i18n.includes('legal_tech_images'), 'i18n: removed technical-image key');
  assert.ok(!vercel.includes('images.unsplash.com'), 'CSP: no Unsplash image host');
}
const awaitedLegal = await read('legal.html'), awaitedI18n = await read('i18n.js'), awaitedVercel = await read('vercel.json');
checkNoUnsplash(awaitedLegal, awaitedI18n, awaitedVercel);
assert.throws(() => checkNoUnsplash(`${awaitedLegal} legal_tech_images`, awaitedI18n, awaitedVercel), /technical-image paragraph/, 'legal removed paragraph mutation'); mutations++;
assert.throws(() => checkNoUnsplash(awaitedLegal, `${awaitedI18n} legal_tech_images`, awaitedVercel), /technical-image key/, 'i18n removed key mutation'); mutations++;
assert.throws(() => checkNoUnsplash(awaitedLegal, awaitedI18n, `${awaitedVercel} images.unsplash.com`), /CSP: no Unsplash image host/, 'CSP Unsplash mutation'); mutations++;
function checkReferences(source,name) { assert.ok(!/ipapi/i.test(source),`${name}: no ipapi`); assert.ok(!/\b(?:href|src)\s*[:=]\s*["'](?:\/(?:de|fr))?\/?(?:businesses|insurance|start)(?:\.html)?(?:["'#?]|$)/.test(source),`${name}: deleted route reference`); }
for (const name of deployed.filter(name => /\.(?:html|js|css|xml)$/.test(name))) checkReferences(await read(name),name);
for (const name of deleted) { assert.throws(() => checkReferences(`<a href="/${name}">old</a>`,'mutation'),/deleted route reference/); mutations++; }
assert.throws(() => checkReferences('fetch("https://ipapi.co/json")','mutation'),/no ipapi/); mutations++;
function checkSitemap(source) { for (const old of ['/businesses','/insurance','/start']) assert.ok(!source.includes(old),`sitemap excludes ${old}`); }
const sitemap = await read('sitemap.xml'); checkSitemap(sitemap);
for (const old of ['/businesses','/insurance','/start']) { assert.throws(() => checkSitemap(`${sitemap}<loc>${origin}${old}</loc>`),/sitemap excludes/); mutations++; }
mutations += await checkLook();
console.log(`Site checks passed: ${inventory.length}-page content inventory; ${mutations} rejected mutations; ordered action positions, EN/DE/FR footer links, two-check facts, every text with a promise word on the reviewed list, and no numbered outcome announced verified.`);
