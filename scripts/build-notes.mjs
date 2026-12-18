#!/usr/bin/env node
/** GKC Notes: validation and deterministic EN/DE static pages. */
import { readFile, readdir, unlink, mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  escapeAttr, decode, parseHTML, serialize, translateTree, updateURLs, patchAlternates,
  patchPartial, setLocalizedPartialAriaCurrent, stampLocalAssetVersions
} from './build-lang-pages.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const langs = ['en', 'de'];
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const required = ['id', 'author', 'image'];
const languageRequired = ['slug', 'title', 'metaTitle', 'description', 'imageAlt', 'category'];
const text = value => typeof value === 'string' && Boolean(value.trim());

const fail = (article, field) => { throw new Error(`Notes article ${article || '(unknown)'}: ${field}`); };
const escapeJSON = value => JSON.stringify(value).replace(/</g, '\\u003c');
const cleanPath = value => value.replace(/^\/+|\/+$/g, '');
const dateValid = value => {
  if (!datePattern.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(`${value}T00:00:00Z`);
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};
const words = value => (decode(value.replace(/<[^>]*>/g, ' ')).match(/[\p{L}\p{N}]+(?:[’'-][\p{L}\p{N}]+)*/gu) ?? []).length;
const readingTime = value => Math.max(1, Math.round(words(value) / 220));
const minutes = (article, lang) => article.minutes ?? readingTime(article.body[lang]);
function visibleDate(value, lang) {
  const [year, month, day] = value.split('-').map(Number);
  const en = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const de = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  return lang === 'de' ? `${day}. ${de[month - 1]} ${year}` : `${day} ${en[month - 1]} ${year}`;
}
function noteRoute(article) { return { en: `/notes/${article.en.slug}`, de: `/de/notes/${article.de.slug}` }; }
const publishedNotes = notes => (notes.articles ?? []).filter(article => typeof article.date === 'string' && dateValid(article.date)).sort((a, b) => b.date.localeCompare(a.date));

/** The one route list used by headers, footers, URL rewriting and the sitemap. */
export function publishedNoteRoutes(notes) {
  const published = publishedNotes(notes);
  return published.length ? [{ en: '/notes', de: '/de/notes' }, ...published.map(noteRoute)] : [];
}

async function bodyFrom(root, article, lang, bodies) {
  const key = `${article.id}.${lang}`;
  if (bodies instanceof Map) return bodies.get(key);
  return readFile(path.join(root, 'scripts/notes', `${key}.html`), 'utf8');
}
function hasAsset(root, file, assets) {
  return assets instanceof Set ? assets.has(`assets/img/site/${file}`) : existsSync(path.join(root, 'assets/img/site', file));
}
export async function validateNotes(notes, { root = ROOT, bodies, assets } = {}) {
  if (!notes || typeof notes !== 'object' || typeof notes.signup !== 'boolean') throw new Error('Notes index: signup');
  for (const lang of langs) {
    if (!text(notes.forms?.[lang])) throw new Error(`Notes index: forms.${lang}`);
    for (const field of ['struck', 'h1', 'lead', 'linkedin', 'read', 'all', 'by', 'signup.h2', 'signup.text', 'metaTitle', 'description', 'minutes', 'struckLabel']) {
      if (!text(notes.ui?.[lang]?.[field])) throw new Error(`Notes index: ui.${lang}.${field}`);
    }
  }
  if (!Array.isArray(notes.articles)) throw new Error('Notes index: articles');
  const ids = new Set(), slugs = { en: new Set(), de: new Set() };
  for (const article of notes.articles) {
    const name = article?.id;
    for (const field of required) if (!text(article?.[field])) fail(name, field);
    if (ids.has(article.id)) fail(article.id, 'duplicate id');
    ids.add(article.id);
    if (article.date !== null && (typeof article.date !== 'string' || !dateValid(article.date))) fail(article.id, 'date');
    if (article.minutes !== undefined && !(Number.isInteger(article.minutes) && article.minutes >= 1 && article.minutes <= 60)) fail(article.id, 'minutes');
    article.body ??= {};
    for (const lang of langs) {
      for (const field of languageRequired) {
        if (!text(article[lang]?.[field])) fail(article.id, `${lang}.${field}`);
      }
      if (!/^[a-z0-9-]+$/.test(article[lang].slug)) fail(article.id, `${lang}.slug`);
      if (slugs[lang].has(article[lang].slug)) fail(article.id, `duplicate ${lang}.slug`);
      slugs[lang].add(article[lang].slug);
      try { article.body[lang] = await bodyFrom(root, article, lang, bodies); }
      catch { fail(article.id, `${lang}.body`); }
      if (typeof article.body[lang] !== 'string' || !article.body[lang].trim()) fail(article.id, `${lang}.body`);
    }
    for (const suffix of ['-2000.webp', '-900.webp', '-share-en.jpg', '-share-de.jpg']) {
      if (!hasAsset(root, article.image + suffix, assets)) fail(article.id, `picture${suffix}`);
    }
  }
  return notes;
}

export async function loadNotes(root = ROOT, options = {}) {
  let notes;
  try { notes = JSON.parse(await readFile(path.join(root, 'scripts/notes/index.json'), 'utf8')); }
  catch (error) { throw new Error(`Notes index: ${error.message}`); }
  return validateNotes(notes, { ...options, root });
}

function picture(article, lang, eager = false) {
  const a = article[lang];
  return `<picture><source media="(max-width: 719px)" srcset="/assets/img/site/${escapeAttr(article.image)}-900.webp" width="900" height="472"><img src="/assets/img/site/${escapeAttr(article.image)}-2000.webp" width="1953" height="1025" alt="${escapeAttr(a.imageAlt)}"${eager ? ' fetchpriority="high"' : ' loading="lazy"'}></picture>`;
}
function signup(notes, lang) {
  if (!notes.signup) return '';
  const ui = notes.ui[lang], form = escapeAttr(notes.forms[lang]);
  return `<section class="site-section site-note-signup" id="notes-signup" data-note-copy><div class="site-wrap site-faq"><div><h2 class="site-small">${escapeAttr(ui['signup.h2'])}</h2><p>${escapeAttr(ui['signup.text'])}</p></div><div class="gk-consent-gate" data-consent-src="https://link.gamperklimmek.com/widget/form/${form}" data-consent-title="${escapeAttr(ui['signup.h2'])}" data-consent-height="460" data-consent-id="inline-${form}" data-consent-form-id="${form}"></div></div></section>`;
}
function indexMain(notes, articles, lang) {
  const ui = notes.ui[lang];
  const first = articles[0];
  const cardText = article => `<p class="site-note-category">${escapeAttr(article[lang].category)}</p><h2>${escapeAttr(article[lang].title)}</h2><p class="site-note-summary">${escapeAttr(article[lang].description)}</p><p class="site-note-meta"><time datetime="${article.date}">${visibleDate(article.date, lang)}</time> <span>${minutes(article, lang)} ${escapeAttr(ui.minutes)}</span></p><span class="site-section-link">${escapeAttr(ui.read)}</span>`;
  const hero = `<section class="site-hero site-deep" id="hero"><div class="site-wrap site-edit"><p class="site-struck"><span class="site-vh" data-i18n="site.struck">${escapeAttr(ui.struckLabel)}</span> <del>${escapeAttr(ui.struck)}</del></p><h1>${escapeAttr(ui.h1)}</h1><div class="site-half site-note-intro"><p class="site-lead">${escapeAttr(ui.lead)}</p><div><a class="site-section-link" href="https://www.linkedin.com/in/jessicagamper/" target="_blank" rel="noopener">${escapeAttr(ui.linkedin)}</a></div></div></div></section>`;
  const feature = article => `<article class="site-note-first site-deep"><a href="${noteRoute(article)[lang]}">${picture(article, lang, true)}<div class="site-wrap">${cardText(article)}</div></a></article>`;
  const later = articles.slice(1).map(article => `<article class="site-note-row"><a href="${noteRoute(article)[lang]}"><img src="/assets/img/site/${escapeAttr(article.image)}-900.webp" width="900" height="472" loading="lazy" alt=""><div>${cardText(article)}</div></a></article>`).join('');
  return `<main id="main"><div data-note-copy>${hero}<section id="articles">${feature(first)}${later && `<div class="site-section site-wrap site-note-rows">${later}</div>`}</section></div>${signup(notes, lang)}{{close}}</main>`;
}
function articleMain(notes, article, lang) {
  const ui = notes.ui[lang];
  return `<main id="main"><article class="site-note-article" data-note-copy><header class="site-note-hero site-deep">${picture(article, lang, true)}<div class="site-wrap"><h1>${escapeAttr(article[lang].title)}</h1></div></header><div class="site-wrap"><p class="site-note-meta"><span>${escapeAttr(ui.by)} <a href="${lang === 'de' ? '/de/story' : '/story'}">${escapeAttr(article.author)}</a></span> <time datetime="${article.date}">${visibleDate(article.date, lang)}</time> <span>${minutes(article, lang)} ${escapeAttr(ui.minutes)}</span></p><div class="site-prose">${article.body[lang]}</div><a class="site-section-link" href="${lang === 'de' ? '/de/notes' : '/notes'}">${escapeAttr(ui.all)}</a></div></article>${signup(notes, lang)}{{close}}</main>`;
}
function noteJSONLD(notes, articles, article, lang, origin, route) {
  const organization = { '@type': 'ProfessionalService', '@id': `${origin}/#organization`, name: 'Gamper Klimmek Consulting', url: `${origin}/`, image: `${origin}/og-image.png`, logo: `${origin}/apple-touch-icon.png`, description: 'Website redesign, new websites and landing pages for owner-run businesses, plus AI coaching and implementation.', email: 'hello@gamperklimmek.com' };
  const post = value => ({ '@type': 'BlogPosting', headline: value[lang].title, description: value[lang].description, image: `${origin}/assets/img/site/${value.image}-share-${lang}.jpg`, datePublished: value.date, author: { '@type': 'Person', name: value.author, url: `${origin}${lang === 'de' ? '/de/story' : '/story'}` }, publisher: { '@id': organization['@id'] }, inLanguage: lang, mainEntityOfPage: { '@type': 'WebPage', '@id': `${origin}${noteRoute(value)[lang]}` } });
  return article ? { '@context': 'https://schema.org', '@graph': [organization, post(article)] } : { '@context': 'https://schema.org', '@graph': [organization, { '@type': 'Blog', name: notes.ui[lang].h1, description: notes.ui[lang].description, url: `${origin}${route[lang]}`, inLanguage: lang, blogPost: articles.map(post) }] };
}
function replaceMain(html, main) {
  const match = /<main\b[^>]*>[\s\S]*?<\/main>/.exec(html);
  if (!match) throw new Error('Notes template: main');
  return html.slice(0, match.index) + main + html.slice(match.index + match[0].length);
}
function replaceHead(html, { title, description, canonical, image, type, locale, ld }) {
  const content = value => (_, before, after) => before + escapeAttr(value) + after;
  html = html.replace(/<title>[\s\S]*?<\/title>/i, () => `<title>${escapeAttr(title)}</title>`)
    .replace(/(<meta name="description" content=")[^"]*(")/i, content(description))
    .replace(/(<link rel="canonical" href=")[^"]*(")/i, content(canonical))
    .replace(/(<meta property="og:type" content=")[^"]*(")/i, content(type))
    .replace(/(<meta property="og:title" content=")[^"]*(")/i, content(title))
    .replace(/(<meta property="og:description" content=")[^"]*(")/i, content(description))
    .replace(/(<meta property="og:url" content=")[^"]*(")/i, content(canonical))
    .replace(/(<meta property="og:locale" content=")[^"]*(")/i, content(locale))
    .replace(/(<meta property="og:image" content=")[^"]*(")/i, content(image))
    .replace(/(<meta name="twitter:title" content=")[^"]*(")/i, content(title))
    .replace(/(<meta name="twitter:description" content=")[^"]*(")/i, content(description))
    .replace(/(<meta name="twitter:image" content=")[^"]*(")/i, content(image))
    .replace(/<script type="application\/ld\+json">[\s\S]*?<\/script>/i, () => `<script type="application/ld+json">${escapeJSON(ld)}</script>`);
  return html;
}
async function stalePages(root, outputs) {
  const removed = [];
  for (const directory of ['', 'de']) {
    const folder = path.join(root, directory, 'notes');
    const index = path.join(root, directory, 'notes.html');
    const candidates = [index];
    if (existsSync(folder)) for (const name of await readdir(folder)) candidates.push(path.join(folder, name));
    for (const file of candidates) {
      if (outputs.has(path.relative(root, file))) continue;
      try { if ((await readFile(file, 'utf8')).includes('<!-- gkc-notes -->')) removed.push(file); }
      catch { /* absent entries are expected */ }
    }
  }
  return removed;
}

export async function renderNotes(options = {}) {
  const { root = ROOT, bodies, assets, meta, bindings, translations, header, footer } = options;
  const notes = options.notes ? await validateNotes(options.notes, { root, bodies, assets }) : await loadNotes(root, { bodies, assets });
  const routes = options.routes ?? publishedNoteRoutes(notes);
  const published = publishedNotes(notes);
  const outputs = new Map();
  if (!published.length) return { outputs, remove: await stalePages(root, outputs) };
  const shell = await readFile(path.join(root, 'story.html'), 'utf8');
  const records = [{ route: routes[0], article: null }, ...published.map((article, index) => ({ route: routes[index + 1], article }))];
  for (const { route, article } of records) for (const lang of langs) {
    const ui = notes.ui[lang], main = article ? articleMain(notes, article, lang) : indexMain(notes, published, lang);
    let html = patchPartial(patchPartial(shell, 'header', header, route, routes), 'footer', footer, route, routes);
    const close = /<section class="site-section site-close[\s\S]*?<\/section>\s*<\/main>/.exec(shell)?.[0]?.replace(/<\/main>\s*$/, '');
    if (!close) throw new Error('Notes template: close section');
    html = replaceMain(html, main.replace('{{close}}', close)).replace(/utm_content=story-(close|bar)/g, `utm_content=${route.en === '/notes' ? 'notes' : 'notes-article'}-$1`);
    const canonical = meta.origin + route[lang], title = article ? article[lang].metaTitle : ui.metaTitle, description = article ? article[lang].description : ui.description;
    const imageArticle = article ?? published[0], image = `${meta.origin}/assets/img/site/${imageArticle.image}-share-${lang}.jpg`;
    html = replaceHead(html, { title, description, canonical, image, type: article ? 'article' : 'website', locale: lang === 'de' ? 'de_CH' : 'en_CH', ld: noteJSONLD(notes, published, article, lang, meta.origin, route) });
    html = patchAlternates(html, route, meta.origin, routes);
    if (lang === 'de') {
      const tree = parseHTML(html), errors = new Set();
      translateTree(tree, lang, translations, meta, bindings, 'notes', errors);
      if (errors.size) throw new Error(`Notes translations:\n${[...errors].join('\n')}`);
      await updateURLs(tree, lang, meta, routes);
      setLocalizedPartialAriaCurrent(tree, lang, route, routes);
      html = serialize(tree).replace(/<html\b[^>]*>/i, tag => tag.replace(/\blang="[^"]*"/i, 'lang="de-CH"').replace(/>$/, ' data-static-lang="de">'));
    }
    html = `<!-- gkc-notes -->\n${await stampLocalAssetVersions(html, meta.origin)}`;
    outputs.set(`${cleanPath(route[lang]) || 'notes'}.html`, html);
  }
  for (const name of outputs.keys()) {
    const target = path.join(root, name);
    if (existsSync(target) && !(await readFile(target, 'utf8')).includes('<!-- gkc-notes -->')) throw new Error(`Notes output collision: ${name}`);
  }
  return { outputs, remove: await stalePages(root, outputs) };
}

export async function buildNotes(options = {}) {
  const root = options.root ?? ROOT, result = await renderNotes({ ...options, root });
  if (options.write === false) return result;
  for (const [name, content] of result.outputs) {
    const target = path.join(root, name);
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, content);
  }
  for (const file of result.remove) await unlink(file);
  return result;
}
