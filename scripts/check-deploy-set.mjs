#!/usr/bin/env node
// Model the next commit, including new unignored files, rather than the working directory.
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { parseHTML, rewriteSrcset, decode } from './build-lang-pages.mjs';
import { publishedNoteRoutes } from './build-notes.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const lines = readFileSync(path.join(root, '.vercelignore'), 'utf8').trim().split(/\r?\n/);
if (lines[0] !== '/*' || lines.slice(1).some(line => !/^!\/[\w.-]+$/.test(line))) {
  throw new Error('.vercelignore must start with /* and contain only !/name allowlist entries');
}
const allowed = lines.slice(1).map(line => line.slice(2));
const candidates = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean);
const deleted = new Set(execFileSync('git', ['ls-files', '--deleted', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(Boolean));
const deploy = new Set(candidates.filter(file => !deleted.has(file) && allowed.some(name => file === name || file.startsWith(name + '/'))));
const failures = new Set();
const notes = JSON.parse(readFileSync(path.join(root, 'scripts/notes/index.json'), 'utf8'));
const noteRoutes = publishedNoteRoutes(notes);
for (const pair of noteRoutes) for (const route of Object.values(pair)) {
  const file = route.slice(1) + '.html';
  if (!deploy.has(file)) failures.add(`Notes page is outside deploy set: ${file}`);
}
for (const article of notes.articles.filter(article => article.date !== null)) {
  for (const suffix of ['-2000.webp', '-900.webp', '-share-en.jpg', '-share-de.jpg']) {
    const file = `assets/img/site/${article.image}${suffix}`;
    if (!deploy.has(file)) failures.add(`Notes picture is outside deploy set: ${file}`);
  }
}
if (allowed.includes('scripts')) failures.add('scripts/** must remain outside deploy set');
for (const file of deploy) {
  // vercel.json is allowed: Vercel consumes it as config and does not serve it as a file.
  if (/\.(md|docx|jsx)$/i.test(file) || /(^|\/)package[^/]*\.json$/i.test(file) || file.startsWith('scripts/')) failures.add(`Forbidden deployed file: ${file}`);
  if (!existsSync(path.join(root, file))) failures.add(`Tracked deploy file is missing: ${file}`);
}
const deployedContents = new Map([...deploy]
  .filter(file => /\.html$/i.test(file) || file === 'sitemap.xml')
  .filter(file => existsSync(path.join(root, file)))
  .map(file => [file, readFileSync(path.join(root, file), 'utf8')]));
let references = 0, sitemapCount = 0, scanned = 0;
const hosts = new Set(['www.gamperklimmek.com', 'gamperklimmek.com']);

/**
 * A Notes index is deliberately absent until at least one article is published.
 * Keep stale output and unguarded links from making that unpublished content public.
 */
export function unpublishedNotesFailures(files, contents, publishedArticles) {
  const publishedCount = Array.isArray(publishedArticles) ? publishedArticles.length : Number(publishedArticles);
  if (publishedCount > 0) return [];
  const content = file => contents instanceof Map ? contents.get(file) : contents?.[file];
  const failures = [];
  const isNotesPath = pathname => /^\/(?:de\/)?notes(?:\/|$)/.test(pathname);
  const noteURL = (value, file) => {
    value = decode(value).trim();
    if (!value || /^[#?]/.test(value)) return false;
    const pagePath = file.replace(/\/index\.html$/, '').replace(/^index\.html$/, '').replace(/\.html$/, '');
    try {
      const url = new URL(value, `https://www.gamperklimmek.com/${pagePath}`);
      return hosts.has(url.hostname) && isNotesPath(decodeURIComponent(url.pathname));
    } catch { return false; }
  };
  for (const file of files) {
    if (file === 'notes.html' || file === 'de/notes.html' || file.startsWith('notes/') || file.startsWith('de/notes/')) {
      failures.push(`${file}: no published Notes file`);
    }
    const source = content(file);
    if (typeof source !== 'string') continue;
    if (/\.html$/i.test(file)) {
      const walk = node => {
        if (node.tag === 'a' && node.attrs?.href && noteURL(node.attrs.href, file)) failures.push(`${file}: no published Notes link: ${node.attrs.href}`);
        for (const child of node.children || []) walk(child);
      };
      walk(parseHTML(source));
    }
    if (file === 'sitemap.xml') for (const match of source.matchAll(/<loc>([^<]+)<\/loc>/gi)) {
      if (noteURL(match[1], file)) failures.push(`${file}: no published Notes sitemap entry: ${match[1]}`);
    }
  }
  return failures;
}

function checkUnpublishedNotesControls() {
  const reject = (name, files, contents, expected) => {
    const result = unpublishedNotesFailures(files, contents, 0);
    assert.equal(result.length, 1, `${name}: one absence failure`);
    assert.match(result[0], expected, `${name}: named absence failure`);
    assert.deepEqual(unpublishedNotesFailures(files, contents, 1), [], `${name}: published Notes permit the same input`);
  };
  reject('unmarked Notes file', ['notes/old.html'], new Map([['notes/old.html', '<html></html>']]), /^notes\/old\.html:/);
  reject('nested German Notes file', ['de/notes/a/b.html'], new Map([['de/notes/a/b.html', '<html></html>']]), /^de\/notes\/a\/b\.html:/);
  reject('untagged Notes link', ['work.html'], new Map([['work.html', '<a href="/notes">Notes</a>']]), /^work\.html: no published Notes link/);
  reject('absolute German Notes link', ['work.html'], new Map([['work.html', '<a href="https://www.gamperklimmek.com/de/notes/x">Notes</a>']]), /^work\.html: no published Notes link/);
  reject('Notes sitemap entry', ['sitemap.xml'], new Map([['sitemap.xml', '<urlset><url><loc>https://www.gamperklimmek.com/notes</loc></url></urlset>']]), /^sitemap\.xml: no published Notes sitemap entry/);
  reject('relative German Notes link', ['de/work.html'], new Map([['de/work.html', '<a href="notes">Notes</a>']]), /^de\/work\.html: no published Notes link/);
  assert.deepEqual(unpublishedNotesFailures(['assets/img/site/note-later-900.webp'], new Map(), 0), [], 'Notes pictures remain deployable before publication');
}
checkUnpublishedNotesControls();
for (const failure of unpublishedNotesFailures(deploy, deployedContents, noteRoutes.length ? 1 : 0)) failures.add(failure);

function check(value, file, kind = 'reference') {
  value = decode(value).trim();
  if (!value || /^[#?]/.test(value) || /^(?:data|mailto|tel|javascript|blob):/i.test(value) || /[${}]/.test(value)) return;
  let url;
  // Static pages are visited at their clean URL, so /de resolves relative paths from /.
  const pagePath = file.replace(/\/index\.html$/, '').replace(/^index\.html$/, '').replace(/\.html$/, '');
  try { url = new URL(value, `https://www.gamperklimmek.com/${pagePath}`); }
  catch { failures.add(`${file}: malformed ${kind}: ${value}`); return; }
  if (!['http:', 'https:'].includes(url.protocol) || !hosts.has(url.hostname)) return;
  references++;
  let target = decodeURIComponent(url.pathname).replace(/^\/+|\/+$/g, '');
  const choices = target.startsWith('api/') ? [target.endsWith('.js') ? target : target + '.js'] : [target, target + '.html', target ? target + '/index.html' : 'index.html'];
  if (!choices.some(candidate => deploy.has(candidate))) failures.add(`${file}: ${kind} is outside deploy set: ${value}`);
}
function css(source, file) {
  for (const m of source.matchAll(/url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi)) check(m[1] ?? m[2] ?? m[3], file, 'CSS url');
}
function markup(source, file) {
  const walk = node => {
    const a = node.attrs || {};
    for (const attr of ['href', 'src', 'poster', 'data-consent-src']) if (a[attr]) check(a[attr], file, attr);
    if (a.srcset) rewriteSrcset(a.srcset, value => { check(value, file, 'srcset'); return value; });
    if (a.style) css(a.style, file);
    if (node.tag === 'meta' && a.property === 'og:image' && a.content) check(a.content, file, 'og:image');
    if (node.tag === 'style') css(node.children.map(child => child.value || '').join(''), file);
    for (const child of node.children || []) walk(child);
  };
  walk(parseHTML(source));
}
function stripJSComments(source) {
  let out = '', quote = null;
  for (let i = 0; i < source.length; i++) {
    const c = source[i], next = source[i + 1];
    if (quote) {
      out += c;
      if (c === '\\') out += source[++i] || '';
      else if (c === quote) quote = null;
    } else if (['"', "'", '`'].includes(c)) { quote = c; out += c; }
    else if (c === '/' && next === '/') { while (i < source.length && source[i] !== '\n') i++; out += '\n'; }
    else if (c === '/' && next === '*') { i += 2; while (i < source.length && !(source[i] === '*' && source[i + 1] === '/')) i++; i++; out += ' '; }
    else out += c;
  }
  return out;
}
function javascript(source, file) {
  source = stripJSComments(source);
  // Includes HTML embedded in translation and consent strings and JS-created asset URLs.
  const normalized = source.replace(/\\(["'])/g, '$1');
  for (const m of normalized.matchAll(/\b(href|src|poster|data-consent-src)\s*[:=]\s*(["'])([^"'\n]+)\2/g)) check(m[3], file, `JS ${m[1]}`);
  for (const m of normalized.matchAll(/\.setAttribute\(\s*(["'])(href|src|poster|data-consent-src)\1\s*,\s*(["'])([^"']+)\3/g)) check(m[4], file, `JS ${m[2]}`);
  for (const m of normalized.matchAll(/<meta\b[^>]*>/gi)) markup(m[0], file);
  for (const m of normalized.matchAll(/\b(?:fetch|import)\s*\(\s*(["'])([^"']+)\1/g)) check(m[2], file, 'JS request');
  for (const m of normalized.matchAll(/\bsrcset\s*=\s*(["'])([^"']+)\1/g)) rewriteSrcset(m[2], value => { check(value, file, 'JS srcset'); return value; });
  // CSS appears in string literals; do not mistake the JavaScript URL constructor for CSS.
  css(normalized.replace(/\bnew\s+URL\(/g, 'new URLConstructor('), file);
}
for (const file of deploy) {
  if (!/\.(html|css|js)$/.test(file) || !existsSync(path.join(root, file))) continue;
  scanned++;
  const source = readFileSync(path.join(root, file), 'utf8');
  if (file.endsWith('.html')) {
    markup(source, file);
    for (const m of source.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)) javascript(m[1], file);
  } else if (file.endsWith('.css')) css(source, file);
  else javascript(source, file);
}
if (!deploy.has('sitemap.xml')) failures.add('sitemap.xml is missing from deploy set');
else for (const match of readFileSync(path.join(root, 'sitemap.xml'), 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)) {
  sitemapCount++;
  check(match[1], 'sitemap.xml', 'sitemap loc');
}
if (!deploy.size || !scanned || !references || !sitemapCount) failures.add('Deploy verification must be non-empty');
console.log(`Deploy set: ${deploy.size} files; scanned ${scanned} HTML/CSS/JS files; checked ${references} internal references and ${sitemapCount} sitemap locations.`);
if (failures.size) { console.error([...failures].join('\n')); process.exitCode = 1; }
else console.log('Deploy set checks passed.');
