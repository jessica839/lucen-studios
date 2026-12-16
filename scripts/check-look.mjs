// Rev 4 contracts shared by the site checker. Every negative control starts
// from a document that passes the same validator, and names the failed rule.
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { runInNewContext } from 'node:vm';
import { parseHTML, serialize, decode, stampLocalAssetVersions } from './build-lang-pages.mjs';

const root = new URL('../', import.meta.url);
const read = name => readFileSync(new URL(name, root), 'utf8');
const all = node => [node, ...(node.children ?? []).flatMap(all)];
const elements = node => all(node).filter(item => item.type === 'element');
const has = (node, name) => Object.hasOwn(node.attrs ?? {}, name);
const cls = (node, name) => (node.attrs?.class ?? '').split(/\s+/).includes(name);
const text = node => typeof node.value === 'string' ? decode(node.value) : (node.children ?? []).map(text).join('');
const one = (nodes, predicate, rule) => {
  const matches = nodes.filter(predicate);
  assert.equal(matches.length, 1, rule);
  return matches[0];
};
const coreNames = ['index', 'websites', 'work', 'story', 'ai'];
const languages = ['en', 'de', 'fr'];
const coreFiles = coreNames.flatMap(page => languages.map(lang => `${lang === 'en' ? '' : lang + '/'}${page}.html`));
const siteCopy = JSON.parse(read('scripts/site-copy.json')).copy;
const heroStruckKey = { index: 'home.struck', websites: 'web.struck', work: 'work.struck', story: 'story.struck', ai: 'ai.struck' };
// Keep this list shared with check-site: scroll scenes never use visibility.
export const scrollKeyframeProperties = ['transform', 'opacity', 'clip-path', 'background-size', 'stroke-dashoffset', 'animation-timing-function'];
const fontHash = () => createHash('sha256').update(read('fonts.css')).digest('hex').slice(0, 10);
const sceneScript = node => node.tag === 'script' && /classList\s*\.\s*add\s*\(\s*['"]scenes['"]/.test(text(node));

function checkStruckCopy(html, page, lang, dictionary = siteCopy) {
  const keys = Object.keys(dictionary).filter(key => key.endsWith('.struck'));
  assert.ok(keys.length, 'struck copy keys exist');
  for (const key of keys) {
    const values = languages.map(language => dictionary[key]?.[language]);
    assert.ok(values.every(value => typeof value === 'string' && value.trim()), `${key}: struck copy is nonempty`);
    assert.equal(new Set(values).size, values.length, `${key}: struck copy differs in every language`);
  }
  const nodes = elements(parseHTML(html));
  const struck = nodes.filter(node => node.tag === 'del' && node.attrs['data-i18n']?.endsWith('.struck'));
  const expected = new Set([heroStruckKey[page], 'close.struck']);
  assert.deepEqual(new Set(struck.map(node => node.attrs['data-i18n'])), expected, 'page has its struck keys');
  for (const node of struck) {
    const key = node.attrs['data-i18n'];
    assert.equal(text(node), dictionary[key][lang], `${key}: exact localized struck text`);
  }
}

function checkHead(html, core) {
  const nodes = elements(parseHTML(html));
  const bootstraps = nodes.filter(sceneScript);
  assert.equal(bootstraps.length, core ? 1 : 0, 'scene bootstrap count');
  const documentRoot = nodes.find(node => node.tag === 'html');
  assert.ok(!cls(documentRoot, 'scenes'), 'scenes absent before bootstrap');
  if (!core) return;
  const head = one(nodes, node => node.tag === 'head', 'scene bootstrap head');
  const headNodes = elements(head);
  const scriptIndex = headNodes.indexOf(bootstraps[0]);
  const styleIndex = headNodes.findIndex(node => node.tag === 'link' && node.attrs.rel === 'stylesheet');
  assert.ok(scriptIndex >= 0 && scriptIndex < styleIndex, 'scene bootstrap before first stylesheet');
  for (const preference of [false, true]) for (const timeline of [false, true]) {
    const classes = new Set();
    runInNewContext(text(bootstraps[0]), {
      document: { documentElement: { classList: { add: name => classes.add(name) } } },
      matchMedia(query) {
        assert.equal(query, '(prefers-reduced-motion: no-preference) and (min-height: 480px)', 'scene preference and height condition');
        return { matches: preference };
      },
      CSS: { supports(query) {
        assert.equal(query, 'animation-timeline: view()', 'scene timeline condition');
        return timeline;
      } }
    });
    assert.equal(classes.has('scenes'), preference && timeline, 'scene bootstrap truth table');
  }
}

function checkFonts(html) {
  for (const node of elements(parseHTML(html))) {
    if (node.tag === 'link' && /(?:^|\/)fonts\.css(?:\?|$)/.test(node.attrs.href ?? '')) {
      assert.equal(node.attrs.href, `/fonts.css?v=${fontHash()}`, 'current fonts stylesheet version');
    }
  }
}

function checkCore(html, page, lang, dictionary = siteCopy) {
  const tree = parseHTML(html), nodes = elements(tree);
  assert.ok(!nodes.some(node => has(node, 'style')), 'core page has no inline style');
  const hero = one(nodes, node => node.attrs.id === 'hero', 'hero exists');
  const struck = one(elements(hero), node => cls(node, 'site-struck'), 'one struck hero');
  const intro = one(elements(struck), node => cls(node, 'site-vh'), 'struck accessible introduction');
  assert.ok(text(intro).trim(), 'struck accessible introduction text');
  const deletion = one(elements(struck), node => node.tag === 'del', 'struck deletion');
  assert.equal(deletion.attrs['data-i18n'], heroStruckKey[page], 'hero struck key');
  checkStruckCopy(html, page, lang, dictionary);
  const h1 = one(elements(hero), node => node.tag === 'h1', 'hero h1');
  assert.ok(elements(hero).indexOf(struck) < elements(hero).indexOf(h1), 'struck before h1');
  if (page === 'index') {
    const word = lang === 'fr' ? /refonte/i : /redesign/i;
    assert.match(text(one(nodes, node => node.tag === 'title', 'home title')), word, 'home title names redesign');
    assert.match(text(one(elements(hero), node => node.attrs['data-i18n'] === 'home.lead', 'home lead')), word, 'home lead names redesign');
  }
  const firstWorkImage = page === 'work' ? elements(nodes.find(node => node.attrs.id === 'jahresanzeigen')).find(node => node.tag === 'img') : null;
  function visit(node, ancestors = []) {
    if (node.type === 'element') {
      if (has(node, 'data-move') || has(node, 'data-moves')) {
        assert.ok(ancestors.some(parent => has(parent, 'data-scene')), 'moving part inside scene');
      }
      if (has(node, 'data-scene')) {
        assert.ok(['pin', 'pass'].includes(node.attrs['data-scene']), 'known scene type');
        if (node.attrs['data-scene'] === 'pin') assert.ok(elements(node).some(part => cls(part, 'site-pin')), 'pinned scene has sticky part');
      }
      if (node.tag === 'img') {
        for (const attr of ['width', 'height', 'alt']) assert.ok(has(node, attr), `image ${attr}`);
        if (ancestors.some(parent => parent.tag === 'main') && !ancestors.includes(hero) && node !== firstWorkImage) assert.equal(node.attrs.loading, 'lazy', 'below-opening image lazy');
        if (node === firstWorkImage) {
          assert.notEqual(node.attrs.loading, 'lazy', 'first Work image eager');
          assert.equal(node.attrs.fetchpriority, 'high', 'first Work image priority');
        }
      }
      ancestors = [...ancestors, node];
    }
    for (const child of node.children ?? []) visit(child, ancestors);
  }
  visit(tree);
  if (page === 'index') {
    const build = one(nodes, node => node.attrs.id === 'build', 'build scene');
    const stack = one(elements(build), node => cls(node, 'site-stack'), 'build stack');
    assert.equal(stack.attrs['aria-hidden'], 'true', 'build stack aria-hidden');
    const hidden = new Set(elements(build).filter(node => node.attrs['aria-hidden'] === 'true').flatMap(elements));
    for (const image of elements(build).filter(node => node.tag === 'img')) {
      assert.ok(hidden.has(image), 'build picture inside aria-hidden');
      assert.equal(image.attrs.alt, '', 'build picture empty alt');
      assert.equal(image.attrs.loading, 'lazy', 'build picture lazy');
    }
    const copy = elements(build).filter(node => !hidden.has(node));
    assert.equal(copy.filter(node => node.tag === 'h2').length, 1, 'build heading outside decoration');
    assert.equal(copy.filter(node => node.tag === 'li').length, 4, 'build lines outside decoration');
    assert.ok(copy.some(node => node.tag === 'a'), 'build link outside decoration');
    const source = serialize(build), good = lang === 'de' ? 'de' : 'en', wrong = lang === 'de' ? 'en' : 'de';
    assert.ok(source.includes(`build-words-${good}-`) && source.includes(`build-parts-${good}-`), 'localized build layer set');
    assert.ok(!source.includes(`-${wrong}-`), 'no wrong-language build layers');
  }
  const mainNodes = elements(nodes.find(node => node.tag === 'main'));
  for (const link of mainNodes.filter(node => node.tag === 'a' && elements(node).some(part => part.tag === 'img'))) {
    assert.equal(link.attrs['aria-hidden'], 'true', 'linked project picture aria-hidden');
    assert.equal(link.attrs.tabindex, '-1', 'linked project picture tabindex');
    assert.ok(nodes.some(node => node !== link && node.tag === 'a' && node.attrs.href === link.attrs.href && !has(node, 'aria-hidden') && text(node).trim()), 'linked picture has matching text link');
  }
}

function checkCaseVisibility(html) {
  const nodes = elements(parseHTML(html));
  const form = one(nodes, node => node.attrs.id === 'case-study-form', 'case form');
  const contact = one(elements(form), node => node.attrs.id === 'caseform-contact', 'contact wrapper');
  const fallback = one(elements(form), node => node.attrs.id === 'caseform-fallback', 'case fallback');
  assert.ok(has(contact, 'hidden'), 'contact hidden by default');
  assert.ok(!has(fallback, 'hidden'), 'case fallback visible');
  const parts = (form.children ?? []).filter(node => node.type === 'element');
  assert.equal(parts[parts.indexOf(fallback) - 1]?.tag, 'fieldset', 'fallback directly after case list');
  const hidden = new Set(elements(form).filter(node => has(node, 'hidden')).flatMap(elements));
  for (let index = 1; index <= 3; index++) for (const part of ['name', 'text']) {
    const node = one(elements(form), item => item.attrs['data-i18n'] === `ai.cs${index}.${part}`, 'case copy exists');
    assert.ok(!hidden.has(node), 'case names and descriptions visible without script');
  }
}

function rules(source, context = []) {
  const result = [];
  let cursor = 0;
  while (cursor < source.length) {
    const open = source.indexOf('{', cursor);
    if (open < 0) break;
    const selector = source.slice(cursor, open).trim();
    let depth = 1, end = open + 1;
    while (end < source.length && depth) {
      if (source[end] === '{') depth++;
      if (source[end] === '}') depth--;
      end++;
    }
    assert.equal(depth, 0, 'balanced CSS rule');
    const body = source.slice(open + 1, end - 1);
    result.push({ selector, body, context });
    if (body.includes('{')) result.push(...rules(body, [...context, selector]));
    cursor = end;
  }
  return result;
}

const cssSpace = value => value.trim().replace(/\s+/g, ' ');
function selectorList(value) {
  const result = [];
  let start = 0;
  let depth = 0, quote = '';
  for (let index = 0; index < value.length; index++) {
    const char = value[index];
    if (quote) { if (char === quote && value[index - 1] !== '\\') quote = ''; continue; }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === '(' || char === '[') depth++;
    if (char === ')' || char === ']') depth--;
    if (char === ',' && depth === 0) { result.push(value.slice(start, index)); start = index + 1; }
  }
  result.push(value.slice(start));
  return result.map(cssSpace).filter(Boolean);
}
function declarations(body) {
  return body.split(';').map(value => {
    const colon = value.indexOf(':');
    return colon < 0 ? null : { property: cssSpace(value.slice(0, colon)).toLowerCase(), value: cssSpace(value.slice(colon + 1)).toLowerCase() };
  }).filter(Boolean);
}
function hidingProperty(declaration) {
  const { property, value } = declaration;
  if (property === 'display' && /^none(?:\s*!important)?$/.test(value)) return property;
  if (property === 'visibility' && /^(hidden|collapse)(?:\s*!important)?$/.test(value)) return property;
  if (property === 'opacity' && /^0(?:\.0+)?(?:\s*!important)?$/.test(value)) return property;
  if (property === 'clip' && !/^auto(?:\s*!important)?$/.test(value)) return property;
  if (property === 'clip-path' && !/^none(?:\s*!important)?$/.test(value)) return property;
  if (['color', '-webkit-text-fill-color'].includes(property) && (
    /\btransparent\b/.test(value) || /#[\da-f]{3}0\b|#[\da-f]{6}00\b/i.test(value) ||
    /(?:rgba?|hsla?)\([^)]*(?:,|\/)\s*0(?:\.0+|%)?\s*\)/.test(value)
  )) return property;
  return null;
}
const condition = (...parts) => parts.join(' > ');
// Whoever hides something new adds its selector here on purpose. Conditions are
// part of the contract: a selector is not permitted to hide content elsewhere.
const hidingAllowlist = [
  ['', '#gk-cb', 'opacity'],
  [condition('@media(max-width:560px)'), '#gk-cb-text strong', 'clip-path'],
  ['', '.site-vh', 'clip-path'],
  ['', 'body.site .pen-wait ins:not(.scenes [data-move])', 'opacity'],
  ['', 'body.site .site-check-note:empty', 'display'],
  ['', '.site-header .site-check-note:empty', 'display'],
  ['', '.site-menu-toggle', 'display'],
  ['', '.site-menu-close-label', 'display'],
  ['', '.site-menu-toggle[aria-expanded="true"] .site-menu-label', 'display'],
  ['', '.site-menu', 'display'],
  ['', 'body.site .site-faq summary::-webkit-details-marker', 'display'],
  ['', 'body.site [hidden]', 'display'],
  ['', '.site-bar', 'display'],
  ['', 'body.site .site-stack', 'display'],
  ['', '.scenes .site-words ins', 'color'],
  ['', '.scenes .site-process ins', 'color'],
  ['', '.scenes .site-layer svg + svg', 'display'],
  ['', '.scenes .site-voice span', 'color'],
  ['', '.scenes .site-week h3 .site-colon', 'display'],
  [condition('@media (max-width: 959px)'), '.site-header .site-nav', 'display'],
  [condition('@media (max-width: 959px)'), '.site-header-row > .site-languages', 'display'],
  [condition('@media (max-width: 959px)'), '.site-menu', 'display'],
  [condition('@media (max-width: 959px)', '@media (scripting: none)'), '.site-menu-toggle', 'display'],
  [condition('@media (max-width: 559px)'), '.site-header .site-header-row > .site-button', 'display'],
  [condition('@media (prefers-reduced-motion: no-preference)'), 'body.site .site-close .pen-wait h2', 'clip-path'],
  [condition('@media (max-width: 719px)'), '.scenes :is(.site-words, .site-process) .site-intro p', 'display'],
  [condition('@media (max-width: 719px)'), '.scenes .site-layer svg', 'display']
].map(([context, selector, property]) => `${context}|${selector}|${property}`).sort();

