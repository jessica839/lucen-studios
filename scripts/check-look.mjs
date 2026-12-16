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
  if (page === 'index' || page === 'websites') {
    const scene = one(nodes, node => node.attrs.id === (page === 'index' ? 'words' : 'process'), 'phone introduction scene');
    const introduction = one(elements(scene), node => cls(node, 'site-intro'), 'phone scene introduction');
    const paragraph = one(elements(introduction), node => node.tag === 'p', 'phone scene introduction paragraph');
    assert.ok(has(paragraph, 'data-move'), 'phone scene introduction moves with its scene');
  }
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
    const xolo = one(nodes, node => cls(node, 'site-xolo') && node.attrs.id === 'xolo', 'XOLO scene');
    assert.equal(xolo.attrs['data-scene'], 'pin', 'XOLO is a pinned scene');
    const stage = one(elements(xolo), node => cls(node, 'site-xolo-stage'), 'XOLO decorative stage');
    assert.equal(stage.attrs['aria-hidden'], 'true', 'XOLO stage is decorative');
    const done = one(elements(xolo), node => cls(node, 'site-xolo-done'), 'XOLO caption');
    assert.equal(done.attrs['aria-hidden'], undefined, 'XOLO caption remains reachable');
    assert.ok(elements(done).some(node => node.tag === 'a' && node.attrs.href === `${lang === 'en' ? '' : `/${lang}`}/work#xolo`), 'XOLO caption has its reachable work link');
    for (const image of elements(stage).filter(node => node.tag === 'img')) {
      for (const attr of ['width', 'height', 'alt']) assert.ok(has(image, attr), `XOLO image ${attr}`);
      assert.equal(image.attrs.loading, 'lazy', 'XOLO scene image lazy');
      assert.equal(image.attrs.alt, '', 'XOLO scene image decorative');
    }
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

