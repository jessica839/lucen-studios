import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../i18n.js', import.meta.url), 'utf8');
const consentSource = fs.readFileSync(new URL('../cookie-consent.js', import.meta.url), 'utf8');

function run({ staticLang = null, saved = null, browser = 'en-US', pathname = '/', withMenu = false } = {}) {
  const listeners = {};
  const writes = [];
  const events = [];
  const local = new Map(saved ? [['gk_lang', saved]] : []);
  const elements = [];
  const buttons = [];
  const links = [];
  const switchers = [{ hidden: false, style: {} }];
  const observers = [];
  let menuOpen = false;
  const menuLink = element({ href: '#section' });
  const menu = {
    ...element({}), id: '', listeners: {},
    classList: { contains: () => menuOpen, add() { menuOpen = true; }, remove() { menuOpen = false; } },
    addEventListener(name, fn) { this.listeners[name] = fn; },
    querySelector() { return menuLink; },
    querySelectorAll() { return [menuLink]; },
    contains(el) { return el === menuLink; },
  };
  const hamburger = element({});
  const hamburgerClasses = new Set();
  hamburger.classList = { contains: name => hamburgerClasses.has(name), add: name => hamburgerClasses.add(name), remove: name => hamburgerClasses.delete(name) };
  const nav = { ...element({}), contains: el => el === hamburger };
  const main = { ...element({}), contains: () => false };
  const document = {
    body: { children: [nav, menu, main] },
    activeElement: null,
    documentElement: { dataset: staticLang ? { staticLang } : {}, lang: staticLang || 'en' },
    addEventListener(name, fn) { listeners[name] = fn; },
    querySelector(selector) { return withMenu ? (selector === '.mobile-menu' ? menu : selector === '.nav-hamburger' ? hamburger : null) : null; },
    querySelectorAll(selector) {
      if (selector.startsWith('link')) return links;
      if (selector === '.lang-switcher, .gk-lang-switcher, .mobile-lang') return switchers;
      if (selector.startsWith('[data-i18n')) return elements.filter(el => Object.hasOwn(el.attrs, selector.slice(1, -1)));
      return buttons;
    },
  };
  for (const el of [menuLink, hamburger]) {
    el.focus = () => { document.activeElement = el; };
    el.getClientRects = () => [{}];
    el.closest = selector => selector === 'a' && el === menuLink ? menuLink : null;
  }
  const context = vm.createContext({
    document,
    URL,
    MutationObserver: class { constructor(fn) { observers.push(fn); } observe() {} },
    window: { location: { pathname, set href(value) { events.push(['navigate', value]); writes.push(value); }, get href() { return writes.at(-1) || "https://lucen-studios-preview-jessica-8829s-projects.vercel.app" + pathname; } } },
    navigator: { language: browser },
    localStorage: { getItem: key => local.get(key) ?? null, setItem: (key, value) => { events.push(['store', key, value]); local.set(key, value); } },
    console,
  });
  vm.runInContext(source, context);
  return { context, document, listeners, local, writes, events, elements, buttons, links, switchers, hamburger, setMenuOpen(value) { menuOpen = value; observers.forEach(fn => fn()); } };
}

function element(attrs, content = 'server text') {
  return { attrs, innerHTML: content, placeholder: 'server placeholder', getAttribute(name) { return this.attrs[name] ?? null; }, setAttribute(name, value) { this.attrs[name] = value; }, hasAttribute(name) { return Object.hasOwn(this.attrs, name); }, removeAttribute(name) { delete this.attrs[name]; } };
}
function button(lang) {
  const result = { dataset: { lang }, active: false, listeners: {}, addEventListener(name, fn) { this.listeners[name] = fn; } };
  result.classList = { toggle(name, active) { assert.equal(name, 'active'); result.active = active; } };
  return result;
}

/* Consent is deliberately checked from the browser source as well as through
 * the page checks: this catches a regression even when no browser is present
 * in CI. Advertising consent must never follow the analytics choice. */
