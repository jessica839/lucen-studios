#!/usr/bin/env node
import assert from 'node:assert/strict';
import { parseHTML, serialize, decode, rewriteURL, rewriteSrcset, rewriteCSS, patchAlternates, translateTree, localizeAction } from './build-lang-pages.mjs';

assert.equal(decode('r&eacute;servations, client&egrave;le, Verk&auml;ufe, &Uuml; &Ouml; &Eacute;'), 'réservations, clientèle, Verkäufe, Ü Ö É', 'named accents retain their letters and case');
assert.equal(decode('one&period;two&excl;three&quest;four&#46;five&#x21;'), 'one.two!three?four.five!', 'named and numeric sentence punctuation');
assert.equal(decode('a&Tab;b&NewLine;c&emsp13;d'), 'a\tb\nc\u2004d', 'named whitespace including digit-bearing names');

const fragment = '<!-- <p data-i18n="missing">ignore > this</p> --><div title="a > b &amp; &quot;c&quot;"><input placeholder="a > b"><img src="x.png"><br><span>visible</span><script>if (x < 3) text = "<p>not markup</p>";</script><style>/* <b> */ p::after { content: ">"; }</style></div>';
const parsed = parseHTML(fragment);
assert.equal(parsed.children[1].attrs.title, 'a > b & "c"');
assert.equal(parsed.children[1].children[3].children[0].value, 'visible');
assert.equal(serialize(parsed), fragment.replaceAll('a > b', 'a &gt; b'));
assert.equal(serialize(parseHTML('<input data-i18n="x" data-i18n-attr="placeholder" placeholder="a &lt; b">')), '<input data-i18n="x" data-i18n-attr="placeholder" placeholder="a &lt; b">');
assert.throws(() => parseHTML('<!-- unfinished'), /comment/);
assert.throws(() => parseHTML('<div title="unfinished>'), /tag/);
const origin = 'https://www.gamperklimmek.com';
const rewrite = (s, navigation = false) => rewriteURL(s, 'de', ['index', 'work', 'legal'], origin, navigation);
assert.equal(rewrite('../styles.css?v=2'), '/styles.css?v=2');
assert.equal(rewrite('legal.html?tab=privacy#cookies', true), '/de/legal?tab=privacy#cookies');
assert.equal(rewrite(origin + '/work', true), '/de/work');
assert.equal(rewrite('index.html#newsletter', true), '/de#newsletter');
assert.equal(rewrite('resources.html#cases', true), '/resources.html#cases');
for (const value of ['#contact', '?tab=1', '//cdn.example.com/x.js', 'https://example.com/work', 'mailto:a@example.com', 'tel:+4141', 'data:image/png;base64,abc']) assert.equal(rewrite(value, true), value);
assert.equal(rewriteSrcset('small.jpg 480w, big.jpg 2x', rewrite), '/small.jpg 480w, /big.jpg 2x');
assert.equal(rewriteSrcset('data:image/png;base64,abc 1x, large.png 2x', rewrite), 'data:image/png;base64,abc 1x, /large.png 2x');
assert.equal(rewriteCSS('background:url("img/hero.jpg"); mask:url(#mask); src:url(https://cdn.example.com/font.woff2)', rewrite), 'background:url("/img/hero.jpg"); mask:url(#mask); src:url(https://cdn.example.com/font.woff2)');
const en = '<html><head><title>Unchanged</title></head><body>English</body></html>';
const patched = patchAlternates(en, 'index', origin);
assert.equal(patchAlternates(patched, 'index', origin), patched);
assert.ok(patched.includes('hreflang="de" href="https://www.gamperklimmek.com/de"'));
const tree = parseHTML('<body><button data-i18n="menu" data-i18n-attr="aria-label"><span>✓</span></button><input data-i18n-ph="name"><p data-i18n="copy">English <em>copy</em></p><p data-i18n="missing">Missing</p><p>Unmarked English</p></body>');
const errors = new Set();
translateTree(tree, 'de', { de: { menu: 'Menü "öffnen" >', name: 'Name & Firma', copy: 'Deutscher <em>Text</em>' } }, { allowlist: [] }, { text: {} }, 'fixture', errors);
const translated = serialize(tree);
assert.ok(translated.includes('aria-label="Menü &quot;öffnen&quot; &gt;"><span>✓</span></button>'), 'Attribute translation must not replace children');
assert.ok(translated.includes('placeholder="Name &amp; Firma"'));
assert.ok(translated.includes('<p data-i18n="copy">Deutscher <em>Text</em></p>'));
assert.deepEqual([...errors], ['fixture/de: missing translation missing', 'fixture/de: text outside data-i18n: Unmarked English']);
console.log('HTML parser and URL regression checks OK.');

const selfCheck = 'https://check.gamperklimmek.com/?utm_content=home-check&source=footer#results';
for (const [lang, expected] of [
  ['en', selfCheck],
  ['de', 'https://check.gamperklimmek.com/de?utm_content=home-check-de&source=footer#results'],
  ['fr', 'https://check.gamperklimmek.com/?utm_content=home-check-fr&source=footer#results']
]) {
  const localized = localizeAction(selfCheck, lang);
  assert.equal(localized, expected, `self-check ${lang}: path, query, hash and location`);
  assert.equal(localizeAction(localized, lang), expected, `self-check ${lang}: idempotent`);
}
for (const lang of ['en', 'de', 'fr']) {
  for (const href of ['https://check.gamperklimmek.com/unknown?utm_content=home#keep', 'https://check.gamperklimmek.com/de/unknown?utm_content=home#keep', 'https://check.gamperklimmek.com/de/?utm_content=home#keep']) {
    assert.equal(localizeAction(href, lang), href, `self-check ${lang}: unknown path untouched`);
  }
}
assert.equal(localizeAction('https://check.gamperklimmek.com/?foo=bar#keep', 'de'), 'https://check.gamperklimmek.com/de?foo=bar#keep', 'no invented utm_content');
assert.equal(localizeAction('https://audit.gamperklimmek.com/?utm_content=home-check#keep', 'de'), 'https://audit.gamperklimmek.com/de/?utm_content=home-check-de#keep', 'website check retains its distinct DE path');
console.log('Self-check action localization: EN/DE/FR, unknown paths and second runs OK.');