function checkHidingRules(parsed) {
  const actual = [];
  for (const rule of parsed) {
    if (rule.selector.startsWith('@') || rule.body.includes('{') || rule.context.some(entry => entry.startsWith('@keyframes'))) continue;
    const context = rule.context.map(cssSpace).join(' > ');
    for (const selector of selectorList(rule.selector)) for (const declaration of declarations(rule.body)) {
      const property = hidingProperty(declaration);
      if (property) {
        const entry = `${context}|${selector}|${property}`;
        assert.ok(!/\s!important$/.test(declaration.value) || entry === '|body.site [hidden]|display', `${selector}: only [hidden] may force hidden content`);
        actual.push(entry);
      }
    }
  }
  assert.deepEqual(actual.sort(), hidingAllowlist, 'hiding declarations match the literal allowlist');
}

function keyframeValue(frames, name, property, position) {
  const frame = frames.get(name);
  assert.ok(frame, `${name}: keyframes exist for scene anchor`);
  const values = [];
  for (const step of rules(frame.body)) {
    const declaration = declarations(step.body).find(item => item.property === property);
    if (!declaration) continue;
    for (const percentage of step.selector.split(',')) {
      const match = percentage.trim().match(/^(-?[\d.]+)%$/);
      assert.ok(match, `${name}: percentage keyframe`);
      const at = Number(match[1]) / 100;
      values.push({ at, value: declaration.value });
    }
  }
  values.sort((left, right) => left.at - right.at);
  const before = values.filter(frame => frame.at <= position).at(-1);
  const after = values.find(frame => frame.at >= position);
  assert.ok(before && after, `${name}: anchor has surrounding keyframes`);
  // A completed, readable step sits on a plateau, not partway through a wipe or fade.
  return before.at === position || before.value === after.value ? before.value : '';
}