function checkPlanetScubaPictures(html, lang) {
  const nodes = elements(parseHTML(html));
  const pairs = [
    ['/assets/img/site/planet-scuba-travel-long-en-1600.webp', '/assets/img/site/planet-scuba-travel-long-1600.webp'],
    ['/assets/img/site/planet-scuba-travel-long-en-900.webp', '/assets/img/site/planet-scuba-travel-long-900.webp'],
    ['/assets/img/site/planet-scuba-travel-phone-en-520.webp', '/assets/img/site/planet-scuba-travel-phone-520.webp'],
    ['/assets/img/site/planet-scuba-mexico-phone-en-520.webp', '/assets/img/site/planet-scuba-mexico-phone-520.webp']
  ];
  for (const node of nodes.filter(node => ['img', 'source'].includes(node.tag))) {
    const picture = nodes.find(parent => parent.tag === 'picture' && parent.children.includes(node));
    if (node.tag === 'img' && picture?.children.some(child => child.tag === 'source' && !child.attrs.media)) continue;
    for (const pair of pairs) assert.ok(!`${node.attrs.src ?? ''} ${node.attrs.srcset ?? ''}`.includes(pair[lang === 'de' ? 0 : 1]), `${lang}: selected Planet Scuba screenshot language`);
  }
  const psmSuffix = lang === 'de' ? '-de' : '-en';
  const pstSuffix = lang === 'de' ? '' : '-en';
  const expected = {
    'build.img.long.wide': `/assets/img/site/planet-scuba-mexico-long${psmSuffix}-1600.webp`,
    'build.img.long.phone': `/assets/img/site/planet-scuba-mexico-long${psmSuffix}-780.webp`,
    'img.psm.phone': `/assets/img/site/planet-scuba-mexico-phone${lang === 'de' ? '' : '-en'}-520.webp`,
    'img.pst.wide': `/assets/img/site/planet-scuba-travel-long${pstSuffix}-1600.webp`,
    'img.pst.small': `/assets/img/site/planet-scuba-travel-long${pstSuffix}-900.webp`,
    'img.pst.phone': `/assets/img/site/planet-scuba-travel-phone${pstSuffix}-520.webp`
  };
  for (const [key, value] of Object.entries(expected)) {
    const selected = nodes.filter(node => node.attrs['data-i18n'] === key);
    if (!selected.length) continue;
    for (const node of selected) {
      const attr = node.attrs['data-i18n-attr'];
      assert.equal(node.attrs[attr], value, `${lang}: ${key} selects its language screenshot`);
    }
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
  ['', '.site-xolo :is(.site-xolo-scene, .site-xolo-dog, .site-xolo-top, .site-xolo-live, .site-xolo-es)', 'display'],
  ['', '.scenes .site-words ins', 'color'],
  ['', '.scenes .site-process ins', 'color'],
  ['', '.scenes .site-layer svg + svg', 'display'],
  ['', '.scenes .site-voice span', 'color'],
  ['', '.scenes .site-week h3 .site-colon', 'display'],
  [condition('@media (max-width: 1099px)'), '.site-header .site-nav', 'display'],
  [condition('@media (max-width: 1099px)'), '.site-header-row > .site-languages', 'display'],
  [condition('@media (max-width: 1099px)'), '.site-menu', 'display'],
  [condition('@media (max-width: 1099px)', '@media (scripting: none)'), '.site-menu-toggle', 'display'],
  [condition('@media (max-width: 1099px)'), '.no-site-js .site-menu-toggle', 'display'],
  [condition('@media (max-width: 559px)'), '.site-header .site-header-row > .site-button', 'display'],
  [condition('@media (prefers-reduced-motion: no-preference)'), 'body.site .site-close .pen-wait h2', 'clip-path'],
  [condition('@media print'), '.site-bar', 'display'],
  [condition('@media print'), '#gk-cb', 'display'],
  [condition('@media (max-width: 719px)'), '.scenes .site-layer svg', 'display']
  ,[condition('@media (max-width: 719px)'), 'body.site .site-beyond-letter', 'display']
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
        const printHide = new Set([
          `${condition('@media print')}|.site-bar|display`,
          `${condition('@media print')}|#gk-cb|display`
        ]);
        assert.ok(!/\s!important$/.test(declaration.value) || entry === '|body.site [hidden]|display' || printHide.has(entry), `${selector}: only [hidden] and fixed print bars may force hidden content`);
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
      const token = percentage.trim();
      const at = token === 'from' ? 0 : token === 'to' ? 1 : Number(token.replace(/%$/, '')) / 100;
      assert.ok(Number.isFinite(at), `${name}: percentage keyframe`);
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

const phoneContext = condition('@media (max-width: 719px)');
const sceneAnchorSpecs = [
  ['', '.scenes .site-words li:nth-child(1)', .27, [['.scenes .site-words li:nth-child(1)', 'sc-say1', 'opacity'], ['.scenes .site-words li:nth-child(1) ins', 'sc-new1', 'background-size']]],
  ['', '.scenes .site-words li:nth-child(2)', .6, [['.scenes .site-words li:nth-child(2)', 'sc-say2', 'opacity'], ['.scenes .site-words li:nth-child(2) ins', 'sc-new2', 'background-size']]],
  ['', '.scenes .site-words li:nth-child(3)', .95, [['.scenes .site-words li:nth-child(3)', 'sc-say3', 'opacity'], ['.scenes .site-words li:nth-child(3) ins', 'sc-new3', 'background-size']]],
  ['', '.scenes body.site .site-build-copy', .08, [['.scenes body.site .site-build-copy', 'sc-copy', 'opacity']]],
  ['', '.scenes .site-build-copy li:nth-child(1)', .08, [['.scenes .site-build-copy li:nth-child(1)', 'sc-step1', 'opacity'], ['.scenes body.site .site-build-copy', 'sc-copy', 'opacity']]],
  ['', '.scenes .site-build-copy li:nth-child(2)', .21, [['.scenes .site-build-copy li:nth-child(2)', 'sc-step2', 'opacity'], ['.scenes body.site .site-build-copy', 'sc-copy', 'opacity']]],
  ['', '.scenes .site-build-copy li:nth-child(3)', .35, [['.scenes .site-build-copy li:nth-child(3)', 'sc-step3', 'opacity'], ['.scenes body.site .site-build-copy', 'sc-copy', 'opacity']]],
  ['', '.scenes .site-build-copy li:nth-child(4)', .48, [['.scenes .site-build-copy li:nth-child(4)', 'sc-step4', 'opacity'], ['.scenes body.site .site-build-copy', 'sc-copy', 'opacity']]],
  ['', '.scenes body.site .site-build-done', .95, [['.scenes body.site .site-build-done', 'sc-done', 'transform']]],
  ['', '.scenes .site-weeks li:nth-child(1)', .12, [['.scenes .site-weeks li:nth-child(1) .site-week', 'sc-week1', 'opacity']]],
  ['', '.scenes .site-weeks li:nth-child(2)', .45, [['.scenes .site-weeks li:nth-child(2) .site-week', 'sc-week2', 'opacity'], ['.scenes .site-weeks li:nth-child(2) .site-stage', 'sc-stage2', 'clip-path'], ['.scenes .site-process ins', 'sc-pnew', 'background-size']]],
  ['', '.scenes .site-weeks li:nth-child(3)', .71, [['.scenes .site-weeks li:nth-child(3) .site-week', 'sc-week3', 'opacity'], ['.scenes .site-weeks li:nth-child(3) .site-stage', 'sc-stage3', 'clip-path']]],
  ['', '.scenes .site-weeks li:nth-child(4)', .97, [['.scenes .site-weeks li:nth-child(4) .site-week', 'sc-week4', 'opacity'], ['.scenes .site-weeks li:nth-child(4) .site-stage', 'sc-stage4', 'clip-path']]],
  ['', '.scenes body.site .site-xolo-done', .97, [['.scenes body.site .site-xolo-done', 'sc-x-done', 'transform']]],
  [phoneContext, '.scenes body.site :is(.site-words, .site-process) .site-intro p', .02, [['.scenes body.site :is(.site-words, .site-process) .site-intro p', 'sc-lead', 'opacity']]],
  [phoneContext, '.scenes .site-weeks li:nth-child(1)', .14, [['.scenes .site-weeks li:nth-child(1) .site-week', 'sc-week1-phone', 'opacity'], ['.scenes .site-weeks li:nth-child(1) .site-stage', 'sc-stage1-phone', 'clip-path']]]
];

function propertyAt(frames, name, property, at, rule = 'scene property') {
  const value = keyframeValue(frames, name, property, at);
  assert.ok(value, `${name}: ${rule} rests on a keyframe plateau`);
  return value.replace(/\s*!important$/, '');
}

function declarationAt(parsed, context, selector, property) {
  const values = parsed
    .filter(item => item.context.map(cssSpace).join(' > ') === context && cssSpace(item.selector) === selector)
    .flatMap(item => declarations(item.body).filter(declaration => declaration.property === property).map(declaration => declaration.value));
  assert.ok(values.length, `${selector}: ${property} is declared`);
  return values;
}

// Every motion assignment is frozen by condition and carrier. An extra selector
// cannot override a readable step without an explicit contract change.
const motionAssignments = [
  ["",":where(.scenes [data-move], .scenes [data-moves] > *, .scenes [data-moves] > g > *)","none"],
  ["",".scenes .site-words li:nth-child(1)","sc-say1"],
  ["",".scenes .site-words li:nth-child(1) del","sc-cut1"],
  ["",".scenes .site-words li:nth-child(1) ins","sc-new1"],
  ["",".scenes .site-words li:nth-child(2)","sc-say2"],
  ["",".scenes .site-words li:nth-child(2) del","sc-cut2"],
  ["",".scenes .site-words li:nth-child(2) ins","sc-new2"],
  ["",".scenes .site-words li:nth-child(3)","sc-say3"],
  ["",".scenes .site-words li:nth-child(3) del","sc-cut3"],
  ["",".scenes .site-words li:nth-child(3) ins","sc-new3"],
  ["",".scenes body.site .site-build-copy","sc-copy"],
  ["",".scenes .site-build-copy li:nth-child(1)","sc-step1"],
  ["",".scenes .site-build-copy li:nth-child(2)","sc-step2"],
  ["",".scenes .site-build-copy li:nth-child(3)","sc-step3"],
  ["",".scenes .site-build-copy li:nth-child(4)","sc-step4"],
  ["",".scenes body.site .site-stack","sc-stack"],
  ["",".scenes .site-layer path","sc-draw"],
  ["",".scenes .site-layer-photo","sc-photo"],
  ["",".scenes .site-layer-grid","sc-grid"],
  ["",".scenes .site-layer-words","sc-words"],
  ["",".scenes .site-layer-parts","sc-parts"],
  ["",".scenes body.site .site-live","sc-live"],
  ["",".scenes .site-live > div","sc-page"],
  ["",".scenes body.site .site-build-done","sc-done"],
  ["",".scenes body.site .site-shot img","sc-shot"],
  ["",".scenes .site-case-phone","sc-phone"],
  ["",".scenes .site-case h2","sc-name"],
  ["",".scenes .site-case:nth-child(even) h2","sc-name-back"],
  ["",".scenes .site-price-huge > span","sc-price"],
  ["",".scenes .site-voice span","sc-voice"],
  ["",".scenes .site-weeks li:nth-child(1) .site-week","sc-week1"],
  ["",".scenes .site-weeks li:nth-child(2) .site-week","sc-week2"],
  ["",".scenes .site-weeks li:nth-child(3) .site-week","sc-week3"],
  ["",".scenes .site-weeks li:nth-child(4) .site-week","sc-week4"],
  ["",".scenes .site-weeks li:nth-child(2) .site-stage","sc-stage2"],
  ["",".scenes .site-weeks li:nth-child(3) .site-stage","sc-stage3"],
  ["",".scenes .site-weeks li:nth-child(4) .site-stage","sc-stage4"],
  ["",".scenes .site-process del","sc-pcut"],
  ["",".scenes .site-process ins","sc-pnew"],
  ["",".scenes .site-swatches i","sc-swatch"],
  ["",".scenes .site-stage [data-moves] :is(rect, path)","sc-plan"],
  ["@media (max-width: 719px)",".scenes body.site :is(.site-words, .site-process) .site-intro p","sc-lead"],
  ["@media (max-width: 719px)",".scenes .site-words li:nth-child(1)","sc-say1-phone"],
  ["@media (max-width: 719px)",".scenes .site-words li:nth-child(1) del","sc-cut1-phone"],
  ["@media (max-width: 719px)",".scenes .site-words li:nth-child(1) ins","sc-new1-phone"],
  ["@media (max-width: 719px)",".scenes .site-weeks li:nth-child(1) .site-week","sc-week1-phone"],
  ["@media (max-width: 719px)",".scenes .site-weeks li:nth-child(1) .site-stage","sc-stage1-phone"],
  ["",".scenes .site-xolo .site-xolo-scene","sc-x-scene"],
  ["",".scenes .site-xolo .site-xolo-dog","sc-x-dog"],
  ["",".scenes .site-xolo .site-xolo-line","none"],
  ["",".scenes .site-xolo-en","sc-x-en"],
  ["",".scenes .site-xolo-es","sc-x-es"],
  ["",".scenes .site-xolo .site-xolo-top","sc-x-top"],
  ["",".scenes .site-xolo-wall li:nth-child(1)","sc-x-wall1"],
  ["",".scenes .site-xolo-wall li:nth-child(2)","sc-x-wall2"],
  ["",".scenes .site-xolo-wall li:nth-child(3)","sc-x-wall3"],
  ["",".scenes .site-xolo-wall li:nth-child(4)","sc-x-wall4"],
  ["",".scenes .site-xolo-cans li","sc-x-rise1"],
  ["",".scenes .site-xolo-cans li > div","sc-x-can"],
  ["",".scenes .site-xolo-cans li:nth-child(1)","sc-x-rise1"],
  ["",".scenes .site-xolo-cans li:nth-child(2)","sc-x-rise2"],
  ["",".scenes .site-xolo-cans li:nth-child(3)","sc-x-rise3"],
  ["",".scenes .site-xolo-cans li:nth-child(4)","sc-x-rise4"],
  ["",".scenes .site-xolo .site-xolo-live","sc-x-live"],
  ["",".scenes .site-xolo-live > div","sc-x-page"],
  ["",".scenes body.site .site-xolo-done","sc-x-done"],
  ["@media (max-width: 719px), (max-aspect-ratio: 4/5)",".scenes .site-xolo-cans li > div","sc-x-can-phone"],
  ["",".scenes .site-path h3","sc-path"],
  ["",".scenes .site-xolo-still .site-xolo-en","none"],
  ["",".scenes .site-xolo-still .site-xolo-cans li","none"],
  ["",".scenes .site-xolo-still .site-xolo-cans li > div","sc-x-stand"]
];

function checkSceneAnchors(parsed) {
  const frames = new Map(parsed.filter(rule => /^@keyframes sc-/.test(rule.selector)).map(rule => [rule.selector.split(/\s+/)[1], rule]));
  const anchors = [];
  for (const rule of parsed) {
    if (rule.selector.startsWith('@') || rule.body.includes('{') || rule.context.some(entry => entry.startsWith('@keyframes'))) continue;
    const entry = declarations(rule.body).find(item => item.property === '--at');
    if (entry) anchors.push({ context: rule.context.map(cssSpace).join(' > '), selector: cssSpace(rule.selector), at: Number(entry.value) });
  }
  const expected = sceneAnchorSpecs.map(([context, selector, at]) => `${context}|${selector}|${at}`).sort();
  assert.deepEqual(anchors.map(anchor => `${anchor.context}|${anchor.selector}|${anchor.at}`).sort(), expected, 'scene anchors are the literal readable steps for desktop and phone');
  for (const [context, selector, at, carriers] of sceneAnchorSpecs) {
    assert.ok(Number.isFinite(at) && at > 0 && at < 1, `${selector}: scene anchor is a progress fraction`);
    for (const [carrier, animation, property] of carriers) {
      assert.deepEqual(declarationAt(parsed, context, carrier, '--m'), [animation], `${selector}: ${carrier} carries only ${animation}`);
      const shown = propertyAt(frames, animation, property, at, 'step');
      const expectedValue = property === 'opacity' ? '1' : property === 'background-size' ? 'calc(100% + 2em) 100%' : property === 'clip-path' ? 'inset(0)' : 'none';
      assert.equal(shown, expectedValue, `${selector}: ${carrier} is fully shown at --at`);
    }
  }
  // The first sentence keeps its .27 readable anchor on phones, while its
  // animation names change under the phone condition.
  assert.deepEqual(declarationAt(parsed, phoneContext, '.scenes .site-words li:nth-child(1)', '--m'), ['sc-say1-phone'], 'phone first sentence uses only its phone animation');
  assert.deepEqual(declarationAt(parsed, phoneContext, '.scenes .site-words li:nth-child(1) ins', '--m'), ['sc-new1-phone'], 'phone first inserted sentence uses only its phone animation');
  assert.equal(propertyAt(frames, 'sc-say1-phone', 'opacity', .27, 'phone first sentence'), '1', 'phone first sentence is shown at .27');
  assert.equal(propertyAt(frames, 'sc-cut1', 'background-size', .27, 'desktop first deletion'), '100% .4em', 'desktop first deletion is complete at .27');
  assert.equal(propertyAt(frames, 'sc-cut1-phone', 'background-size', .27, 'phone first deletion'), '100% .4em', 'phone first deletion is complete at .27');
  assert.equal(propertyAt(frames, 'sc-new1-phone', 'background-size', .27, 'phone first inserted sentence'), 'calc(100% + 2em) 100%', 'phone first inserted sentence is complete at .27');
  const assignments = parsed.filter(rule => !rule.body.includes('{')).flatMap(rule => declarations(rule.body).filter(item => item.property === '--m').map(item => [rule.context.map(cssSpace).join(' > '), cssSpace(rule.selector), item.value]));
  assert.deepEqual(assignments, motionAssignments, 'literal motion assignments: no unlisted carrier or condition override');
}

const leavingAnimations = new Set(['sc-say1', 'sc-say1-phone', 'sc-say2', 'sc-lead', 'sc-copy', 'sc-step1', 'sc-step2', 'sc-step3', 'sc-grid', 'sc-week1', 'sc-week1-phone', 'sc-week2', 'sc-week3', 'sc-x-en']);
const stayingAnimations = new Set([
  'sc-cut1', 'sc-cut1-phone', 'sc-cut2', 'sc-cut3', 'sc-done', 'sc-draw', 'sc-jess', 'sc-live', 'sc-name', 'sc-name-back', 'sc-new1', 'sc-new1-phone', 'sc-new2', 'sc-new3', 'sc-page', 'sc-parts', 'sc-path', 'sc-pcut', 'sc-phone', 'sc-photo', 'sc-plan', 'sc-pnew', 'sc-price', 'sc-say3', 'sc-shot', 'sc-stack', 'sc-stage1-phone', 'sc-stage2', 'sc-stage3', 'sc-stage4', 'sc-step4', 'sc-swatch', 'sc-voice', 'sc-week4', 'sc-words', 'sc-x-can', 'sc-x-can-phone', 'sc-x-dog', 'sc-x-done', 'sc-x-es', 'sc-x-live', 'sc-x-page', 'sc-x-rise1', 'sc-x-rise2', 'sc-x-rise3', 'sc-x-rise4', 'sc-x-scene', 'sc-x-stand', 'sc-x-top', 'sc-x-wall1', 'sc-x-wall2', 'sc-x-wall3', 'sc-x-wall4'
]);
const writtenAnimations = new Set(['sc-new1', 'sc-new2', 'sc-new3', 'sc-new1-phone', 'sc-pnew']);
const penAnimations = new Set(['sc-cut1', 'sc-cut2', 'sc-cut3', 'sc-cut1-phone', 'sc-pcut']);
// These motions intentionally finish away from `none`: the last value is the
// settled position within its own frame or the visual depth of its layer.
const stayingTransformEndValues = new Map([
  ['sc-jess', 'translateY(9%) scale(1.05)'],
  ['sc-page', 'translateY(-44%)'],
  ['sc-phone', 'translateY(-26%)'],
  ['sc-shot', 'translateY(calc(-58% + 58cqh))'],
  ['sc-words', 'translateZ(2px)'],
  ['sc-parts', 'translateZ(3px)'],
  ['sc-x-page', 'translateY(min(0px, calc(-100% + 100svh)))']
]);

function keyframeDeclarations(frame) {
  const values = [];
  for (const step of rules(frame.body)) for (const percentage of step.selector.split(',')) {
    const token = percentage.trim();
    const at = token === 'from' ? 0 : token === 'to' ? 1 : Number(token.replace(/%$/, '')) / 100;
    assert.ok(Number.isFinite(at), `${frame.selector}: keyframe percentage`);
    for (const declaration of declarations(step.body)) values.push({ at, ...declaration });
  }
  return values;
}

function insetIsOpen(value) {
  if (value === 'none') return true;
  const match = value.match(/^inset\((.*)\)$/);
  if (!match) return false;
  return match[1].split('/')[0].trim().split(/\s+/).every(part => {
    const number = Number(part.replace(/(?:px|%|em|rem|vh|vw|svh|svw)$/, ''));
    return Number.isFinite(number) && number <= 0;
  });
}

function isZeroTranslation(value) {
  const number = String.raw`[+-]?(?:0(?:\.0+)?|\.0+)`;
  const length = String.raw`${number}(?:px|cm|mm|q|in|pt|pc|em|ex|cap|ch|ic|rem|rex|rcap|rch|ric|lh|rlh|(?:s|l|d)?v(?:w|h|i|b|min|max)|cq(?:w|h|i|b|min|max))?`;
  const distance = String.raw`(?:${length}|${number}%)`;
  return new RegExp(
    String.raw`^translate(?:x|y)\(\s*${distance}\s*\)$|^translatez\(\s*${length}\s*\)$|^translate\(\s*${distance}\s*(?:,\s*${distance}\s*)?\)$|^translate3d\(\s*${distance}\s*,\s*${distance}\s*,\s*${length}\s*\)$`
  ).test(value);
}

function checkKeyframeEnds(parsed) {
  const frames = parsed.filter(rule => /^@keyframes sc-/.test(rule.selector));
  assert.deepEqual(new Set(frames.map(frame => frame.selector.split(/\s+/)[1])), new Set([...leavingAnimations, ...stayingAnimations]), 'scroll animations are classified deliberately as leaving or staying');
  for (const frame of frames) {
    const name = frame.selector.split(/\s+/)[1];
    const values = keyframeDeclarations(frame);
    const properties = new Set(values.map(value => value.property));
    const terminal = values.filter(value => value.at === 1);
    if (stayingAnimations.has(name) && properties.has('transform')) {
      const transformEnd = terminal.filter(value => value.property === 'transform');
      assert.equal(transformEnd.length, 1, `${name}: transform has exactly one 100% or to state`);
      const end = transformEnd[0].value;
      assert.ok(end === 'none' || isZeroTranslation(end) || stayingTransformEndValues.get(name)?.toLowerCase() === end, `${name}: transform ends in place`);
    }
    assert.ok(terminal.length || (properties.size === 1 && properties.has('transform')), `${name}: non-transform animation has a 100% or to state`);
    for (const property of ['opacity', 'clip-path', 'background-size', 'stroke-dashoffset']) {
      if (!properties.has(property)) continue;
      const end = terminal.filter(value => value.property === property);
      assert.ok(end.length, `${name}: ${property} has a 100% or to state`);
      for (const value of end) {
        if (property === 'opacity') {
          if (leavingAnimations.has(name)) continue;
          assert.equal(value.value, '1', `${name}: opacity ends shown`);
        } else if (property === 'clip-path') {
          assert.ok(insetIsOpen(value.value), `${name}: clip-path ends open`);
        } else if (property === 'background-size') {
          if (writtenAnimations.has(name)) assert.equal(value.value, 'calc(100% + 2em) 100%', `${name}: written text ends at its full soft width`);
          else if (name === 'sc-voice') assert.equal(value.value.split(',')[0], 'calc(100% + 2em) 100%', 'sc-voice: first text layer ends at its full soft width');
          else {
            assert.ok(penAnimations.has(name), `${name}: background-size end is classified deliberately`);
            assert.equal(value.value, '100% .4em', `${name}: pen stroke ends fully drawn`);
          }
        } else assert.equal(value.value, '0', `${name}: stroke ends fully drawn`);
      }
    }
    if (leavingAnimations.has(name)) {
      const opacity = values.filter(value => value.property === 'opacity').sort((left, right) => left.at - right.at);
      assert.ok(opacity.some((value, index) => index > 0 && opacity[index - 1].value === '1' && value.value === '1' && opacity[index - 1].at < value.at), `${name}: leaving animation has an opaque interval`);
    }
  }
}

function noticeCSS(source) {
  const array = source.match(/css\.textContent\s*=\s*(\[[\s\S]*?\])\.join\(''\)/)?.[1];
  assert.ok(array, 'cookie notice has a readable CSS literal');
  return runInNewContext(array, {}, { timeout: 1000 }).join('');
}

function checkPrintCSS(parsed) {
  const printDeclaration = (selector, property, value) => {
    const found = parsed.some(rule =>
      rule.context.map(cssSpace).join(' > ') === condition('@media print') &&
      selectorList(rule.selector).includes(selector) &&
      declarations(rule.body).some(declaration => declaration.property === property && declaration.value === value)
    );
    assert.ok(found, `print: ${selector} keeps ${property}: ${value}`);
  };
  printDeclaration('.site-bar', 'display', 'none !important');
  printDeclaration('#gk-cb', 'display', 'none !important');
  for (const selector of ['body.site .site-edit :is(ins, del)', 'body.site .site-close h2']) {
    printDeclaration(selector, 'transition', 'none !important');
    printDeclaration(selector, 'animation', 'none !important');
  }
  printDeclaration('body.site .pen-wait del:not(.scenes [data-move])', 'background-size', '100% .4em');
  printDeclaration('body.site .pen-wait ins:not(.scenes [data-move])', 'opacity', '1');
  printDeclaration('body.site .site-close .pen-wait h2', 'clip-path', 'none');
}

function checkNoSiteJSCSS(parsed) {
  const value = (selector, label) => {
    const rule = parsed.find(item => item.context.map(cssSpace).join(' > ') === condition('@media (max-width: 1099px)') && cssSpace(item.selector) === selector);
    const declaration = rule && declarations(rule.body).find(item => item.property === 'display');
    assert.ok(declaration, label);
    return declaration.value;
  };
  assert.equal(value('.no-site-js .site-menu', 'no-site-js: phone menu stays open'), 'flex', 'no-site-js: phone menu stays open');
  assert.equal(value('.no-site-js .site-menu-toggle', 'no-site-js: phone menu button is gone'), 'none', 'no-site-js: phone menu button is gone');
}

function checkMotionCSS(css, consentSource = read('cookie-consent.js')) {
  const parsed = rules(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  const frames = parsed.filter(rule => /^@keyframes sc-/.test(rule.selector));
  const motionFrames = new Map(frames.map(frame => [frame.selector.split(/\s+/)[1], frame]));
  const declared = new Set(frames.map(rule => rule.selector.split(/\s+/)[1]));
  const used = new Set([...css.matchAll(/(?:--m\s*:\s*|animation\s*:\s*)(sc-[\w-]+)/g)].map(match => match[1]));
  assert.deepEqual([...declared].sort(), [...used].sort(), 'all scroll keyframes declared and used');
  for (const frame of frames) for (const step of rules(frame.body)) {
    for (const declaration of step.body.split(';').filter(value => value.trim())) {
      const property = declaration.slice(0, declaration.indexOf(':')).trim();
      assert.ok(scrollKeyframeProperties.includes(property), 'scroll keyframes only approved properties');
    }
  }
  const scPathMessage = 'sc-path: starts no further out than -3vw and stands still from 20%';
  const scPathTransforms = keyframeDeclarations(motionFrames.get('sc-path')).filter(value => value.property === 'transform');
  const scPathStart = scPathTransforms.find(value => value.at === 0)?.value;
  const scPathDistance = /^translatex\(\s*(-?(?:\d+(?:\.\d+)?|\.\d+))vw\s*\)$/i.exec(scPathStart);
  assert.ok(scPathDistance && Number(scPathDistance[1]) >= -3, scPathMessage);
  assert.ok(keyframeValue(motionFrames, 'sc-path', 'transform', .2) === 'none' && scPathTransforms.filter(value => value.at >= .2).every(value => value.value === 'none'), scPathMessage);
  checkHidingRules([...parsed, ...rules(noticeCSS(consentSource))]);
  checkKeyframeEnds(parsed);
  checkSceneAnchors(parsed);
  checkPrintCSS(parsed);
  checkNoSiteJSCSS(parsed);
  assert.match(css, /body\.site\s+\[hidden\]\s*\{\s*display:\s*none\s*!important\s*;/, 'hidden attribute wins display rules');
}

function checkXoloSpanishSize(css) {
  const sizes = rules(css.replace(/\/\*[\s\S]*?\*\//g, '')).filter(rule =>
    !rule.body.includes('{') && selectorList(rule.selector).some(selector => /\.site-xolo-es(?![\w-])/.test(selector))
  ).flatMap(rule => declarations(rule.body).filter(item => item.property === 'font-size').map(item => ({ ...item, context: rule.context })));
  assert.equal(sizes.length, 1, 'XOLO Spanish: exactly one font-size rule');
  assert.equal(sizes[0].value, '.88em', 'XOLO Spanish: font-size is .88em');
  assert.ok(!sizes[0].context.some(context => /^@media\b/i.test(context)), 'XOLO Spanish: font-size outside every media condition');
}

function checkFocus(css) {
  assert.match(css, /:where\(body\.site :focus-visible,[^{]+\{\s*outline: 3px solid var\(--teal\); outline-offset: 4px;/, 'teal focus ring on paper');
  assert.match(css, /:where\(body\.site \.site-deep :focus-visible, body\.site \.site-ink :focus-visible, \.site-header :focus-visible, \.site-footer :focus-visible, \.site-bar :focus-visible\)\s*\{\s*outline-color: var\(--gold-light\);/, 'light focus ring on dark fields');
  assert.match(css, /body\.site \.site-gold :focus-visible\s*\{\s*outline-color: var\(--ink\);/, 'ink focus ring on gold');
}

function checkSiteScriptFallback(html, name) {
  const scripts = elements(parseHTML(html)).filter(node => node.tag === 'script' && /^\/site\.js(?:\?|$)/.test(node.attrs.src ?? ''));
  for (const script of scripts) assert.equal(script.attrs.onerror, "document.documentElement.className='no-site-js'", `${name}: site.js has the no-script fallback handler`);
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
  const accept = (validate, before, mutate) => {
    validate(before);
    const after = mutate(before);
    assert.notEqual(after, before, 'positive mutation changes its fixture');
    validate(after);
  };
  const mutateHTML = change => html => {
    const tree = parseHTML(html);
    change(elements(tree), tree);
    return serialize(tree);
  };
  const css = read('site.css');
  checkXoloSpanishSize(css);
  const spanishSize = 'body.site .site-xolo-line .site-xolo-es { font-size: .88em; }';
  reject(checkXoloSpanishSize, css, value => value.replace(spanishSize, `@media (max-width: 719px) { ${spanishSize} }`), /XOLO Spanish: font-size outside every media condition/);
  reject(checkXoloSpanishSize, css, value => value + '\n' + spanishSize, /XOLO Spanish: exactly one font-size rule/);
  reject(checkXoloSpanishSize, css, value => value.replace(spanishSize, spanishSize.replace('.88em', '1em')), /XOLO Spanish: font-size is .88em/);
  checkMotionCSS(css);
  const motionFrames = rules(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  const draw = one(motionFrames, frame => frame.selector === '@keyframes sc-draw', 'sc-draw keyframes');
  assert.ok(!keyframeDeclarations(draw).some(value => value.property === 'transform'), 'sc-draw: staying motion without a transform is unaffected');
  const xLive = '@keyframes sc-x-live { 0%, 66% { transform: translateY(101%); animation-timing-function: cubic-bezier(.3, .7, .2, 1); } 80%, 100% { transform: none; } }';
  accept(checkMotionCSS, css, value => value.replace(xLive, '@keyframes sc-x-live { 100% { transform: none; } 0%, 66% { transform: translateY(101%); animation-timing-function: cubic-bezier(.3, .7, .2, 1); } 80% { transform: none; } }'));
  accept(checkMotionCSS, css, value => value.replace('80%, 100% { transform: none; }', '80%, to { transform: none; }'));
  for (const end of ['translateY(0)', 'translateX(.0%)', 'translate(0px, 0%)', 'translate3d(0%, 0px, 0)']) {
    accept(checkMotionCSS, css, value => value.replace('80%, 100% { transform: none; }', `80%, 100% { transform: ${end}; }`));
  }
  const scPath = '@keyframes sc-path { 0% { transform: translateX(-3vw); } 20%, 100% { transform: none; } }';
  reject(checkMotionCSS, css, value => value.replace(scPath, '@keyframes sc-path { 0% { transform: translateX(-5vw); } 20%, 100% { transform: none; } }'), /sc-path: starts no further out than -3vw and stands still from 20%/);
  reject(checkMotionCSS, css, value => value.replace(scPath, '@keyframes sc-path { 0% { transform: translateX(-3vw); } 45%, 100% { transform: none; } }'), /sc-path: starts no further out than -3vw and stands still from 20%/);
  const noticeSource = read('cookie-consent.js');
  reject(source => checkMotionCSS(css, source), noticeSource, value => value.replace('@media(max-width:560px)', '@media(max-width:561px)'), /literal allowlist/);
  reject(source => checkMotionCSS(css, source), noticeSource, value => value.replace('css.textContent = [', "css.textContent = ['body.site main { display: none; }',"), /literal allowlist/);
  checkFocus(css);
  reject(checkFocus, css, value => value.replace('outline: 3px solid var(--teal)', 'outline: 3px solid currentColor'), /teal focus ring/);
  reject(checkFocus, css, value => value.replace('outline-color: var(--gold-light)', 'outline-color: currentColor'), /light focus ring/);
  reject(checkFocus, css, value => value.replace('outline-color: var(--ink)', 'outline-color: currentColor'), /ink focus ring/);
  reject(checkMotionCSS, css, value => value.replace('@keyframes sc-price', '@keyframes sc-price-renamed'), /keyframes declared and used/);
  reject(checkMotionCSS, css, value => value.replace('--m: sc-step1;', '--m: temporary;').replace('--m: sc-step2;', '--m: sc-step1;').replace('--m: temporary;', '--m: sc-step2;'), /carries only/);
  for (const lang of ['en', 'de', 'fr']) {
    const right = lang === 'de' ? 'planet-scuba-travel-long-1600.webp' : 'planet-scuba-travel-long-en-1600.webp';
    const wrong = lang === 'de' ? 'planet-scuba-travel-long-en-1600.webp' : 'planet-scuba-travel-long-1600.webp';
    for (const tag of ['img', 'source']) reject(source => checkPlanetScubaPictures(source, lang), `<${tag} ${tag === 'img' ? 'src' : 'srcset'}="/assets/img/site/${right}">`, value => value.replace(right, wrong), /selected Planet Scuba screenshot language/);
  }
  reject(checkMotionCSS, css, value => value.replace('@keyframes sc-price {', '@keyframes sc-price { 0% { width: 1px; }'), /only approved properties/);
  reject(checkMotionCSS, css, value => value.replace('@keyframes sc-copy {', '@keyframes sc-copy { 0% { visibility: hidden; }'), /only approved properties/);
  reject(checkMotionCSS, css, value => value.replace('42%, 100% { clip-path: inset(-20% -6% -20% -6%); }', '42%, 100% { clip-path: inset(-20% 100% -20% -6%); }'), /sc-price: clip-path ends open/);
  reject(checkMotionCSS, css, value => value.replace('90%, 100% { clip-path: inset(0); }', '90%, 100% { clip-path: inset(0 100% 0 0); }'), /sc-stage4: clip-path ends open/);
  reject(checkMotionCSS, css, value => value.replace('58%, 100% { background-size: calc(100% + 2em) 100%, auto; }', '58%, 100% { background-size: 0 100%, auto; }'), /sc-voice: first text layer ends at its full soft width/);
  reject(checkMotionCSS, css, value => value.replace('38%, 63% { opacity: 1; transform: none; }', '38%, 63% { opacity: .4; transform: none; }'), /sc-say2: leaving animation has an opaque interval/);
  reject(checkMotionCSS, css, value => value.replace('42%, 100% { clip-path: inset(-20% -6% -20% -6%); }', '42% { clip-path: inset(-20% -6% -20% -6%); }'), /sc-price: non-transform animation has a 100% or to state/);
  reject(checkMotionCSS, css, value => value.replace('80%, 100% { transform: none; }', '80%, 100% { transform: translateY(101%); }'), /sc-x-live: transform ends in place/);
  reject(checkMotionCSS, css, value => value.replace('80%, 100% { transform: none; }', '80%, 100% { transform: translateY(0foo); }'), /sc-x-live: transform ends in place/);
  reject(checkMotionCSS, css, value => value.replace('80%, 100% { transform: none; }', '80% { transform: none; }'), /sc-x-live: transform has exactly one 100% or to state/);
  reject(checkMotionCSS, css, value => value.replace('80%, 100% { transform: none; }', '80%, 100% { transform: none; } to { transform: none; }'), /sc-x-live: transform has exactly one 100% or to state/);
  reject(checkMotionCSS, css, value => value + '\nbody.site main { display: none; }', /literal allowlist/);
  reject(checkMotionCSS, css, value => value + '\n.scenes body.site main { opacity: 0; }', /literal allowlist/);
  reject(checkMotionCSS, css, value => value + '\nbody.site main p { color: transparent; }', /literal allowlist/);
  reject(checkMotionCSS, css, value => value + '\n.site-menu { display: none !important; }', /literal allowlist|only \[hidden\]/);
  reject(checkMotionCSS, css, value => value + '\nbody.site main p { visibility: hidden; }', /literal allowlist/);
  reject(checkMotionCSS, css, value => value + '\nbody.site main p { clip-path: inset(100%); }', /literal allowlist/);
  reject(checkMotionCSS, css, value => value + '\n@media (max-width: 719px) { .scenes :is(.site-words, .site-process) .site-intro p { display: none; } }', /literal allowlist/);
  reject(checkMotionCSS, css, value => value.replace(/(\.scenes \.site-words li:nth-child\(2\) \{ --m: sc-say2; --at: )\.6/, '$1.5'), /scene anchors|inserted text is complete/);
  reject(checkMotionCSS, css, value => value.replace('--m: sc-step4; --at: .48;', '--m: sc-step4; --at: .8;'), /scene anchors|parent copy is fully shown at --at/);
  reject(checkMotionCSS, css, value => value.replace('--at: .27;', '--at: .32;'), /scene anchors|step is fully shown at --at/);
  for (const selector of ['.scenes .site-build-copy li:first-child', '.scenes .site-weeks li:first-child .site-week', '.scenes .site-weeks li:nth-child(2) .site-stage', '.site-xolo-done']) reject(checkMotionCSS, css, value => value + '\n' + selector + ' { --m: sc-step2; }', /literal motion assignments|carries only/);
  reject(checkMotionCSS, css, value => value.replaceAll('background-size: calc(100% + 2em) 100%;', 'background-size: 40% 100%;'), /written text ends at its full soft width|inserted text is complete at --at/);
  reject(checkMotionCSS, css, value => value.replace('25%, 100% { background-size: calc(100% + 2em) 100%; }', '25%, 100% { background-size: 100% 100%; }'), /sc-new1-phone: written text ends at its full soft width/);
  reject(checkMotionCSS, css, value => value.replace('25%, 100% { background-size: calc(100% + 2em) 100%; }', '25%, 100% { background-size: calc(100% - 2em) 100%; }'), /sc-new1-phone: written text ends at its full soft width/);
  reject(checkMotionCSS, css, value => value.replace('display: none !important;', 'display: block !important;'), /hidden attribute wins|literal allowlist/);
  const parseCSS = source => rules(source.replace(/\/\*[\s\S]*?\*\//g, ''));
  const removeLast = (source, needle) => {
    const index = source.lastIndexOf(needle);
    assert.ok(index >= 0, 'print mutation fixture exists');
    return source.slice(0, index) + source.slice(index + needle.length);
  };
  reject(source => checkNoSiteJSCSS(parseCSS(source)), css, value => value.replace('.no-site-js .site-menu { display: flex; min-height: 0; max-height: none; } ', ''), /no-site-js: phone menu stays open/);
  reject(source => checkPrintCSS(parseCSS(source)), css, value => removeLast(value, 'body.site .pen-wait ins:not(.scenes [data-move]) { opacity: 1; }'), /pen-wait ins/);
  reject(source => checkPrintCSS(parseCSS(source)), css, value => value.replace('.site-bar, #gk-cb { display: none !important; }', '#gk-cb { display: none !important; }'), /\.site-bar/);
  for (const file of coreFiles) {
    const html = read(file), page = file.split('/').at(-1).replace('.html', ''), lang = file.includes('/') ? file.split('/')[0] : 'en';
    const core = source => checkCore(source, page, lang);
    checkHead(html, true); checkFonts(html); core(html);
    if (page === 'index' || page === 'work') checkPlanetScubaPictures(html, lang);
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
    if (page === 'index' || page === 'websites') reject(core, html, mutateHTML(nodes => {
      const scene = nodes.find(node => node.attrs.id === (page === 'index' ? 'words' : 'process'));
      delete elements(scene).find(node => cls(node, 'site-intro') && node.tag === 'div').children.find(node => node.tag === 'p').attrs['data-move'];
    }), /phone scene introduction moves/);
    if (page === 'index') {
      reject(core, html, mutateHTML(nodes => { nodes.find(node => cls(node, 'site-xolo-stage')).attrs['aria-hidden'] = 'false'; }), /XOLO stage is decorative/);
      reject(core, html, mutateHTML(nodes => { nodes.find(node => cls(node, 'site-xolo-done')).attrs['aria-hidden'] = 'true'; }), /XOLO caption remains reachable/);
      reject(core, html, mutateHTML(nodes => { delete elements(nodes.find(node => cls(node, 'site-xolo-stage'))).find(node => node.tag === 'img').attrs.loading; }), /below-opening image lazy|XOLO scene image lazy/);
    }
    if ((page === 'index' || page === 'work') && lang === 'de') reject(source => checkPlanetScubaPictures(source, lang), html, mutateHTML(nodes => {
      const image = nodes.find(node => node.attrs['data-i18n'] === 'img.pst.wide'); image.attrs.srcset = '/assets/img/site/planet-scuba-travel-long-en-1600.webp';
    }), /selected Planet Scuba screenshot language/);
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
    if (name.endsWith('.html')) { checkHead(source, coreFiles.includes(name) || name === 'notes.html' || name.startsWith('notes/') || name === 'de/notes.html' || name.startsWith('de/notes/')); checkFonts(source); checkSiteScriptFallback(source, name); }
  }
  reject(source => checkImages(source, 'operators.html'), read('operators.html'), value => value + '<img src="https://images.unsplash.com/x">', /no outside images/);
  reject(source => checkImages(source, 'site.css'), css, value => value + '\np { background: url(https://outside.example/a.webp); }', /no outside images/);
  reject(source => checkImages(source, 'site.js'), read('site.js'), value => value + '\nimage.src = "https://outside.example/a.webp";', /no outside images/);
  reject(source => checkImages(source, 'work.html'), read('work.html'), value => value.replaceAll('planet-scuba-travel.com', 'planetscubatravel.com'), /wrong Planet Scuba/);
  reject(source => checkSiteScriptFallback(source, 'legal.html'), read('legal.html'), value => value.replace(" onerror=\"document.documentElement.className='no-site-js'\"", ''), /site\.js has the no-script fallback handler/);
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