function checkConsentSource(text) {
  assert.match(text, /ad_storage\s*:\s*['"]denied['"]/,
    'Consent updates must keep advertising storage denied');
  assert.match(text, /analytics_storage\s*:\s*storage/,
    'Analytics storage must continue to follow the explicit analytics choice');
  assert.doesNotMatch(text, /ad_storage\s*:\s*adStorage\b/,
    'Consent updates must not pass a caller-controlled advertising value');
  assert.doesNotMatch(text, /updateGtag\(\s*['"]granted['"]\s*,\s*['"]granted['"]\s*\)/,
    'Accepting cookies must not grant advertising storage');
}
checkConsentSource(consentSource);
assert.throws(() => checkConsentSource(consentSource.replace(/ad_storage:\s*['"]denied['"]/, "ad_storage: 'granted'")),
  'The checker must reject the old advertising-granted behavior');

// Static pages select their server language synchronously, so dynamic callers can translate before DOM ready.
{
  const runState = run({ staticLang: 'de', saved: 'fr', browser: 'fr-CH' });
  assert.equal(vm.runInContext('currentLang', runState.context), 'de');
  assert.equal(vm.runInContext("t('nav_home')", runState.context), 'Startseite');
  runState.elements.push(element({ 'data-i18n': 'nav_home' }), element({ 'data-i18n': 'aria.open_menu', 'data-i18n-attr': 'aria-label', 'aria-label': 'server aria' }, '<span></span>'), element({ 'data-i18n-ph': 'ph.firstname' }));
  runState.buttons.push(button('de'), button('fr'));
  const before = JSON.stringify(runState.elements);
  runState.listeners.DOMContentLoaded();
  assert.equal(JSON.stringify(runState.elements), before, 'Static content, attributes and placeholders must remain untouched');
  assert.equal(runState.document.documentElement.lang, 'de');
  assert.equal(runState.buttons[0].active, true);
  assert.equal(runState.buttons[1].active, false);
  assert.deepEqual(runState.events, [], 'Static initialization must not run applyTranslations or overwrite preferences');
}

// Static language switching persists first and follows the matching hreflang URL.
{
  const runState = run({ staticLang: 'fr' });
  assert.equal(vm.runInContext('currentLang', runState.context), 'fr');
  assert.equal(vm.runInContext("t('nav_home')", runState.context), 'Accueil');
  runState.links.push({ getAttribute: name => name === 'hreflang' ? 'de' : null, href: 'https://www.gamperklimmek.com/de/calculator' });
  runState.buttons.push(button('de'));
  runState.listeners.DOMContentLoaded();
  runState.buttons[0].listeners.click();
  assert.equal(runState.local.get('gk_lang'), 'de');
  assert.equal(runState.writes.at(-1), '/de/calculator');
  assert.deepEqual(runState.events, [['store', 'gk_lang', 'de'], ['navigate', '/de/calculator']]);
}

// Missing alternates use the previous in-place fallback; unsupported languages do nothing.
{
  const state = run({ staticLang: 'de' });
  state.elements.push(element({ 'data-i18n': 'nav_home' }));
  vm.runInContext("switchLang('fr')", state.context);
  assert.equal(state.elements[0].innerHTML, 'Accueil');
  assert.equal(state.document.documentElement.lang, 'fr');
  assert.equal(state.local.get('gk_lang'), 'fr');
  assert.deepEqual(state.writes, []);
  const before = JSON.stringify(state.events);
  vm.runInContext("switchLang('xx')", state.context);
  assert.equal(JSON.stringify(state.events), before);
}

// English URLs stay English even with a German browser and saved French preference.
for (const saved of [null, 'fr']) {
  const state = run({ saved, browser: 'de-CH' });
  state.elements.push(element({ 'data-i18n': 'nav_home' }, 'Home'));
  state.links.push({ getAttribute: () => 'de', href: 'https://www.gamperklimmek.com/de' });
  state.listeners.DOMContentLoaded();
  assert.equal(state.elements[0].innerHTML, 'Home');
  assert.equal(state.document.documentElement.lang, 'en');
  assert.deepEqual(state.events, [], 'Initialization neither navigates nor rewrites preferences');
  vm.runInContext("switchLang('de')", state.context);
  assert.equal(state.elements[0].innerHTML, 'Home');
  assert.equal(state.writes.at(-1), '/de', 'English-page alternates use a path on the current origin');
}
for (const pathname of ['/resources', '/resources.html']) {
  const state = run({ pathname });
  state.listeners.DOMContentLoaded();
  assert.equal(state.switchers[0].hidden, true, pathname);
  assert.equal(state.switchers[0].style.display, 'none', pathname);
}
for (const pathname of ['/', '/calculator', '/legal', '/operators']) {
  const state = run({ pathname });
  state.listeners.DOMContentLoaded();
  assert.equal(state.switchers[0].hidden, false, `${pathname} keeps its language controls`);
}
for (const lang of ['en', 'de', 'fr', 'es', 'it']) {
  const state = run({ staticLang: ['en', 'de', 'fr'].includes(lang) ? lang : 'en' });
  const value = vm.runInContext(`translations[${JSON.stringify(lang)}]['work.p1.desc']`, state.context);
  assert.match(value, /href="\/ai"/, `${lang}: old work link points to AI`);
  assert.doesNotMatch(value, /\/businesses/, `${lang}: no old business link`);
}
for (const lang of ['es', 'it', 'xx']) {
  const state = run();
  vm.runInContext(`switchLang('${lang}')`, state.context);
  assert.deepEqual(state.events, []);
}

{
  const state = run({ withMenu: true });
  state.listeners.DOMContentLoaded();
  assert.equal(state.hamburger.attrs['aria-controls'], 'mobileMenu');
  assert.equal(state.hamburger.attrs['aria-expanded'], 'false');
  state.setMenuOpen(true);
  assert.equal(state.hamburger.attrs['aria-expanded'], 'true');
  state.setMenuOpen(false);
  assert.equal(state.hamburger.attrs['aria-expanded'], 'false');
  state.setMenuOpen(true);
  state.listeners.keydown({ key: 'Escape', preventDefault() {} });
  assert.equal(state.document.querySelector('.mobile-menu').classList.contains('open'), false, 'Escape closes an open menu');
}

console.log('i18n runtime checks passed: static content, alternate navigation, EN stability, retained-page controls, AI work links, advertising consent storage');

// Execute the site's interaction code with measured rectangles and changed-only
// observer batches. No DOM library or network is needed for these regressions.
function runSite({ scenes = false, legacyMql = false, source } = {}) {
  const listeners = {}, windowListeners = {}, observers = [], mutations = [], scrolls = [], requests = [], tracked = [];
  const ids = new Map();
  let document;
  class Node {
    constructor(id, top = 1000, bottom = top + 48) {
      this.id = id; this.attrs = {}; this.listeners = {}; this.children = []; this.value = ''; this.checked = false; this.hidden = false;
      this.rect = { top, bottom, left: 0, right: 390 };
      const classes = new Set();
      this.classList = { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name), toggle(name, enabled) { enabled ? classes.add(name) : classes.delete(name); } };
      if (id) ids.set(id, this);
    }
    setAttribute(name, value) { this.attrs[name] = value; }
    removeAttribute(name) { delete this.attrs[name]; }
    getAttribute(name) { return this.attrs[name] ?? null; }
    getBoundingClientRect() { return this.rect; }
    getClientRects() { return [this.rect]; }
    addEventListener(name, fn) { this.listeners[name] = fn; }
    contains(node) { return node === this || this.children.some(child => child.contains(node)); }
    focus() { document.activeElement = this; }
    closest(selector) { return selector === 'fieldset' ? this.fieldset : selector === 'a[href]' ? this.link : selector === '.site-build, .site-xolo' ? (this.build ?? this.xolo) : selector === '.site-build' ? this.build : selector === '.site-xolo' ? this.xolo : null; }
    matches(selector) { return selector === ':focus-visible' && Boolean(this.focusVisible); }
    querySelector(selector) { return selector === 'legend' ? this.legend : null; }
  }
  const hero = new Node('hero-button', -100, -52), first = new Node('first-booking'), second = new Node('second-booking'), closeButton = new Node('close-booking', 2100);
  const close = new Node('close', 2000, 2500), bar = new Node('bar', 700, 800), main = new Node('main');
  const booking = [hero, first, second, closeButton];
  main.querySelectorAll = () => booking;
  const details = new Node('payment'); details.tagName = 'DETAILS';
  const form = new Node('case-study-form'), submit = new Node('submit'), fieldset = new Node('fieldset'), contact = new Node('caseform-contact'), fallback = new Node('caseform-fallback');
  let enabledAfterHandler = true;
  const cases = [1, 2, 3].map(i => {
    const input = new Node(`cs${i}`); let disabled = true;
    input.value = `cs${i}`; input.fieldset = fieldset;
    Object.defineProperty(input, 'disabled', { get: () => disabled, set: value => { if (value === false) enabledAfterHandler &&= Boolean(form.listeners.submit); disabled = value; } });
    return input;
  });
  contact.hidden = true; fallback.hidden = false; submit.attrs.disabled = '';
  const firstName = new Node('caseform-first'), email = new Node('caseform-email'), company = new Node('company'), website = new Node('website');
  for (const id of ['caseform-cases-error','caseform-first-error','caseform-email-error','caseform-server-error','caseform-sending','caseform-done']) new Node(id);
  ids.get('caseform-cases-error').parentElement = fieldset;
  form.elements = { firstName, email, company, website };
  form.querySelector = () => submit;
  form.querySelectorAll = () => cases;
  form.replaceWith = replacement => { form.replacement = replacement; };
  document = {
    activeElement: submit,
    body: { classList: { add() {} }, children: [], style: {} },
    documentElement: { classList: { contains: name => scenes && name === 'scenes', toggle() {}, add() {}, remove() {} } },
    querySelector: selector => ({ '.site-bar': bar, '.site-hero .site-button': hero, '.site-close': close, main }[selector] ?? null),
    querySelectorAll: () => [],
    getElementById: id => ids.get(id) ?? null,
    addEventListener: (name, fn) => { listeners[name] = fn; }
  };
  class IntersectionObserver { constructor(fn) { observers.push(fn); } observe() {} }
  const window = {
    innerWidth: 390, innerHeight: 800, location: new URL('https://www.gamperklimmek.com/websites#payment'), IntersectionObserver,
    matchMedia: query => legacyMql ? ({ matches: query.includes('max-width'), addListener(fn) { this.change = fn; } }) : ({ matches: query.includes('max-width'), addEventListener() {} }),
    addEventListener: (name, fn) => { windowListeners[name] = fn; },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    scrollBy: (...args) => scrolls.push(args), scrollTo: (...args) => scrolls.push(args)
  };
  vm.runInNewContext(source ?? fs.readFileSync(new URL('../site.js', import.meta.url), 'utf8'), {
    document, window, URL, Element: Node, IntersectionObserver,
    MutationObserver: class { constructor(fn) { mutations.push(fn); } observe() {} },
    requestAnimationFrame: fn => fn(), matchMedia: window.matchMedia, CSS: { supports: () => false }, innerHeight: window.innerHeight,
    addEventListener: window.addEventListener,
    fetch: (url, options) => new Promise(resolve => requests.push({ url, options, resolve })),
    GK_event: (...args) => tracked.push(args)
  });
  return { document, window, listeners, windowListeners, observers, mutations, scrolls, requests, tracked, ids, Node, hero, first, second, closeButton, close, bar, details, form, submit, fieldset, cases, contact, fallback, firstName, email, enabledAfterHandler };
}
{
  const state = runSite();
  const { details, listeners, windowListeners, window, bar, first, second, observers, close } = state;
  assert.equal(details.open, true, 'Fragment opens its details on load');
  details.open = false; windowListeners.hashchange(); assert.equal(details.open, true, 'Hash change reopens details');
  const link = new state.Node(); link.href = window.location.href; link.link = link;
  for (let i = 0; i < 2; i++) { details.open = false; listeners.click({ target: link }); assert.equal(details.open, true, 'Repeated same-hash click reopens details'); }
  assert.equal(bar.inert, false, 'Fragment entry after hero can show phone bar immediately');
  observers[0]([{ target: first, isIntersecting: true }]); assert.equal(bar.inert, true, 'Visible package booking hides bar');
  observers[0]([{ target: second, isIntersecting: true }]);
  observers[0]([{ target: first, isIntersecting: false }]); assert.equal(bar.inert, true, 'Changed-only observer batch preserves other visible booking');
  observers[0]([{ target: second, isIntersecting: false }]); assert.equal(bar.inert, false, 'Bar returns after all booking buttons leave');
  close.rect = { ...close.rect, top: -500, bottom: 500 }; windowListeners.scroll(); assert.equal(bar.inert, true, 'Bar cannot cover footer');
  close.rect = { ...close.rect, top: 2000, bottom: 2500 }; windowListeners.scroll(); assert.equal(bar.inert, false, 'Scrolling back above close restores eligible bar');
  state.hero.rect = { ...state.hero.rect, top: 100, bottom: 148 }; windowListeners.scroll(); assert.equal(bar.inert, true, 'Returning above hero hides bar');
  state.hero.rect = { ...state.hero.rect, top: -100, bottom: -52 }; windowListeners.scroll();
  const banner = new state.Node('gk-cb', 600, 800); banner.classList.add('gk-cb--visible'); state.mutations[0](); assert.equal(bar.inert, true, 'Cookie banner hides phone bar');
  const target = new state.Node('target', 590, 670); listeners.focusin({ target });
  assert.equal(state.scrolls.length, 0, 'Pointer focus never scrolls between press and release');
  target.focusVisible = true; listeners.focusin({ target });
  assert.equal(state.scrolls.at(-1)[0].top, 86, 'Focus scroll uses actual overlap plus 16px');
  assert.equal(state.scrolls.at(-1)[0].behavior, 'instant', 'Focus correction never animates');
  banner.children.push(target); const before = state.scrolls.length; listeners.focusin({ target }); assert.equal(state.scrolls.length, before, 'Focus inside overlay does not scroll');
  target.rect = { ...target.rect, top: 730, bottom: 770 }; bar.classList.toggle('site-bar-visible', true);
  listeners.focusin({ target }); assert.equal(state.scrolls.length, before, 'Banner focus never scrolls against a phone bar awaiting its mutation callback');
  state.ids.delete('gk-cb'); state.mutations[0]();
  target.rect = { ...target.rect, top: 690, bottom: 760 }; listeners.focusin({ target }); assert.equal(state.scrolls.at(-1)[0].top, 76, 'Phone bar focus overlap is measured independently');
}
{
  const state = runSite(), event = { preventDefault() {} };
  const { form, cases, fieldset, firstName, email, submit, ids, requests } = state;
  assert.equal(state.contact.hidden, false, 'The contact fields are only revealed after the submit handler is installed');
  assert.equal(state.fallback.hidden, true, 'The no-script email fallback is hidden only after enhancement');
  assert.ok(cases.every(input => input.disabled === false), 'The script enables case checkboxes after it owns submission');
  assert.equal(state.enabledAfterHandler, true, 'Checkboxes cannot be enabled before submit prevention is installed');
  await form.listeners.submit(event);
  for (const input of [fieldset, ...cases]) {
    assert.equal(input.attrs['aria-invalid'], 'true', 'Checkbox group and every checkbox report invalid');
    assert.equal(input.attrs['aria-describedby'], 'caseform-cases-error', 'Checkbox group and every checkbox describe the visible error');
  }
  cases[1].checked = true; cases[1].listeners.change();
  firstName.value = 'Ada'; firstName.listeners.input();
  email.value = 'ada@example.com'; email.listeners.input();
  for (const input of [fieldset, ...cases, firstName, email]) for (const attribute of ['aria-invalid', 'aria-describedby']) assert.equal(input.attrs[attribute], undefined, 'Valid fields remove error attributes immediately');
  assert.equal(ids.get('caseform-cases-error').hidden, true, 'Selection error clears immediately');
  submit.focus(); const pending = form.listeners.submit(event);
  assert.equal(submit.attrs['aria-disabled'], 'true', 'Pending submit uses aria-disabled');
  assert.equal(submit.attrs.disabled, undefined, 'Pending submit remains focusable');
  assert.equal(ids.get('caseform-sending').hidden, false, 'Sending status is shown');
  await form.listeners.submit(event); assert.equal(requests.length, 1, 'Double submit guard prevents duplicate requests');
  requests[0].resolve({ ok: false }); await pending;
  assert.equal(state.document.activeElement, submit, 'Server failure retains button focus');
  assert.equal(ids.get('caseform-server-error').hidden, false, 'Server failure exposes alert');
  assert.equal(submit.attrs['aria-disabled'], undefined, 'Server failure allows retry');
  const retry = form.listeners.submit(event); requests[1].resolve({ ok: true }); await retry;
  assert.equal(state.document.activeElement, ids.get('caseform-done'), 'Success focuses confirmation');
}
{
  const state = runSite();
  Object.defineProperty(state.cases[0], 'checked', { get() { throw new Error('field access failed'); } });
  const event = { prevented: false, preventDefault() { this.prevented = true; } };
  await assert.rejects(state.form.listeners.submit(event), /field access failed/);
  assert.equal(event.prevented, true, 'Submission is prevented before any field access can fail');
}
{
  const state = runSite({ scenes: true }), build = new state.Node('build', 0, 2800), link = new state.Node('build-link');
  link.build = build; link.focusVisible = true; link.matches = selector => selector === ':focus-visible' && link.focusVisible;
  state.window.scrollY = 400; state.listeners.focusin({ target: link });
  assert.equal(state.scrolls.at(-1)[0].top, 2400, 'Keyboard focus reaches the end of a build scene');
  const before = state.scrolls.length; link.focusVisible = false; state.listeners.focusin({ target: link });
  assert.equal(state.scrolls.length, before, 'A mouse click does not force the build scene to its end');
  const xolo = new state.Node('xolo', 0, 2800), xoloLink = new state.Node('xolo-link');
  xoloLink.xolo = xolo; xoloLink.focusVisible = true;
  state.listeners.focusin({ target: xoloLink });
  assert.equal(state.scrolls.at(-1)[0].top, 2400, 'Keyboard focus reaches the end of the XOLO scene');
  const xoloBefore = state.scrolls.length; xoloLink.focusVisible = false; state.listeners.focusin({ target: xoloLink });
  assert.equal(state.scrolls.length, xoloBefore, 'A tap on the XOLO caption does not force scrolling');
}
{
  const state = runSite();
  const self = new state.Node('self-check-link'); self.href = 'https://check.gamperklimmek.com/de?utm_content=home-self-check-de'; self.link = self;
  const audit = new state.Node('audit-link'); audit.href = 'https://audit.gamperklimmek.com/de/?utm_content=home-check-de'; audit.link = audit;
  state.listeners.click({ target: self });
  assert.deepEqual(JSON.parse(JSON.stringify(state.tracked)), [['self_check_clicked', { location: 'home-self-check-de' }]], 'Self-check click emits exactly one self_check_clicked event with its utm location');
  state.listeners.click({ target: audit });
  assert.deepEqual(JSON.parse(JSON.stringify(state.tracked)), [
    ['self_check_clicked', { location: 'home-self-check-de' }],
    ['ai_check_clicked', { location: 'home-check-de' }]
  ], 'Website check keeps exactly one ai_check_clicked event with its utm location');
}
function checkSelfCheckTracking(source) {
  const state = runSite({ source });
  const link = new state.Node('self-check-link'); link.href = 'https://check.gamperklimmek.com/?utm_content=home-self-check'; link.link = link;
  state.listeners.click({ target: link });
  assert.deepEqual(JSON.parse(JSON.stringify(state.tracked)), [['self_check_clicked', { location: 'home-self-check' }]], 'Self-check click emits exactly one self_check_clicked event');
}
function checkXoloFocus(source) {
  const state = runSite({ scenes: true, source }), xolo = new state.Node('xolo', 0, 2800), link = new state.Node('xolo-link');
  link.xolo = xolo; link.focusVisible = true; state.window.scrollY = 400;
  state.listeners.focusin({ target: link });
  assert.equal(state.scrolls.length, 1, 'Keyboard focus reaches the end of the XOLO scene');
  assert.equal(state.scrolls.at(-1)[0].top, 2400, 'Keyboard focus reaches the end of the XOLO scene');
  const before = state.scrolls.length; link.focusVisible = false; state.listeners.focusin({ target: link });
  assert.equal(state.scrolls.length, before, 'A tap on the XOLO caption does not force scrolling');
}
function checkFocusModality(source) {
  const state = runSite({ source });
  const target = new state.Node('pointer-target', 690, 760);
  state.listeners.focusin({ target });
  assert.equal(state.scrolls.length, 0, 'Pointer focus must not move the page');
  target.focusVisible = true; state.listeners.focusin({ target });
  assert.equal(state.scrolls.length, 1, 'Keyboard focus must clear the booking bar');
  assert.equal(state.scrolls[0][0].top, 76, 'Keyboard focus uses the actual bar overlap');
  // A tapped text field is focus-visible in the browser as well.
  const field = new state.Node('text-field', 690, 760); field.focusVisible = true;
  state.listeners.focusin({ target: field });
  assert.equal(state.scrolls.length, 2, 'Focus-visible text fields also clear the booking bar');
}
checkFocusModality();
// Exercise the motion IIFE directly, keeping its scroll listener separate from
// the booking-bar listener tested above.
function runMotion({ timelines = false, motion = true, io = true, editTop = 1000, source, missingAnimations = false, throwingAnimations = false, emptyAnimations = false, legacyMql = false, noCss = false, resizeObserver = true, deferredFrames = false } = {}) {
  const siteSource = source ?? fs.readFileSync(new URL('../site.js', import.meta.url), 'utf8');
  const motionSource = siteSource.slice(siteSource.indexOf('// The pen:'));
  const listeners = {}, documentListeners = {}, observers = [], resizeObservers = [], frames = [], scrolls = [], classes = new Set();
  const selection = { anchorNode: null };
  const images = [{ loading: 'lazy' }];
  const media = legacyMql ? { matches: motion, addListener(fn) { this.change = fn; } } : { matches: motion, addEventListener(type, fn) { this.change = fn; } };
  const move = name => ({ animationName: name, currentTime: undefined });
  const pin = { dataset: { scene: 'pin' }, rect: { top: 0, height: 1800, bottom: 1800 }, moves: [move('sc-pin')], collections: 0, getBoundingClientRect() { return this.rect; }, matches: () => false, querySelector: () => ({}), getAnimations() { this.collections++; if (throwingAnimations) throw new Error('animation collection failed'); return emptyAnimations ? [] : this.moves; } };
  Object.defineProperty(pin, 'offsetHeight', { get: () => pin.rect.height });
  if (missingAnimations) delete pin.getAnimations;
  const pass = { dataset: { scene: 'pass' }, rect: { top: 800, height: 800, bottom: 1600 }, moves: [move('sc-pass')], collections: 0, getBoundingClientRect() { return this.rect; }, matches: () => false, querySelector: () => ({}), getAnimations() { this.collections++; return emptyAnimations ? [] : this.moves; } };
  const edit = { rect: { top: editTop }, classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) }, getBoundingClientRect() { return this.rect; } };
  class Observer { constructor(fn) { this.fn = fn; this.unobserved = 0; observers.push(this); } observe() {} unobserve() { this.unobserved++; } }
  const sections = [pin, pass, { id: 'ordinary-section' }];
  const document = {
    addEventListener: (type, fn) => { documentListeners[type] = fn; },
    documentElement: { classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name), add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) } },
    querySelector: selector => selector === '[data-scene]' ? pin : null,
    querySelectorAll: selector => selector === 'main > section' ? sections : selector === '[data-scene]' ? [pin, pass] : selector === '.site-edit' ? [edit] : selector === '.site-build img, .site-xolo img' ? images : []
  };
  const window = io ? { IntersectionObserver: Observer } : {};
  class ResizeObserver {
    constructor(fn) { this.fn = fn; this.targets = []; resizeObservers.push(this); }
    observe(target) { this.targets.push(target); }
  }
  if (resizeObserver) window.ResizeObserver = ResizeObserver;
  const getComputedStyle = node => ({ opacity: node.opacity ?? '1', visibility: 'visible', display: 'block', clipPath: node.clipPath ?? 'none', backgroundSize: node.backgroundSize ?? '100% 100%', getPropertyValue: name => name === '--at' ? node.at ?? '' : '' });
  vm.runInNewContext(motionSource, { window, document, ResizeObserver, IntersectionObserver: io ? Observer : undefined, matchMedia: () => media, ...(noCss ? {} : { CSS: { supports: () => timelines } }), innerHeight: 800, scrollY: 1200,
    getSelection: () => selection, getComputedStyle, scrollTo: options => scrolls.push(options),
    requestAnimationFrame: fn => { if (deferredFrames) { frames.push(fn); return frames.length; } return fn(); },
    addEventListener(type, fn, options) { (listeners[type] ??= []).push({ fn, options }); }
  });
  return { pin, pass, edit, classes, media, listeners, documentListeners, observers, resizeObservers, sections, images, selection, scrolls, frames,
    frame() { const pending = frames.splice(0); pending.forEach(fn => fn()); },
    select(node) { selection.anchorNode = node; documentListeners.selectionchange(); }
  };
}
{
  const state = runMotion();
  assert.ok(state.classes.has('scenes'), 'Fallback scenes are enabled only by site.js');
  assert.equal(state.pin.moves[0].currentTime, 0, 'Pinned scenes start at 0ms');
  state.pass.moves[0].currentTime = undefined; state.pass.rect = { top: 2401, height: 800, bottom: 3201 }; state.listeners.scroll[0].fn();
  assert.equal(state.pass.moves[0].currentTime, undefined, 'Scenes far from the viewport are left alone');
  state.pin.rect = { top: -500, height: 1800, bottom: 1300 }; state.listeners.scroll[0].fn();
  assert.equal(state.pin.moves[0].currentTime, 500, 'Pinned scenes use their sticky travel distance');
  state.pin.rect = { top: -1000, height: 1800, bottom: 800 }; state.listeners.scroll[0].fn();
  assert.equal(state.pin.moves[0].currentTime, 1000, 'Pinned scenes end at 1000ms');
  state.pass.rect = { top: 800, height: 800, bottom: 1600 }; state.listeners.scroll[0].fn();
  assert.equal(state.pass.moves[0].currentTime, 0, 'Passing scenes start at 0ms as they enter the viewport');
  state.pass.rect = { top: 0, height: 800, bottom: 800 }; state.listeners.scroll[0].fn();
  assert.equal(state.pass.moves[0].currentTime, 500, 'Passing scenes use viewport crossing, not pinned travel');
  state.pass.rect = { top: -800, height: 800, bottom: 0 }; state.listeners.scroll[0].fn();
  assert.equal(state.pass.moves[0].currentTime, 1000, 'Passing scenes end at 1000ms');
  assert.ok(state.classes.has('pen-wait'), 'Edits below the fold wait for their observer');
  state.observers.at(-1).fn([{ isIntersecting: true, target: state.edit }]);
  assert.ok(state.classes.has('pen-go') && !state.classes.has('pen-wait') && state.observers.at(-1).unobserved === 1, 'The pen draws once when its edit arrives');
  state.media.matches = false; state.media.change(); assert.ok(!state.classes.has('scenes'), 'Reduced motion removes scenes');
  state.media.matches = true; state.media.change(); assert.ok(state.classes.has('scenes') && state.pin.collections === 2, 'Preference changes collect scenes again');
  state.listeners.resize[0].fn();
  assert.equal(state.pin.collections, 3, 'Resizing collects fallback scene animations again');
}
{
  const native = runMotion({ timelines: true });
  assert.ok(native.classes.has('scenes'), 'Native scroll timelines still enable scenes');
  assert.equal(native.listeners.scroll.length, 1, 'Native timelines add only the one-shot layer-image listener');
  assert.equal(native.listeners.scroll[0].options.once, true, 'The first scroll eagerly loads building layers only once');
  native.listeners.scroll[0].fn(); assert.equal(native.images[0].loading, 'eager', 'The first scroll eagerly loads building layers');
  const reduced = runMotion({ motion: false });
  assert.ok(!reduced.classes.has('scenes') && !reduced.classes.has('pen-wait'), 'Reduced motion leaves the complete page visible');
  const legacy = runMotion({ io: false });
  assert.ok(!legacy.classes.has('scenes') && !legacy.classes.has('pen-wait'), 'Without IntersectionObserver nothing is hidden');
  const firstScreen = runMotion({ editTop: 100 });
  assert.ok(firstScreen.classes.has('pen-go') && !firstScreen.classes.has('pen-wait'), 'An edit in the first screen draws immediately');
  for (const state of [runMotion({ missingAnimations: true }), runMotion({ throwingAnimations: true }), runMotion({ emptyAnimations: true })]) {
    assert.ok(!state.classes.has('scenes') && state.classes.has('pen-wait'), 'A scene collection failure leaves the complete page visible while keeping the pen usable');
  }
  const legacyMql = runMotion({ legacyMql: true }); legacyMql.media.matches = false; legacyMql.media.change();
  assert.ok(!legacyMql.classes.has('scenes'), 'Legacy MediaQueryList listeners update scene availability');
  assert.ok(runMotion({ noCss: true }).classes.has('scenes'), 'Missing CSS.supports safely selects the JS scene fallback');
  assert.ok(runSite({ legacyMql: true }).form.listeners.submit, 'Legacy MediaQueryList listeners keep site interactions running');
}
// Search selections have a new anchor; dragging an existing selection does not.
function checkFoundSelection(source, timelines = false) {
  const state = runMotion({ source, timelines, deferredFrames: true });
  state.pin.rect = { top: -300, height: 1800, bottom: 1500 };
  function anchor({ visible = false, written = '100% 100%', at = '.6', top = 100, bottom = 148, insertion = false } = {}) {
    const step = {
      at, opacity: visible ? '1' : '0', backgroundSize: written,
      parentElement: null,
      closest: selector => selector === '[data-scene="pin"]' ? state.pin : selector === 'ins' && insertion ? step : null,
      getBoundingClientRect: () => ({ top, bottom }),
      checkVisibility: () => visible
    };
    return { parentElement: step };
  }
  const hidden = anchor(); state.select(hidden);
  assert.equal(state.scrolls.length, 0, 'Search waits for the browser scroll before inspecting the step');
  state.frame(); assert.equal(state.scrolls.length, 0, 'Search waits two animation frames');
  state.frame();
  assert.equal(state.scrolls.length, 1, 'Hidden selection scrolls once');
  assert.equal(state.scrolls[0].top, 1500, 'Search uses scene top + scrollY + --at times sticky travel');
  assert.equal(state.scrolls[0].behavior, 'instant', 'Search correction never animates');
  state.select(hidden); state.frame(); state.frame();
  assert.equal(state.scrolls.length, 1, 'The same anchor never scrolls again while a selection grows');
  const partial = anchor({ visible: true, written: '40% 100%', insertion: true });
  state.select(partial); state.frame(); state.frame();
  assert.equal(state.scrolls.length, 2, 'A visible insertion at 40% scrolls to the fully written position');
  state.select(partial); state.frame(); state.frame();
  assert.equal(state.scrolls.length, 2, 'A repeated partial-insertion anchor never scrolls twice');
  for (const written of ['100% 100%', 'calc(100% + 2em) 100%']) {
    state.select(anchor({ visible: true, insertion: true, written })); state.frame(); state.frame();
    assert.equal(state.scrolls.length, 2, 'A visible fully written selection leaves the page still');
  }
  for (const bounds of [{ top: -100, bottom: -10 }, { top: 900, bottom: 948 }]) {
    state.select(anchor({ visible: true, ...bounds })); state.frame(); state.frame();
  }
  assert.equal(state.scrolls.length, 4, 'Off-screen written selections above and below the viewport are revealed');
  state.select(anchor({ at: '' })); state.frame(); state.frame();
  assert.equal(state.scrolls.length, 4, 'No --at means no selection correction');
  state.select(anchor({ at: '0' })); state.frame(); state.frame();
  assert.equal(state.scrolls.length, 5, 'Zero is a valid --at position');
  assert.equal(state.scrolls.at(-1).top, 900, 'Zero --at reaches the start of the scene');
  const legacyHidden = anchor({ visible: true });
  delete legacyHidden.parentElement.checkVisibility;
  legacyHidden.parentElement.parentElement = { opacity: '0', parentElement: null };
  state.select(legacyHidden); state.frame(); state.frame();
  assert.equal(state.scrolls.length, 6, 'Without checkVisibility, a transparent ancestor still reveals a found sentence');
  const legacyVisible = anchor({ visible: true }); delete legacyVisible.parentElement.checkVisibility;
  state.select(legacyVisible); state.frame(); state.frame();
  assert.equal(state.scrolls.length, 6, 'Without checkVisibility, visible written text stays still');
  state.classes.delete('scenes'); state.select(anchor()); state.frame(); state.frame();
  assert.equal(state.scrolls.length, 6, 'The ordinary page never scrolls for a selection');
  state.classes.add('scenes'); state.select(hidden); state.frame(); state.frame();
  assert.equal(state.scrolls.length, 7, 'Returning to a different hidden anchor can reveal it again');
  state.select(null); state.frame(); state.frame();
  assert.equal(state.scrolls.length, 7, 'Clearing a selection never moves the page');
  state.select(hidden); state.frame(); state.frame();
  assert.equal(state.scrolls.length, 8, 'Clearing the selection resets its anchor for a later search');
}
checkFoundSelection();
checkFoundSelection(undefined, true);
// A selected sentence can be geometrically present while one of its scene
// wrappers is still clipped or only partly opaque.  The walk stops at the
// scene: page wrappers must not influence a scene's readable position.
function checkFoundVisibility(source, timelines = false) {
  const state = runMotion({ source, timelines, deferredFrames: true });
  state.pin.rect = { top: -300, height: 1800, bottom: 1500 };
  function anchor({ ancestors = [], outside = null } = {}) {
    const step = {
      at: '.6', opacity: '1', backgroundSize: '100% 100%', parentElement: null,
      closest: selector => selector === '[data-scene="pin"]' ? state.pin : null,
      getBoundingClientRect: () => ({ top: 100, bottom: 148 }),
      checkVisibility: () => true
    };
    let child = step;
    for (const properties of ancestors) {
      const wrapper = { ...properties, parentElement: null };
      child.parentElement = wrapper;
      child = wrapper;
    }
    child.parentElement = state.pin;
    state.pin.parentElement = outside ? { ...outside, parentElement: null } : null;
    return { parentElement: step };
  }
  function select(node) { state.select(node); state.frame(); state.frame(); }

  const clipped = anchor({ ancestors: [{ clipPath: 'inset(1px)' }] });
  select(clipped);
  assert.equal(state.scrolls.length, 1, 'A selection under a clipped scene ancestor scrolls to its readable position');
  assert.equal(state.scrolls[0].top, 1500, 'Clipped selections use the computed --at position');
  select(clipped);
  assert.equal(state.scrolls.length, 1, 'A clipped selection scrolls only once while its anchor is unchanged');
  for (const clipPath of ['inset(0)', 'none', 'inset(-1px)']) {
    select(anchor({ ancestors: [{ clipPath }] }));
    assert.equal(state.scrolls.length, 1, `${clipPath} does not hide an otherwise readable selection`);
  }
  select(anchor({ outside: { clipPath: 'inset(2px)' } }));
  assert.equal(state.scrolls.length, 1, 'A clip outside the scene does not change its readable position');
  select(anchor({ ancestors: [{ opacity: '.5' }] }));
  assert.equal(state.scrolls.length, 2, 'An ancestor at opacity .5 reveals a found sentence');
  select(anchor({ ancestors: [{ opacity: '1' }] }));
  assert.equal(state.scrolls.length, 2, 'An ancestor at opacity 1 leaves readable text still');
  select(anchor({ ancestors: [{ opacity: '.94' }, { opacity: '.94' }] }));
  assert.equal(state.scrolls.length, 3, 'Ancestor opacities multiply before deciding that text is readable');
}
checkFoundVisibility();
checkFoundVisibility(undefined, true);

