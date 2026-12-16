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
const struckCopy = {
  index: ['Welcome to our website. We offer innovative solutions.', 'Herzlich willkommen. Wir bieten innovative Lösungen.', 'Bienvenue. Nous proposons des solutions innovantes.'],
  websites: ['Please send us your texts by Friday.', 'Bitte senden Sie uns Ihre Texte bis Freitag.', 'Merci de nous envoyer vos textes d’ici vendredi.'],
  work: ['A selection of our exciting digital projects.', 'Eine Auswahl unserer spannendsten Projekte.', 'Une sélection de nos projets les plus passionnants.'],
  story: ['Passionate, results-driven team player.', 'Leidenschaftliche Macherin mit Hands-on-Mentalität.', 'Passionnée, dynamique et orientée résultats.'],
  ai: ['Unleash the power of AI.', 'Entfesseln Sie die Kraft der KI.', 'Libérez la puissance de l’IA.']
};
const fontHash = () => createHash('sha256').update(read('fonts.css')).digest('hex').slice(0, 10);
const sceneScript = node => node.tag === 'script' && /classList\s*\.\s*add\s*\(\s*['"]scenes['"]/.test(text(node));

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

function checkCore(html, page, lang) {
  const tree = parseHTML(html), nodes = elements(tree);
  assert.ok(!nodes.some(node => has(node, 'style')), 'core page has no inline style');
  const hero = one(nodes, node => node.attrs.id === 'hero', 'hero exists');
  const struck = one(elements(hero), node => cls(node, 'site-struck'), 'one struck hero');
  const intro = one(elements(struck), node => cls(node, 'site-vh'), 'struck accessible introduction');
  assert.ok(text(intro).trim(), 'struck accessible introduction text');
  const deletion = one(elements(struck), node => node.tag === 'del', 'struck deletion');
  assert.equal(text(deletion), struckCopy[page][languages.indexOf(lang)], 'literal localized struck sentence');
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

function checkMotionCSS(css) {
  const parsed = rules(css.replace(/\/\*[\s\S]*?\*\//g, ''));
  const frames = parsed.filter(rule => /^@keyframes sc-/.test(rule.selector));
  const declared = new Set(frames.map(rule => rule.selector.split(/\s+/)[1]));
  const used = new Set([...css.matchAll(/(?:--m\s*:\s*|animation\s*:\s*)(sc-[\w-]+)/g)].map(match => match[1]));
  assert.deepEqual([...declared].sort(), [...used].sort(), 'all scroll keyframes declared and used');
  for (const frame of frames) for (const step of rules(frame.body)) {
    for (const declaration of step.body.split(';').filter(value => value.trim())) {
      const property = declaration.slice(0, declaration.indexOf(':')).trim();
      assert.ok(['transform', 'opacity', 'visibility', 'clip-path', 'background-size', 'stroke-dashoffset', 'animation-timing-function'].includes(property), 'scroll keyframes only approved properties');
    }
  }
  for (const rule of parsed) {
    if (rule.selector.startsWith('@') || rule.context.some(value => value.startsWith('@keyframes')) || rule.body.includes('{')) continue;
    const hides = /(?:^|;)\s*(?:opacity\s*:\s*0(?:\s*!important)?\s*(?:;|$)|visibility\s*:\s*(?:hidden|collapse)|clip(?:-path)?\s*:\s*(?!none\b))/.test(rule.body);
    if (!hides) continue;
    // Commas inside :is()/:not() are not selector-list separators.
    const selectors = rule.selector.split(/,(?![^()]*\))/);
    for (const selector of selectors) assert.ok(/\.scenes\b|\.pen-wait\b|\.site-vh\b|\[hidden\]/.test(selector), 'hidden content scoped to scenes or pen');
  }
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
  checkFocus(css);
  reject(checkFocus, css, value => value.replace('outline: 3px solid var(--teal)', 'outline: 3px solid currentColor'), /teal focus ring/);
  reject(checkFocus, css, value => value.replace('outline-color: var(--gold-light)', 'outline-color: currentColor'), /light focus ring/);
  reject(checkFocus, css, value => value.replace('outline-color: var(--ink)', 'outline-color: currentColor'), /ink focus ring/);
  reject(checkMotionCSS, css, value => value.replace('@keyframes sc-price', '@keyframes sc-price-renamed'), /keyframes declared and used/);
  reject(checkMotionCSS, css, value => value.replace('@keyframes sc-price {', '@keyframes sc-price { 0% { width: 1px; }'), /only approved properties/);
  reject(checkMotionCSS, css, value => value + '\nbody.site main p { opacity: 0; }', /hidden content scoped/);
  reject(checkMotionCSS, css, value => value + '\nbody.site main p { visibility: hidden; }', /hidden content scoped/);
  reject(checkMotionCSS, css, value => value + '\nbody.site main p { clip-path: inset(100%); }', /hidden content scoped/);
  reject(checkMotionCSS, css, value => value.replace('display: none !important;', 'display: block !important;'), /hidden attribute wins/);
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
    reject(core, html, mutateHTML(nodes => { const struck = nodes.find(node => cls(node, 'site-struck')); elements(struck).find(node => node.tag === 'del').children = [{ type: 'text', value: lang === 'de' ? struckCopy[page][0] : 'Wrong sentence' }]; }), /localized struck sentence/);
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