const sceneAnchorSpecs = [
  ['.scenes .site-words li:nth-child(1)', 'sc-say1', 'opacity', 'sc-new1'],
  ['.scenes .site-words li:nth-child(2)', 'sc-say2', 'opacity', 'sc-new2'],
  ['.scenes .site-words li:nth-child(3)', 'sc-say3', 'opacity', 'sc-new3'],
  ['.scenes body.site .site-build-copy', 'sc-copy', 'opacity'],
  ['.scenes .site-build-copy li:nth-child(1)', 'sc-step1', 'opacity'],
  ['.scenes .site-build-copy li:nth-child(2)', 'sc-step2', 'opacity'],
  ['.scenes .site-build-copy li:nth-child(3)', 'sc-step3', 'opacity'],
  ['.scenes .site-build-copy li:nth-child(4)', 'sc-step4', 'opacity'],
  ['.scenes body.site .site-build-done', 'sc-done', 'transform'],
  ['.scenes .site-weeks li:nth-child(1)', 'sc-week1', 'opacity'],
  ['.scenes .site-weeks li:nth-child(2)', 'sc-week2', 'opacity', 'sc-pnew', 'sc-stage2'],
  ['.scenes .site-weeks li:nth-child(3)', 'sc-week3', 'opacity', undefined, 'sc-stage3'],
  ['.scenes .site-weeks li:nth-child(4)', 'sc-week4', 'opacity', undefined, 'sc-stage4']
];

