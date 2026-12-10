#!/usr/bin/env node
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const currencySource = await readFile(path.join(root, 'currency.js'), 'utf8');
function checkExplicitPricesOnly(source) {
  assert.ok(!/\b(?:RATES|LABELS|legacyStyles)\b|data-gk-currency-page|data-price-usd\]:not/.test(source), 'legacy currency scheme must be removed');
  assert.ok(!/querySelector\(['"]footer['"]\)/.test(source), 'switcher only uses the shared footer slot');
}
checkExplicitPricesOnly(currencySource);
assert.throws(() => checkExplicitPricesOnly(currencySource + '\nvar RATES = {};'), /legacy currency/);
assert.throws(() => checkExplicitPricesOnly(currencySource + '\ndocument.querySelector("footer");'), /shared footer slot/);
let passed = 0;
const count = name => { passed += 1; process.stdout.write(`✓ ${name}\n`); };

function response() {
  return {
    headers: {}, statusCode: undefined, body: undefined,
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

const apiPath = path.join(root, 'api', 'currency.js');
function freshApi() {
  delete require.cache[apiPath];
  return require(apiPath);
}
async function currencyResponse(headers, method = 'GET') {
  const handler = freshApi();
  const res = response();
  await handler({ method, headers }, res);
  return res;
}

const mappingCases = [
  ['Switzerland', { 'x-vercel-ip-country': 'CH', 'x-vercel-ip-continent': 'EU' }, 'CHF'],
  ['Germany in Europe', { 'x-vercel-ip-country': 'DE', 'x-vercel-ip-continent': 'EU' }, 'EUR'],
  ['United Kingdom in Europe', { 'x-vercel-ip-country': 'GB', 'x-vercel-ip-continent': 'EU' }, 'EUR'],
  ['Norway in Europe', { 'x-vercel-ip-country': 'NO', 'x-vercel-ip-continent': 'EU' }, 'EUR'],
  ['Cyprus outside Europe', { 'x-vercel-ip-country': 'CY', 'x-vercel-ip-continent': 'AS' }, 'EUR'],
  ['United States', { 'x-vercel-ip-country': 'US', 'x-vercel-ip-continent': 'NA' }, 'USD'],
  ['Brazil', { 'x-vercel-ip-country': 'BR', 'x-vercel-ip-continent': 'SA' }, 'USD'],
  ['missing headers', {}, 'CHF'],
  ['missing country with a continent', { 'x-vercel-ip-continent': 'NA' }, 'CHF'],
  ['missing country in Europe', { 'x-vercel-ip-continent': 'EU' }, 'CHF'],
  ['unknown continent', { 'x-vercel-ip-country': 'US', 'x-vercel-ip-continent': 'XX' }, 'CHF'],
  ['Cyprus without continent', { 'x-vercel-ip-country': 'CY' }, 'CHF'],
  ['Germany without continent', { 'x-vercel-ip-country': 'DE' }, 'CHF']
];
function assertMapping(currencyFor) {
  for (const [name, headers, expected] of mappingCases) assert.equal(currencyFor(headers), expected, name);
}
assertMapping(freshApi().currencyFor);
for (const [name, headers, expected] of mappingCases) {
  const res = await currencyResponse(headers);
  assert.equal(res.statusCode, 200, name);
  assert.deepEqual(res.body, { currency: expected }, name);
  assert.equal(res.headers['cache-control'], 'private, no-store', name);
}
count('API maps Vercel location headers conservatively');

{
  const res = await currencyResponse({}, 'POST');
  assert.equal(res.statusCode, 405);
  count('API rejects non-GET methods');
}

{
  const source = await readFile(apiPath, 'utf8');
  const oldSource = source.replace("if (!country || !CONTINENTS.has(continent)) return 'CHF';", "if (!country || !CONTINENTS.has(continent)) return 'USD';");
  assert.notEqual(oldSource, source, 'must mutate the API’s missing-location rule');
  const module = { exports: {} };
  vm.runInNewContext(oldSource, { module, Set, String });
  assert.throws(() => assertMapping(module.exports.currencyFor), /missing headers/);
  assert.doesNotThrow(() => assertMapping(freshApi().currencyFor));
  count('negative control rejects the former no-country USD fallback');
}

class Element {
  constructor(tag = 'div') {
    this.tagName = tag.toUpperCase();
    this.attributes = {};
    this.children = [];
    this.textContent = '';
    this.dataset = {};
    this.className = '';
    this.parentNode = null;
    this.classList = {
      toggle: (name, active) => {
        const values = new Set(this.className.split(/\s+/).filter(Boolean));
        if (active) values.add(name); else values.delete(name);
        this.className = [...values].join(' ');
      }
    };
  }
  setAttribute(name, value) {
    this.attributes[name] = String(value);
    if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = String(value);
  }
  getAttribute(name) { return Object.hasOwn(this.attributes, name) ? this.attributes[name] : null; }
  appendChild(child) { child.parentNode = this; this.children.push(child); return child; }
  insertBefore(child, before) { child.parentNode = this; const index = this.children.indexOf(before); this.children.splice(index < 0 ? this.children.length : index, 0, child); return child; }
  addEventListener(type, listener) { this[`on${type}`] = listener; }
  click() { this.onclick?.({ currentTarget: this }); }
}

function matching(element, selector) {
  if (selector === '[data-price-chf]') return element.getAttribute('data-price-chf') !== null;
  if (selector === '[data-price-usd]:not([data-price-chf])') return element.getAttribute('data-price-usd') !== null && element.getAttribute('data-price-chf') === null;
  if (selector === '[data-currency-slot]') return element.getAttribute('data-currency-slot') !== null;
  if (selector === '.gk-currency-btn') return element.className.split(/\s+/).includes('gk-currency-btn');
  if (selector === 'footer') return element.tagName === 'FOOTER';
  if (selector === '.footer-copy') return element.className.split(/\s+/).includes('footer-copy');
  return false;
}
function descendants(node) { return node.children.flatMap(child => [child, ...descendants(child)]); }
function makeDocument(language, price = true, slot = true) {
  const rootEl = new Element('html'); rootEl.lang = language;
  const head = new Element('head'); const body = new Element('body'); const footer = new Element('footer');
  rootEl.appendChild(head); rootEl.appendChild(body); body.appendChild(footer);
  let priceEl;
  if (price) { priceEl = new Element('span'); priceEl.setAttribute('data-price-chf', '4900'); priceEl.setAttribute('data-price-eur', '4900'); priceEl.setAttribute('data-price-usd', '5700'); priceEl.textContent = 'CHF\u00a04’900'; body.appendChild(priceEl); }
  let slotEl;
  if (slot) { slotEl = new Element('div'); slotEl.setAttribute('data-currency-slot', ''); footer.appendChild(slotEl); }
  const events = new Map();
  return {
    documentElement: rootEl, head, body, priceEl, slotEl,
    createElement: tag => new Element(tag),
    addEventListener(type, listener) { events.set(type, listener); },
    fire(type) { events.get(type)?.(); },
    querySelectorAll(selector) { return [rootEl, ...descendants(rootEl)].filter(element => matching(element, selector)); },
    querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  };
}

async function browser({ language = 'en', stored = {}, reply, price = true, clickDuringFetch, storageFails = false } = {}) {
  const document = makeDocument(language, price);
  const storage = new Map(Object.entries(stored));
  let requests = 0;
  let resolve;
  const fetch = () => {
    requests += 1;
    if (reply === 'pending') return new Promise(done => { resolve = done; });
    if (reply instanceof Error) return Promise.reject(reply);
    return Promise.resolve(reply);
  };
  const context = { document, localStorage: { getItem: key => { if (storageFails) throw new Error('storage disabled'); return storage.get(key) ?? null; }, setItem: (key, value) => { if (storageFails) throw new Error('storage disabled'); storage.set(key, String(value)); }, removeItem: key => { if (storageFails) throw new Error('storage disabled'); storage.delete(key); } }, fetch, window: {}, console, Promise, setTimeout, clearTimeout };
  context.window = context;
  vm.runInNewContext(await readFile(path.join(root, 'currency.js'), 'utf8'), context, { filename: 'currency.js' });
  document.fire('DOMContentLoaded');
  await Promise.resolve();
  if (clickDuringFetch) clickDuringFetch(document);
  if (resolve) resolve({ ok: true, json: async () => ({ currency: 'EUR' }) });
  await Promise.resolve(); await Promise.resolve();
  return { document, storage, requests };
}

for (const [language, expected] of [['en', 'EUR\u00a04,900'], ['de', 'EUR\u00a04’900'], ['fr', 'EUR\u00a04\u00a0900']]) {
  const result = await browser({ language, reply: { ok: true, json: async () => ({ currency: 'EUR' }) } });
  assert.equal(result.document.priceEl.textContent, expected);
  assert.equal(result.storage.size, 0);
}
count('automatic EUR detection formats EN, DE, and FR without storing a choice');

for (const reply of [new Error('offline'), { ok: false, json: async () => ({ error: 'rate limited' }) }, { ok: true, json: async () => ({ currency: 'XXX' }) }]) {
  const result = await browser({ reply });
  assert.equal(result.document.priceEl.textContent, 'CHF\u00a04’900');
}
count('failed or unknown automatic detection keeps the CHF markup');

{
  const first = await browser({ reply: { ok: true, json: async () => ({ currency: 'EUR' }) } });
  first.document.querySelectorAll('.gk-currency-btn').find(button => button.dataset.currency === 'USD').click();
  const result = await browser({ stored: Object.fromEntries(first.storage), reply: { ok: true, json: async () => ({ currency: 'EUR' }) } });
  assert.equal(result.requests, 0);
  assert.equal(result.document.priceEl.textContent, 'USD\u00a05,700');
  count('a clicked choice wins on a fresh load without an API request');
}

{
  const result = await browser({ stored: { gk_currency: 'USD' }, reply: { ok: true, json: async () => ({ currency: 'EUR' }) } });
  assert.equal(result.storage.has('gk_currency'), false);
  assert.equal(result.document.priceEl.textContent, 'EUR\u00a04,900');
  count('the old automatic storage key is removed and ignored');
}

{
  const result = await browser({ reply: 'pending', clickDuringFetch(document) { document.querySelectorAll('.gk-currency-btn').find(button => button.dataset.currency === 'CHF').click(); } });
  assert.equal(result.storage.get('gk_currency_choice'), 'CHF');
  assert.equal(result.document.priceEl.textContent, 'CHF\u00a04’900');
  count('a click remains authoritative while automatic detection is pending');
}

{
  const result = await browser({ reply: 'pending', storageFails: true, clickDuringFetch(document) { document.querySelectorAll('.gk-currency-btn').find(button => button.dataset.currency === 'CHF').click(); } });
  assert.equal(result.storage.get('gk_currency_choice'), undefined);
  assert.equal(result.document.priceEl.textContent, 'CHF\u00a04’900');
  count('a pending response cannot override a click when storage is unavailable');
}

{
  const result = await browser({ price: false, reply: { ok: true, json: async () => ({ currency: 'EUR' }) } });
  assert.equal(result.requests, 0);
  count('pages without prices do not request a currency');
}

console.log(`Currency checks passed: ${passed}`);
