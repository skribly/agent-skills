#!/usr/bin/env node
/*
 * Flags the words and constructions the writing skill avoids, read from reference/avoid-en.md and avoid-pl.md (the
 * bullets under "Words" and "Constructions"; `*` is the rest of a word, the text after -> is the hint). Checks a
 * text file, standard input (-), or only the added lines of a unified diff: a diff file, or the git diff of the
 * working tree against HEAD or --base. Fenced code, inline code and URLs are skipped. Exit 1 when something is found.
 * Usage: node check.mjs <file|-> [--lang en|pl|both] [--json]
 *        node check.mjs --diff [--base <ref>] [--all] [--lang en|pl|both] [--json]
 */
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { revArgs, runSync } from './launch.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const LANGS = ['en', 'pl'];
const TEXT_FILES = /\.(md|mdx|markdown|txt|rst|adoc)$/i;
const SECTIONS = new Set(['words', 'constructions']);

const isTerm = (c) => c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029';
const isBlank = (c) => c !== undefined && /\s/.test(c);

function stripFinalTerminator(s) {
  if (s.endsWith('\r\n')) return s.slice(0, -2);
  if (s.length && isTerm(s[s.length - 1])) return s.slice(0, -1);
  return s;
}

export function listHeading(line) {
  const s = stripFinalTerminator(line);
  if (!s.startsWith('##')) return null;
  let at = 2;
  if (!isBlank(s[at])) return null;
  while (at < s.length && isBlank(s[at])) at += 1;
  if (at >= s.length) return s.length - 2 >= 2 && !isTerm(s[s.length - 1]) ? s[s.length - 1] : null;
  for (let i = at; i < s.length; i++) if (isTerm(s[i])) return null;
  let end = s.length;
  while (end > at && isBlank(s[end - 1])) end -= 1;
  return s.slice(at, end);
}

export function parseList(markdown) {
  const entries = [];
  let section = '';
  for (const line of markdown.split('\n')) {
    const head = listHeading(line);
    if (head !== null) { section = head.toLowerCase(); continue; }
    if (!SECTIONS.has(section)) continue;
    const m = line.match(/^- `([^`]+)`(?:\s*->\s*(.+))?$/);
    if (m) entries.push({ phrase: m[1].trim(), hint: (m[2] || '').trim(), kind: section === 'words' ? 'word' : 'construction' });
  }
  return entries;
}

const escape = (s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&');

export function compile(entries, lang = '') {
  return entries.map((e) => {
    const body = e.phrase.split(/\s+/).map((word) => word.split('*').map((part) => escape(part).replace(/'/g, "['’]")).join('\\p{L}*')).join('\\s+');
    return { ...e, lang, re: new RegExp(`(?<![\\p{L}\\p{N}_])${body}(?![\\p{L}\\p{N}_])`, 'giu') };
  });
}

export function loadRules(lang = 'both', dir = path.join(HERE, '..', 'reference')) {
  const langs = lang === 'both' ? LANGS : [lang];
  return langs.flatMap((l) => compile(parseList(readFileSync(path.join(dir, `avoid-${l}.md`), 'utf8')), l));
}

const blank = (m) => ' '.repeat(m.length);
const clean = (line) => line.replace(/`[^`]*`/g, blank).replace(/\bhttps?:\/\/\S+/g, blank);

export function checkLines(lines, rules) {
  const hits = [];
  let fence = null;
  for (const { file, line, text } of lines) {
    const marker = text.match(/^\s*(`{3,}|~{3,})/);
    if (marker) {
      if (!fence) fence = marker[1][0];
      else if (marker[1][0] === fence) fence = null;
      continue;
    }
    if (fence) continue;
    const plain = clean(text);
    for (const rule of rules) {
      rule.re.lastIndex = 0;
      for (const m of plain.matchAll(rule.re)) hits.push({ file, line, column: m.index + 1, found: m[0], hint: rule.hint, kind: rule.kind, lang: rule.lang });
    }
  }
  return hits.sort((a, b) => (a.file === b.file ? a.line - b.line || a.column - b.column : a.file < b.file ? -1 : 1));
}

export const textLines = (text, file = '-') => text.split(/\r?\n/).map((t, i) => ({ file, line: i + 1, text: t }));

export const looksLikeDiff = (text) => /^diff --git |^--- \S.*\n\+\+\+ \S/m.test(text);

export function diffLines(diff, { all = false } = {}) {
  const out = [];
  let file = null;
  let next = 0;
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('+++ ')) {
      const name = raw.slice(4).replace(/^b\//, '').trim();
      file = name === '/dev/null' ? null : name;
      continue;
    }
    if (raw.startsWith('--- ') || raw.startsWith('diff --git ')) continue;
    const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) { next = Number(hunk[1]); continue; }
    if (!file || !next || (!all && !TEXT_FILES.test(file))) continue;
    if (raw.startsWith('+')) out.push({ file, line: next++, text: raw.slice(1) });
    else if (raw.startsWith(' ')) next++;
  }
  return out;
}

function gitDiff(base) {
  const r = runSync('git', ['diff', '--unified=0', '--no-color', ...(base ? revArgs([base]) : ['HEAD']), '--'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  if (r.error || r.status !== 0) throw new Error(`git diff failed: ${String(r.stderr || r.error?.message || '').trim().split('\n')[0]}`);
  return String(r.stdout);
}

export const format = (hits) => hits.map((h) => `${h.file}:${h.line}  "${h.found}"${h.hint ? `  -> ${h.hint}` : ''}`).join('\n');

function main(argv) {
  const opts = { _: [], lang: 'both' };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--lang' || argv[i] === '--base') opts[argv[i].slice(2)] = argv[++i];
    else if (argv[i] === '--diff' || argv[i] === '--all' || argv[i] === '--json') opts[argv[i].slice(2)] = true;
    else opts._.push(argv[i]);
  }
  if (!['both', ...LANGS].includes(opts.lang) || (!opts.diff && opts._.length !== 1)) {
    console.error('usage: check.mjs <file|-> [--lang en|pl|both] [--json] | --diff [--base <ref>] [--all] [--lang en|pl|both] [--json]');
    return 2;
  }
  let lines;
  try {
    if (opts.diff) lines = diffLines(gitDiff(opts.base), { all: opts.all });
    else {
      const name = opts._[0];
      const text = readFileSync(name === '-' ? 0 : name, 'utf8');
      lines = looksLikeDiff(text) ? diffLines(text, { all: true }) : textLines(text, name);
    }
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  const hits = checkLines(lines, loadRules(opts.lang));
  if (opts.json) console.log(JSON.stringify(hits, null, 2));
  else if (hits.length) console.log(`${format(hits)}\n${hits.length} hit(s) in ${new Set(hits.map((h) => `${h.file}:${h.line}`)).size} line(s)`);
  else console.log(`clean: ${lines.length} line(s) checked against avoid-${opts.lang === 'both' ? 'en and avoid-pl' : opts.lang}`);
  return hits.length ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