function checkSceneAnchors(parsed) {
  const frames = new Map(parsed.filter(rule => /^@keyframes sc-/.test(rule.selector)).map(rule => [rule.selector.split(/\s+/)[1], rule]));
  const anchors = [];
  for (const rule of parsed) {
    if (rule.selector.startsWith('@') || rule.body.includes('{') || rule.context.some(entry => entry.startsWith('@keyframes'))) continue;
    const entry = declarations(rule.body).find(item => item.property === '--at');
    if (entry) anchors.push({ context: rule.context.map(cssSpace).join(' > '), selector: cssSpace(rule.selector), at: Number(entry.value) });
  }
  const expected = sceneAnchorSpecs.map(([selector]) => selector).sort();
  assert.deepEqual(anchors.map(anchor => anchor.selector).sort(), expected, 'scene anchors are the literal readable steps');
  for (const [selector, animation, property, inserted, stage] of sceneAnchorSpecs) {
    const anchor = anchors.find(item => item.selector === selector);
    assert.equal(anchor.context, '', `${selector}: scene anchor has no conditional duplicate`);
    assert.ok(Number.isFinite(anchor.at) && anchor.at > 0 && anchor.at < 1, `${selector}: scene anchor is a progress fraction`);
    const shown = keyframeValue(frames, animation, property, anchor.at);
    assert.equal(property === 'opacity' ? shown : shown.replace(/\s*!important$/, ''), property === 'opacity' ? '1' : 'none', `${selector}: step is fully shown at --at`);
    if (selector.startsWith('.scenes .site-build-copy li')) {
      assert.equal(keyframeValue(frames, 'sc-copy', 'opacity', anchor.at), '1', `${selector}: parent copy is fully shown at --at`);
    }
    if (inserted) {
      const written = keyframeValue(frames, inserted, 'background-size', anchor.at);
      const width = written.match(/^(?:calc\(\s*)?(\d+(?:\.\d+)?)%/);
      assert.ok(width && Number(width[1]) >= 100, `${selector}: inserted text is complete at --at`);
    }
    if (stage) {
      const revealed = keyframeValue(frames, stage, 'clip-path', anchor.at);
      assert.equal(revealed, 'inset(0)', `${selector}: stage is fully shown at --at`);
    }
  }
}

function noticeCSS(source) {
  const array = source.match(/css\.textContent\s*=\s*(\[[\s\S]*?\])\.join\(''\)/)?.[1];
  assert.ok(array, 'cookie notice has a readable CSS literal');
  return runInNewContext(array, {}, { timeout: 1000 }).join('');
}

function checkMotionCSS(css, consentSource = read('cookie-consent.js')) {
  const parsed = rules(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  const frames = parsed.filter(rule => /^@keyframes sc-/.test(rule.selector));
  const declared = new Set(frames.map(rule => rule.selector.split(/\s+/)[1]));
  const used = new Set([...css.matchAll(/(?:--m\s*:\s*|animation\s*:\s*)(sc-[\w-]+)/g)].map(match => match[1]));
  assert.deepEqual([...declared].sort(), [...used].sort(), 'all scroll keyframes declared and used');
  for (const frame of frames) for (const step of rules(frame.body)) {
    for (const declaration of step.body.split(';').filter(value => value.trim())) {
      const property = declaration.slice(0, declaration.indexOf(':')).trim();
      assert.ok(scrollKeyframeProperties.includes(property), 'scroll keyframes only approved properties');
    }
  }
  checkHidingRules([...parsed, ...rules(noticeCSS(consentSource))]);
  checkSceneAnchors(parsed);
  assert.match(css, /body\.site\s+\[hidden\]\s*\{\s*display:\s*none\s*!important\s*;/, 'hidden attribute wins display rules');
}

function checkFocus(css) {
  assert.match(css, /:where\(body\.site :focus-visible,[^{]+\{\s*outline: 3px solid var\(--teal\); outline-offset: 4px;/, 'teal focus ring on paper');
  assert.match(css, /:where\(body\.site \.site-deep :focus-visible, body\.site \.site-ink :focus-visible, \.site-header :focus-visible, \.site-footer :focus-visible, \.site-bar :focus-visible\)\s*\{\s*outline-color: var\(--gold-light\);/, 'light focus ring on dark fields');
  assert.match(css, /body\.site \.site-gold :focus-visible\s*\{\s*outline-color: var\(--ink\);/, 'ink focus ring on gold');
}

const localHosts = new Set(['www.gamperklimmek.com', 'gamperklimmek.com']);
function localImage(value) {
  const url = new URL(decode(value), 'https://www.gamperklimmek.com');
  assert.ok(!['http:', 'https:'].includes(url.protocol) || localHosts.has(url.hostname), 'no outside images');
}
function checkImages(source, name) {
  assert.ok(!source.includes('planetscubatravel.com'), 'no wrong Planet Scuba company domain');
  if (name.endsWith('.html')) {
    for (const node of elements(parseHTML(source))) {
      if (node.tag === 'img' && node.attrs.src) localImage(node.attrs.src);
      if (['img', 'source'].includes(node.tag) && node.attrs.srcset) {
        for (const part of node.attrs.srcset.split(',')) localImage(part.trim().split(/\s+/)[0]);
      }
      if (node.tag === 'image') for (const attr of ['href', 'xlink:href']) if (node.attrs[attr]) localImage(node.attrs[attr]);
    }
  }
  for (const match of source.matchAll(/url\(\s*['"]?([^)'"\s]+)|(?:src|srcset)\s*=\s*['"](https?:\/\/[^'"]+\.(?:png|jpe?g|webp|gif|svg)(?:\?[^'"]*)?)/gi)) localImage(match[1] ?? match[2]);
  // Covers image URLs assigned by JavaScript as well as inline markup strings.
  for (const match of source.matchAll(/https?:\/\/[^\s'"<>]+\.(?:png|jpe?g|webp|gif|svg)(?:\?[^\s'"<>]*)?/gi)) localImage(match[0]);
}

function buildBytes(html) {
  const build = elements(parseHTML(html)).find(node => node.attrs.id === 'build');
  return ['desktop', 'phone'].map(kind => {
    const paths = new Set(elements(build).filter(node => node.tag === (kind === 'desktop' ? 'img' : 'source')).map(node => (node.attrs.src ?? node.attrs.srcset).split(/\s+/)[0]));
    return [...paths].reduce((sum, path) => sum + statSync(new URL(path.replace(/^\//, ''), root)).size, 0);
  });
}
function checkBudget(bytes) {
  assert.ok(bytes[0] <= 400000, 'desktop build pictures <= 400 KB');
  assert.ok(bytes[1] <= 200000, 'phone build pictures <= 200 KB');
}

export async function checkLook() {
  let mutations = 0;
  const reject = (validate, before, mutate, pattern) => {
    validate(before);
    const after = mutate(before);
    assert.notEqual(after, before, 'mutation changes its fixture');
    assert.throws(() => validate(after), pattern);
    mutations++;
  };
  const mutateHTML = change => html => {
    const tree = parseHTML(html);
    change(elements(tree), tree);
    return serialize(tree);
  };
  const css = read('site.css');
  checkMotionCSS(css);
  const noticeSource = read('cookie-consent.js');
  reject(source => checkMotionCSS(css, source), noticeSource, value => value.replace('@media(max-width:560px)', '@media(max-width:561px)'), /literal allowlist/);
  reject(source => checkMotionCSS(css, source), noticeSource, value => value.replace('css.textContent = [', "css.textContent = ['body.site main { display: none; }',"), /literal allowlist/);
  checkFocus(css);
  reject(checkFocus, css, value => value.replace('outline: 3px solid var(--teal)', 'outline: 3px solid currentColor'), /teal focus ring/);
  reject(checkFocus, css, value => value.replace('outline-color: var(--gold-light)', 'outline-color: currentColor'), /light focus ring/);
  reject(checkFocus, css, value => value.replace('outline-color: var(--ink)', 'outline-color: currentColor'), /ink focus ring/);
  reject(checkMotionCSS, css, value => value.replace('@keyframes sc-price', '@keyframes sc-price-renamed'), /keyframes declared and used/);
  reject(checkMotionCSS, css, value => value.replace('@keyframes sc-price {', '@keyframes sc-price { 0% { width: 1px; }'), /only approved properties/);
  reject(checkMotionCSS, css, value => value.replace('@keyframes sc-copy {', '@keyframes sc-copy { 0% { visibility: hidden; }'), /only approved properties/);
  reject(checkMotionCSS, css, value => value + '\nbody.site main { display: none; }', /literal allowlist/);
  reject(checkMotionCSS, css, value => value + '\n.scenes body.site main { opacity: 0; }', /literal allowlist/);
  reject(checkMotionCSS, css, value => value + '\nbody.site main p { color: transparent; }', /literal allowlist/);
  reject(checkMotionCSS, css, value => value + '\n.site-menu { display: none !important; }', /literal allowlist|only \[hidden\]/);
  reject(checkMotionCSS, css, value => value + '\nbody.site main p { visibility: hidden; }', /literal allowlist/);
  reject(checkMotionCSS, css, value => value + '\nbody.site main p { clip-path: inset(100%); }', /literal allowlist/);
  reject(checkMotionCSS, css, value => value.replace(/(\.scenes \.site-words li:nth-child\(2\) \{ --m: sc-say2; --at: )\.6/, '$1.5'), /inserted text is complete/);
  reject(checkMotionCSS, css, value => value.replace('--m: sc-step4; --at: .48;', '--m: sc-step4; --at: .8;'), /parent copy is fully shown at --at/);
  reject(checkMotionCSS, css, value => value.replace('--at: .27;', '--at: .32;'), /step is fully shown at --at/);
  reject(checkMotionCSS, css, value => value.replaceAll('background-size: calc(100% + 2em) 100%;', 'background-size: 40% 100%;'), /inserted text is complete at --at/);
  reject(checkMotionCSS, css, value => value.replace('display: none !important;', 'display: block !important;'), /hidden attribute wins|literal allowlist/);
  for (const file of coreFiles) {
    const html = read(file), page = file.split('/').at(-1).replace('.html', ''), lang = file.includes('/') ? file.split('/')[0] : 'en';
    const core = source => checkCore(source, page, lang);
    checkHead(html, true); checkFonts(html); core(html);
    reject(source => checkHead(source, true), html, mutateHTML(nodes => { const script = nodes.find(sceneScript); script.children = []; }), /bootstrap count/);
    reject(source => checkHead(source, true), html, value => value.replace('prefers-reduced-motion: no-preference', 'orientation: portrait'), /preference and height condition/);
    reject(source => checkHead(source, true), html, value => value.replace(' and (min-height: 480px)', ''), /preference and height condition/);
    reject(source => checkHead(source, true), html, value => value.replace(' && CSS.supports("animation-timeline: view()")', ''), /bootstrap truth table/);
    reject(source => checkHead(source, true), html, mutateHTML(nodes => { const head = nodes.find(node => node.tag === 'head'), script = nodes.find(sceneScript); head.children = head.children.filter(node => node !== script); head.children.push(script); }), /before first stylesheet/);
    reject(checkFonts, html, value => value.replace(`/fonts.css?v=${fontHash()}`, '/fonts.css'), /fonts stylesheet version/);
    reject(core, html, mutateHTML(nodes => { nodes.find(node => node.tag === 'main').attrs.style = 'color:red'; }), /no inline style/);
    reject(core, html, mutateHTML(nodes => { const struck = nodes.find(node => cls(node, 'site-struck')); elements(struck).find(node => node.tag === 'del').children = [{ type: 'text', value: 'Wrong sentence' }]; }), /exact localized struck text/);
    if (page === 'index' && lang === 'en') {
      const changed = JSON.parse(JSON.stringify(siteCopy));
      changed['home.struck'].en = 'A deliberately edited sentence.';
      const edited = mutateHTML(nodes => { elements(nodes.find(node => cls(node, 'site-struck'))).find(node => node.tag === 'del').children = [{ type: 'text', value: changed['home.struck'].en }]; })(html);
      checkStruckCopy(edited, page, lang, changed);
      const untranslated = JSON.parse(JSON.stringify(siteCopy));
      untranslated['home.struck'].de = untranslated['home.struck'].en;
      assert.throws(() => checkStruckCopy(html, page, lang, untranslated), /differs in every language/, 'German struck copy cannot equal English');
      mutations++;
    }
    reject(core, html, mutateHTML(nodes => { nodes.find(node => cls(node, 'site-vh')).attrs.class = ''; }), /accessible introduction/);
    reject(core, html, mutateHTML(nodes => { nodes.find(node => cls(node, 'site-vh')).children = []; }), /introduction text/);
    reject(core, html, mutateHTML(nodes => { const struck = nodes.find(node => cls(node, 'site-struck')); const parent = nodes.find(node => node.children?.includes(struck)); parent.children = parent.children.filter(node => node !== struck); parent.children.push(struck); }), /struck before h1/);
    reject(core, html, mutateHTML(nodes => { nodes.find(node => node.tag === 'main').attrs['data-move'] = ''; }), /moving part inside scene/);
    const pin = elements(parseHTML(html)).find(node => node.attrs['data-scene'] === 'pin');
    if (pin) {
      reject(core, html, mutateHTML(nodes => { nodes.find(node => node.attrs['data-scene'] === 'pin').attrs['data-scene'] = 'unknown'; }), /known scene type/);
      reject(core, html, mutateHTML(nodes => { elements(nodes.find(node => node.attrs['data-scene'] === 'pin')).find(node => cls(node, 'site-pin')).attrs.class = ''; }), /pinned scene has sticky part/);
    }
    const image = elements(parseHTML(html)).find(node => node.tag === 'img');
    if (image) for (const attr of ['width', 'height', 'alt']) reject(core, html, mutateHTML(nodes => { delete nodes.find(node => node.tag === 'img').attrs[attr]; }), new RegExp(`image ${attr}`));
    const lazyImage = elements(parseHTML(html)).find(node => node.tag === 'img' && node.attrs.loading === 'lazy');
    if (lazyImage) reject(core, html, mutateHTML(nodes => { delete nodes.find(node => node.tag === 'img' && node.attrs.loading === 'lazy').attrs.loading; }), /image lazy/);
    const linkedImage = elements(parseHTML(html)).find(node => node.tag === 'a' && node.attrs.tabindex === '-1' && elements(node).some(part => part.tag === 'img'));
    if (linkedImage) for (const attr of ['aria-hidden', 'tabindex']) reject(core, html, mutateHTML(nodes => { delete nodes.find(node => node.tag === 'a' && node.attrs.href === linkedImage.attrs.href && node.attrs.tabindex === '-1').attrs[attr]; }), /linked project picture/);
    if (linkedImage) reject(core, html, mutateHTML(nodes => {
      for (const node of nodes.filter(node => node.tag === 'a' && node.attrs.href === linkedImage.attrs.href && !has(node, 'aria-hidden'))) node.attrs.href = '/missing-project';
    }), /matching text link/);
    if (page === 'index') {
      reject(core, html, mutateHTML(nodes => { delete nodes.find(node => cls(node, 'site-stack')).attrs['aria-hidden']; }), /stack aria-hidden/);
      reject(core, html, mutateHTML(nodes => { delete nodes.find(node => cls(node, 'site-live')).attrs['aria-hidden']; }), /picture inside aria-hidden/);
      reject(core, html, mutateHTML(nodes => { elements(nodes.find(node => cls(node, 'site-stack'))).find(node => node.tag === 'img').attrs.alt = 'Decorative picture'; }), /picture empty alt/);
      for (const tag of ['h2', 'li', 'a']) reject(core, html, mutateHTML(nodes => {
        const build = nodes.find(node => node.attrs.id === 'build'), part = elements(build).find(node => node.tag === tag);
        for (const parent of nodes) parent.children = (parent.children ?? []).filter(child => child !== part);
        nodes.find(node => cls(node, 'site-stack')).children.push(part);
      }), /outside decoration/);
      reject(core, html, value => value.replaceAll(lang === 'de' ? '-de-' : '-en-', lang === 'de' ? '-en-' : '-de-'), /localized build layer set/);
      for (const key of ['title', 'home.lead']) reject(core, html, mutateHTML(nodes => { nodes.find(node => key === 'title' ? node.tag === 'title' : node.attrs['data-i18n'] === key).children = [{ type: 'text', value: 'Unrelated' }]; }), /names redesign/);
      const bytes = buildBytes(html); checkBudget(bytes);
      reject(checkBudget, bytes, value => [400001, value[1]], /desktop build/);
      reject(checkBudget, bytes, value => [value[0], 200001], /phone build/);
    }
    if (page === 'ai') {
      checkCaseVisibility(html);
      reject(checkCaseVisibility, html, mutateHTML(nodes => { delete nodes.find(node => node.attrs.id === 'caseform-contact').attrs.hidden; }), /contact hidden/);
      reject(checkCaseVisibility, html, mutateHTML(nodes => { nodes.find(node => node.attrs.id === 'caseform-fallback').attrs.hidden = ''; }), /fallback visible/);
      reject(checkCaseVisibility, html, mutateHTML(nodes => { const form = nodes.find(node => node.attrs.id === 'case-study-form'), fallback = nodes.find(node => node.attrs.id === 'caseform-fallback'); form.children = form.children.filter(node => node !== fallback); form.children.push(fallback); }), /directly after case list/);
      reject(checkCaseVisibility, html, mutateHTML(nodes => { const node = nodes.find(node => node.attrs['data-i18n'] === 'ai.cs1.name'); for (const parent of nodes) parent.children = (parent.children ?? []).filter(child => child !== node); nodes.find(node => node.attrs.id === 'caseform-contact').children.push(node); }), /names and descriptions visible/);
    }
  }
  const allowed = read('.vercelignore').trim().split(/\r?\n/).slice(1).map(line => line.slice(2));
  const candidates = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
  const deleted = new Set(execFileSync('git', ['ls-files', '--deleted', '-z'], { cwd: root, encoding: 'utf8' }).split('\0'));
  const deployed = [...new Set(candidates)].filter(name => !deleted.has(name) && allowed.some(entry => name === entry || name.startsWith(entry + '/')));
  for (const name of deployed.filter(name => /\.(html|css|js)$/.test(name))) {
    const source = read(name); checkImages(source, name);
    if (name.endsWith('.html')) { checkHead(source, coreFiles.includes(name)); checkFonts(source); }
  }
  reject(source => checkImages(source, 'operators.html'), read('operators.html'), value => value + '<img src="https://images.unsplash.com/x">', /no outside images/);
  reject(source => checkImages(source, 'site.css'), css, value => value + '\np { background: url(https://outside.example/a.webp); }', /no outside images/);
  reject(source => checkImages(source, 'site.js'), read('site.js'), value => value + '\nimage.src = "https://outside.example/a.webp";', /no outside images/);
  reject(source => checkImages(source, 'work.html'), read('work.html'), value => value.replaceAll('planet-scuba-travel.com', 'planetscubatravel.com'), /wrong Planet Scuba/);
  const quiz = read('event-quiz.html');
  reject(checkFonts, quiz, value => value.replace(`/fonts.css?v=${fontHash()}`, '/fonts.css'), /fonts stylesheet version/);
  reject(source => checkHead(source, false), quiz, value => value.replace('</head>', `<script>document.documentElement.classList.add("scenes");</script></head>`), /bootstrap count/);
  const unversioned = quiz.replace(`/fonts.css?v=${fontHash()}`, '/fonts.css');
  assert.equal(await stampLocalAssetVersions(unversioned, 'https://www.gamperklimmek.com', true), quiz, 'quiz builder changes only font version');
  const fixture = '<link rel="stylesheet" href="/fonts.css"><script defer src="/site.js"></script>';
  assert.equal(await stampLocalAssetVersions(fixture, 'https://www.gamperklimmek.com', true), fixture.replace('/fonts.css', `/fonts.css?v=${fontHash()}`), 'fonts-only stamping preserves other assets');
  const fontSources = source => assert.deepEqual([...source.matchAll(/url\(['"]?([^)'"\s]+)/g)].map(match => match[1]).sort(), ['/fonts/libre-franklin.woff2', '/fonts/source-serif-4.woff2'], 'only two approved font sources');
  reject(fontSources, read('fonts.css'), value => value.replace('libre-franklin.woff2', 'dmsans-normal.woff2'), /approved font sources/);
  const scriptBudget = source => assert.ok(gzipSync(source).length <= 6000, 'site.js <= 6 KB gzip');
  reject(scriptBudget, read('site.js'), value => value + Array.from({ length: 20000 }, (_, index) => index.toString(36)).join(','), /6 KB gzip/);
  console.log(`Look contracts passed: ${coreFiles.length} core documents; ${mutations} rejected mutations; scene, image, accessibility and font-version contracts.`);
  return mutations;
}