function checkPrintScenes(source, timelines = false) {
  const state = runMotion({ source, timelines });
  assert.ok(state.classes.has('scenes'), 'Scenes begin enabled when motion and height allow them');
  assert.ok(state.listeners.beforeprint?.[0], 'beforeprint turns scenes off for paper');
  assert.ok(state.listeners.afterprint?.[0], 'afterprint restores allowed scenes');
  state.listeners.beforeprint[0].fn();
  assert.ok(!state.classes.has('scenes'), 'beforeprint removes scenes so paper contains the still page');
  state.listeners.resize?.[0]?.fn();
  assert.ok(!state.classes.has('scenes'), 'A resize during printing cannot restore scenes');
  state.media.matches = false; state.media.change();
  assert.ok(!state.classes.has('scenes'), 'A media change to reduced motion during printing cannot restore scenes');
  state.media.matches = true; state.media.change();
  assert.ok(!state.classes.has('scenes'), 'A media change back to allowed motion during printing cannot restore scenes');
  state.listeners.afterprint[0].fn();
  assert.ok(state.classes.has('scenes'), 'afterprint restores scenes when motion and height allow them');

  const restricted = runMotion({ source, timelines });
  assert.ok(restricted.listeners.beforeprint?.[0], 'beforeprint turns restricted scenes off for paper');
  assert.ok(restricted.listeners.afterprint?.[0], 'afterprint rechecks the restricted scene condition');
  restricted.listeners.beforeprint[0].fn();
  restricted.media.matches = false; restricted.media.change();
  restricted.listeners.afterprint[0].fn();
  assert.ok(!restricted.classes.has('scenes'), 'afterprint leaves scenes off when motion or height no longer allows them');
}
checkPrintScenes();
checkPrintScenes(undefined, true);
function checkSectionResize(source) {
  const state = runMotion({ source });
  assert.equal(state.resizeObservers.length, 1, 'Fallback scenes install a section ResizeObserver');
  assert.deepEqual(state.resizeObservers[0].targets, state.sections, 'Every main section is observed, including sections without scenes');
  state.pin.rect = { top: -250, height: 1800, bottom: 1550 };
  state.resizeObservers[0].fn([{ target: state.sections[2] }]);
  assert.equal(state.pin.moves[0].currentTime, 250, 'A late section resize refreshes currentTime without a scroll event');
}
checkSectionResize();
assert.equal(runMotion({ timelines: true }).resizeObservers.length, 0, 'Native timelines never construct a ResizeObserver');
assert.ok(runMotion({ resizeObserver: false }).classes.has('scenes'), 'Fallback scenes remain usable without ResizeObserver');
console.log('Site interaction runtime checks passed: self-check/audit tracking, XOLO keyboard reveal, fragments, phone bar, form enhancement, pen, scenes, search anchors and section resize');

function runConsent(saved = null, { loading = false, refuseWrites = false, refuseStorage = false, throwStorage = false, name = '', source = consentSource } = {}) {
  const timers = new Map(), events = [], listeners = {}, storage = new Map(saved ? [['gk_cookie_consent', saved]] : []);
  let reloads = 0;
  let timerId = 0, document;
  class Node {
    constructor(tag = 'div') { this.tagName = tag.toUpperCase(); this.children = []; this.attrs = {}; this.style = {}; this.listeners = {}; this.classList = { add() {} }; }
    get isConnected() { return this === document.body || this === document.head || Boolean(this.parentNode?.isConnected); }
    appendChild(node) { this.children.push(node); node.parentNode = this; return node; }
    removeChild(node) { this.children = this.children.filter(child => child !== node); node.parentNode = null; }
    setAttribute(key, value) { this.attrs[key] = value; }
    getAttribute(key) { return this.attrs[key] ?? null; }
    addEventListener(type, fn) { this.listeners[type] = fn; }
    focus() { document.activeElement = this; }
    closest(selector) { return selector === '.gk-consent-gate' ? (this === gate ? this : this.parentNode?.closest(selector)) : null; }
    querySelector(selector) { return this.children.find(child => selector === 'iframe' ? child.tagName === 'IFRAME' : selector === '.gk-cp' ? child.placeholder : false) ?? null; }
    set innerHTML(value) {
      this.children.forEach(child => { child.parentNode = null; }); this.children = [];
      if (value.includes('id="gk-cb-accept"')) for (const id of ['gk-cb-accept','gk-cb-decline']) { const button = new Node('button'); button.id = id; this.appendChild(button); }
      if (value.includes('class="gk-cp"')) { const placeholder = new Node(); placeholder.placeholder = true; const button = new Node('button'); placeholder.appendChild(button); this.appendChild(placeholder); }
    }
  }
  const head = new Node('head'), body = new Node('body'), main = new Node('main'), gate = new Node(), footerButton = new Node('button'), gates = [gate];
  body.appendChild(main); main.appendChild(gate); body.appendChild(footerButton);
  gate.attrs = { 'data-consent-src': 'https://example.test/form', 'data-consent-title': 'Newsletter' };
  const descendants = node => [node, ...node.children.flatMap(descendants)];
  document = {
    head, body, activeElement: footerButton, documentElement: { lang: 'en' }, readyState: loading ? 'loading' : 'complete',
    createElement: tag => new Node(tag),
    getElementById: id => [...descendants(head), ...descendants(body)].find(node => node.id === id) ?? null,
    querySelector: selector => selector === 'main' ? main : null,
    querySelectorAll: selector => selector === '.gk-consent-gate' ? gates : [],
    addEventListener: (type, fn) => { (listeners[`document:${type}`] ??= []).push(fn); }
  };
  const window = {
    name, gtag: (...args) => events.push(args), location: { reload: () => { reloads++; } },
    addEventListener: (type, fn) => { listeners[type] = fn; }
  };
  const storageApi = {
    getItem: key => { if (throwStorage) throw new Error('storage blocked'); return storage.get(key) ?? null; },
    setItem: (key, value) => { if (throwStorage) throw new Error('storage blocked'); if (!refuseWrites && !refuseStorage) storage.set(key, value); },
    removeItem: key => { if (throwStorage) throw new Error('storage blocked'); if (!refuseStorage) storage.delete(key); }
  };
  vm.runInNewContext(source, {
    document, window, Date, requestAnimationFrame: fn => fn(),
    setTimeout: fn => { timers.set(++timerId, fn); return timerId; }, clearTimeout: id => timers.delete(id),
    localStorage: storageApi
  });
  return { document, window, events, main, gate, gates, Node, footerButton, timers, storage, listeners, get reloads() { return reloads; },
    choose: choice => document.getElementById(`gk-cb-${choice}`).listeners.click(),
    flush: () => { for (const [id, fn] of [...timers]) { timers.delete(id); fn(); } }
  };
}
{
  const state = runConsent();
  assert.equal(state.document.activeElement, state.footerButton, 'Page-load cookie banner does not steal focus');
  state.choose('decline'); state.flush();
  assert.equal(state.document.activeElement, state.footerButton, 'Page-load cookie choice does not move focus');
  const opener = state.gate.children[0].children[0];
  state.window.GK_openCookieSettings(opener);
  assert.equal(state.document.activeElement.id, 'gk-cb-accept', 'Gate button focuses first banner button');
  state.choose('accept'); state.flush();
  assert.equal(state.document.activeElement, state.gate, 'Accepted form replaces opener and focuses its container');
  assert.equal(state.gate.attrs.tabindex, '-1', 'Replaced gate container is programmatically focusable');
  const consentEvents = state.events.filter(event => event[0] === 'consent');
  assert.deepEqual(consentEvents.map(event => event[2].analytics_storage), ['denied', 'granted'], 'Analytics choice is preserved');
  assert.ok(consentEvents.every(event => event[2].ad_storage === 'denied'), 'Advertising is denied after decline and acceptance');
}
{
  const state = runConsent();
  const opener = state.gate.children[0].children[0];
  state.window.GK_openCookieSettings(opener);
  assert.equal(state.document.activeElement.id, 'gk-cb-accept', 'Already-open banner still takes requested focus');
  state.choose('decline');
  state.window.GK_openCookieSettings(state.footerButton);
  state.flush();
  assert.ok(state.document.getElementById('gk-cb'), 'Reopening cancels pending banner removal');
  assert.equal(state.document.activeElement.id, 'gk-cb-accept', 'Reopening keeps focus inside the banner');
  state.choose('decline'); state.flush();
  assert.equal(state.document.activeElement, state.footerButton, 'Choice restores the latest footer settings opener');
}
{
  const state = runConsent('denied');
  assert.equal(state.document.getElementById('gk-cb'), null, 'Saved denial does not show banner');
  assert.ok(state.document.getElementById('gk-cb-css'), 'Gate focus styles exist when banner was never shown');
  state.window.GK_openCookieSettings(state.footerButton);
  state.document.body.removeChild(state.footerButton);
  state.choose('decline'); state.flush();
  assert.equal(state.document.activeElement, state.main, 'Missing opener falls back to main');
  assert.equal(state.main.attrs.tabindex, '-1', 'Main fallback is programmatically focusable');
}
{
  const state = runConsent('granted');
  const update = state.events.find(event => event[0] === 'consent');
  assert.equal(update[2].analytics_storage, 'granted', 'Saved analytics acceptance is retained');
  assert.equal(update[2].ad_storage, 'denied', 'Saved acceptance never grants advertising');
}
{
  const state = runConsent('granted');
  const scripts = () => state.document.head.children.filter(node => node.tagName === 'SCRIPT');
  assert.equal(scripts().length, 3, 'Saved consent starts each tracking script once');
  state.window.GK_openCookieSettings(state.footerButton);
  state.choose('decline');
  assert.equal(state.reloads, 1, 'Declining after activation reloads to unload CRM and analytics');
  assert.equal(JSON.parse(state.storage.get('gk_cookie_consent')).value, 'denied', 'Withdrawal persists a denied choice before reload');
}
{
  const state = runConsent('granted');
  state.storage.set('gk_cookie_consent', JSON.stringify({ value: 'denied', ts: Date.now(), v: '1' }));
  state.listeners.storage({ key: 'gk_cookie_consent', newValue: 'not used' });
  assert.equal(state.reloads, 1, 'A denial in another tab reloads an activated page');
  const untouched = runConsent('granted');
  untouched.storage.delete('gk_cookie_consent');
  untouched.listeners.storage({ key: 'gk_cookie_consent', newValue: null });
  assert.equal(untouched.reloads, 0, 'Opening settings in another tab does not reload this page');
  state.listeners.pageshow({ persisted: true });
  assert.equal(state.reloads, 2, 'A restored page checks the current consent again');
}
function checkClearedConsent(source = consentSource) {
  const state = runConsent('granted', { source });
  state.storage.clear(); state.listeners.storage({ key: null, newValue: null });
  assert.equal(state.reloads, 1, 'Storage cleared in another tab reloads an activated page without consent');
  const valid = runConsent('granted', { source }); valid.listeners.storage({ key: null, newValue: null });
  assert.equal(valid.reloads, 0, 'Storage events re-read consent instead of trusting the payload');
  const idle = runConsent(null, { source }); idle.listeners.storage({ key: null, newValue: null });
  assert.equal(idle.reloads, 0, 'Clearing storage does not reload a page that never activated tracking');
}
function checkRestoredConsent(source = consentSource) {
  for (const choice of [null, 'denied']) {
    const state = runConsent('granted', { source });
    state.storage.clear(); if (choice) state.storage.set('gk_cookie_consent', choice);
    state.listeners.pageshow({ persisted: false }); assert.equal(state.reloads, 0, 'An ordinary pageshow does not reload');
    state.listeners.pageshow({ persisted: true });
    assert.equal(state.reloads, 1, 'A restored activated page reloads whenever consent is not granted');
  }
  const valid = runConsent('granted', { source }); valid.listeners.pageshow({ persisted: true });
  assert.equal(valid.reloads, 0, 'A restored page with valid consent stays active');
  const idle = runConsent(null, { source }); idle.listeners.pageshow({ persisted: true });
  assert.equal(idle.reloads, 0, 'A restored inactive page does not reload');
}
checkClearedConsent();
checkRestoredConsent();
{
  const state = runConsent('granted', { refuseStorage: true });
  state.window.GK_openCookieSettings(state.footerButton);
  state.choose('decline');
  assert.equal(state.window.name, 'gk-consent-denied', 'A failed denial write marks this tab for the reload');
  assert.equal(state.reloads, 1, 'A failed denial write still reloads the active page');
  const denied = runConsent('granted', { name: 'gk-consent-denied' });
  assert.equal(denied.document.getElementById('gk-cb'), null, 'window.name overrides an obsolete granted value');
}
{
  const state = runConsent('granted', { loading: true });
  state.storage.set('gk_cookie_consent', JSON.stringify({ value: 'denied', ts: Date.now(), v: '1' }));
  state.listeners['document:DOMContentLoaded'].forEach(fn => fn());
  assert.equal(state.document.head.children.filter(node => node.tagName === 'SCRIPT').length, 0, 'A queued start does nothing after consent changed to denied');
}
{
  const state = runConsent('granted', { loading: true, refuseStorage: true });
  state.window.GK_openCookieSettings(state.footerButton);
  state.choose('decline');
  assert.equal(state.window.name, 'gk-consent-denied', 'A refused pre-load denial marks the pending tab too');
  state.listeners['document:DOMContentLoaded'].forEach(fn => fn());
  assert.equal(state.document.head.children.filter(node => node.tagName === 'SCRIPT').length, 0, 'A refused pre-load denial cannot start queued tracking');
}
{
  const expired = JSON.stringify({ value: 'granted', ts: Date.now() - 181 * 24 * 60 * 60 * 1000, v: '1' });
  for (const state of [runConsent(expired), runConsent('{'), runConsent(null, { throwStorage: true })]) {
    assert.ok(state.document.getElementById('gk-cb'), 'Expired or unreadable consent is treated as no choice');
    assert.equal(state.document.head.children.filter(node => node.tagName === 'SCRIPT').length, 0, 'Unreadable consent cannot start tracking');
  }
}
{
  const state = runConsent(null, { name: 'gk-consent-denied' });
  state.window.GK_openCookieSettings(state.footerButton);
  state.choose('accept'); state.choose('accept');
  assert.equal(state.window.name, '', 'Accepting clears the refusal marker');
  assert.equal(state.document.head.children.filter(node => node.tagName === 'SCRIPT').length, 3, 'Accepting twice starts each tracking script once');
}
{
  const state = runConsent('denied', { loading: true });
  state.window.GK_openCookieSettings(state.footerButton);
  state.choose('accept');
  const lateGate = new state.Node(); lateGate.attrs = { 'data-consent-src': 'https://example.test/late', 'data-consent-title': 'Newsletter' }; state.gates.push(lateGate);
  state.listeners['document:DOMContentLoaded'].forEach(fn => fn());
  assert.equal(state.document.head.children.filter(node => node.tagName === 'SCRIPT').length, 3, 'Accepting before DOMContentLoaded starts each script once');
  assert.ok(lateGate.querySelector('iframe'), 'The DOM-ready pass renders gates parsed after pre-load acceptance');
}
// These are deliberately broken runtime variants. Each assertion proves its
// neighbouring behavior would turn red for the specified regression.
{
  const siteSource = fs.readFileSync(new URL('../site.js', import.meta.url), 'utf8');
  const badPass = siteSource.replace('(view - top) / (view + height)', '-top / (height - view)');
  assert.throws(() => {
    const state = runMotion({ source: badPass }); state.pass.rect = { top: 0, height: 800, bottom: 800 }; state.listeners.scroll[0].fn();
    assert.equal(state.pass.moves[0].currentTime, 500);
  }, 'The runtime test rejects passing scenes calculated like pinned scenes');
  assert.throws(() => runMotion({ io: false, source: siteSource.replace("if (!('IntersectionObserver' in window)) return;", '') }),
    'The runtime test rejects hiding logic without IntersectionObserver');
  assert.throws(() => {
    const state = runMotion({ source: siteSource.replace('onMediaChange(scenesWanted, setScenes);', '') }); state.media.matches = false; state.media.change();
  }, 'The runtime test rejects removing the preference-change scene refresh');
  const withoutResizeRefresh = siteSource.replace("addEventListener('resize', setScenes);", '');
  assert.throws(() => {
    const state = runMotion({ source: withoutResizeRefresh }); state.listeners.resize[0].fn();
    assert.equal(state.pin.collections, 2);
  }, 'The runtime test rejects removing the resize scene refresh');
  const noCollectionRollback = siteSource.replace("} catch {\n      scenes = [];\n      document.documentElement.classList.remove('scenes');\n      return;\n    }", '} catch { throw new Error(\'scene collection failed\'); }');
  assert.throws(() => runMotion({ source: noCollectionRollback, throwingAnimations: true }),
    'The runtime test rejects a fallback that cannot recover from animation collection failure');
  const acceptsEmptyCollections = siteSource.replace("if (!moves.length && (element.matches('[data-move], [data-moves]') || element.querySelector('[data-move], [data-moves]'))) throw new Error('Scene animations unavailable');", '');
  assert.throws(() => {
    const state = runMotion({ source: acceptsEmptyCollections, emptyAnimations: true });
    assert.ok(!state.classes.has('scenes'));
  }, 'The runtime test rejects an empty animation collection that would freeze a moving scene');
}
{
  const withoutReload = consentSource.replace('window.location.reload();', 'void 0;');
  assert.throws(() => {
    const state = runConsent('granted', { source: withoutReload }); state.window.GK_openCookieSettings(state.footerButton); state.choose('decline');
    assert.equal(state.reloads, 1);
  }, 'The runtime test rejects declining after activation without a reload');
  const rawStorage = consentSource.replace('if (event.key === null || (event.key === CONSENT_KEY && event.newValue !== null)) reloadAfterExternalConsentLoss();', "if (event.newValue === 'denied') reloadAfterExternalConsentLoss();");
  assert.notEqual(rawStorage, consentSource, 'Raw-storage mutation changes the current listener');
  assert.throws(() => {
    const state = runConsent('granted', { source: rawStorage }); state.storage.set('gk_cookie_consent', JSON.stringify({ value: 'denied', ts: Date.now(), v: '1' })); state.listeners.storage({ key: 'gk_cookie_consent', newValue: 'not used' });
    assert.equal(state.reloads, 1);
  }, 'The runtime test rejects comparing storage event payloads with a word');
  const queuedWithoutCheck = consentSource.replace("if (getConsent() === 'granted') startTracking();", 'startTracking();');
  assert.throws(() => {
    const state = runConsent('granted', { loading: true, source: queuedWithoutCheck }); state.storage.set('gk_cookie_consent', JSON.stringify({ value: 'denied', ts: Date.now(), v: '1' })); state.listeners['document:DOMContentLoaded'].forEach(fn => fn());
    assert.equal(state.document.head.children.filter(node => node.tagName === 'SCRIPT').length, 0);
  }, 'The runtime test rejects a queued start that skips its consent recheck');
  const withoutName = consentSource.replace("if (window.name === 'gk-consent-denied') return 'denied';", '');
  assert.throws(() => {
    const state = runConsent('granted', { name: 'gk-consent-denied', source: withoutName }); assert.equal(state.document.head.children.filter(node => node.tagName === 'SCRIPT').length, 0);
  }, 'The runtime test rejects ignoring the refusal marker');
}
function rejectRuntimeMutation(source, needle, replacement, check, pattern, name) {
  const broken = source.replace(needle, replacement);
  assert.notEqual(broken, source, `${name}: mutation must change its source`);
  assert.throws(() => check(broken), pattern, `${name}: the behavioral check must reject the mutation`);
}
{
  const siteSource = fs.readFileSync(new URL('../site.js', import.meta.url), 'utf8');
  rejectRuntimeMutation(siteSource, "if (!focused.matches(':focus-visible')) return;", '', checkFocusModality, /Pointer focus must not move/, 'Rev 2 break 1');
  rejectRuntimeMutation(siteSource, 'if (node === anchor) return;', '', checkFoundSelection, /same anchor never scrolls again/, 'Rev 2 break 2');
  rejectRuntimeMutation(siteSource, "if ('ResizeObserver' in window)", 'if (false)', checkSectionResize, /Fallback scenes install a section ResizeObserver/, 'Rev 2 break 4');
  rejectRuntimeMutation(siteSource, "const clipped = (style.clipPath.match(/-?[\\d.]+/g) ?? []).some(inset => inset > 0);", 'const clipped = false;', checkFoundVisibility, /clipped scene ancestor scrolls/, 'Rev 3 break 6');
  rejectRuntimeMutation(siteSource, 'opacity < .9', 'opacity === 0', checkFoundVisibility, /opacity \.5 reveals/, 'Rev 3 break 7');
  rejectRuntimeMutation(siteSource, "addEventListener('beforeprint', () => { printing = true; setScenes(); });", '', checkPrintScenes, /beforeprint/, 'Rev 3 break 10');
  rejectRuntimeMutation(siteSource, 'const wanted = scenesWanted.matches && !printing;', 'const wanted = scenesWanted.matches;', checkPrintScenes, /beforeprint removes scenes/, 'Rev 3 break 24');
  rejectRuntimeMutation(siteSource, "'self_check_clicked'", "'self_check_renamed'", checkSelfCheckTracking, /self_check_clicked/, 'Rev 2 self-check event break');
  rejectRuntimeMutation(siteSource, ".site-build, .site-xolo", '.site-build', checkXoloFocus, /XOLO scene/, 'Rev 2 XOLO keyboard reveal break');
  rejectRuntimeMutation(consentSource, 'event.key === null', 'false', checkClearedConsent, /Storage cleared in another tab reloads/, 'Rev 2 break 5');
  rejectRuntimeMutation(consentSource, 'if (event.persisted)', "if (event.persisted && getConsent() === 'denied')", checkRestoredConsent, /restored activated page reloads/, 'Rev 2 break 6');
}
console.log('Cookie runtime checks passed: consent activation, withdrawal, storage refusal, storage clear and restored-page reloads');
console.log('Rev 2/3 runtime mutation checks passed: self-check event and XOLO focus breaks plus 1, 2, 4–7, 10 and 24 rejected');
