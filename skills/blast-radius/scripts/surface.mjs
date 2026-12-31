#!/usr/bin/env node
/*
 * The public surface a change touches: what other code can hold on to, before and after. For every changed code file it
 * reads the version at the fork point and the one on disk, collects the exported functions, classes, types, routes and
 * environment variables of each, and prints what was removed, moved, added or got another signature, with the uses that
 * are left elsewhere in the repository (`git grep` by whole word). refactor uses it to show that a public API stayed
 * frozen, blast-radius to start from facts instead of a guess. A line reader, not a compiler: JavaScript, TypeScript,
 * Python, PHP, Go, Java, Kotlin, C#, Ruby and Rust declarations in their usual one-declaration-per-line form; dynamic
 * exports, reflection and names built from strings are not seen, and a use found by name may be another thing with the
 * same name. Shared by refactor and blast-radius; edit shared/scripts/surface.mjs, then `agent-skills manifest --write`.
 * Usage: node surface.mjs [--base <ref>] [--json]
 *        exit 0 nothing removed or changed, 1 something was, 2 usage or not a git repository
 */
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { changesOf, git, json, MAX_LINE, numbered, oldText, readArgs, readText, repoRoot, shown, unreadNote } from './diff-lines.mjs';

const LANGS = {
  js: /\.(?:[cm]?[jt]sx?|vue|svelte)$/, py: /\.py$/, php: /\.php$/, go: /\.go$/, jvm: /\.(?:java|kt)$/, cs: /\.cs$/, rb: /\.rb$/, rs: /\.rs$/
};
const TEST = /(^|\/)(?:tests?|specs?|__tests__|e2e|fixtures?)\/|[._-](?:test|spec)\.[a-z]+$|_test\.go$|(^|\/)test_[^/]+\.py$|Tests?\.(?:php|java|kt|cs)$/;
const DECLARATIONS = {
  js: [
    [/^export (?:default )?(?:async )?function ?\*? ?([\w$]+)/, 'function'],
    [/^export (?:default )?(?:abstract )?class ([\w$]+)/, 'class'],
    [/^export (?:declare )?(?:const enum|enum|interface|type) ([\w$]+)/, 'type'],
    [/^export (?:declare )?(?:const|let|var) ([\w$]+)/, 'value'],
    [/^(?:module\.)?exports\.([\w$]+) ?=/, 'value']
  ],
  py: [[/^(?:async )?def ([A-Za-z]\w*)/, 'function'], [/^class ([A-Za-z]\w*)/, 'class']],
  go: [[/^func (?:\([^)]*\) )?([A-Z]\w*)/, 'function'], [/^type ([A-Z]\w*)/, 'type'], [/^(?:var|const) ([A-Z]\w*)/, 'value']],
  php: [
    [/^(?:final |abstract |readonly )*(?:class|interface|trait|enum) (\w+)/, 'class'],
    [/^(?:final |abstract |static )*public (?:static |final )*function (\w+)/, 'method'],
    [/^function (\w+)/, 'function']
  ],
  jvm: [
    [/^public (?:static |final |abstract |sealed )*(?:class|interface|record|enum) (\w+)/, 'class'],
    [/^public (?:static |final |abstract |synchronized |default )*[\w<>[\],.? ]{1,120} (\w+) ?\(/, 'method'],
    [/^(?:open |data |sealed |abstract )*class (\w+)/, 'class'],
    [/^(?:open |override |suspend )*fun (\w+)/, 'function']
  ],
  cs: [
    [/^public (?:static |sealed |abstract |partial )*(?:class|interface|record|struct|enum) (\w+)/, 'class'],
    [/^public (?:static |virtual |override |async |abstract )*[\w<>[\],.? ]{1,120} (\w+) ?\(/, 'method']
  ],
  rb: [[/^(?:class|module) ([A-Z][\w:]*)/, 'class'], [/^def (?:self\.)?(\w+[?!]?)/, 'method']],
  rs: [[/^pub (?:async |unsafe |const )*fn (\w+)/, 'function'], [/^pub (?:struct|enum|trait|type) (\w+)/, 'type']]
};
const MAX_ROWS = 200;
const TOP_LEVEL = new Set(['js', 'py', 'go']);
const ROUTES = [
  /\.(get|post|put|patch|delete)\( ?["'`](\/[^"'`]{0,200})["'`]/gi,
  /@(Get|Post|Put|Patch|Delete)Mapping\( ?(?:value ?= ?)?["'](\/[^"']{0,200})["']/g,
  /Route::(get|post|put|patch|delete)\( ?["']([^"']{1,200})["']/gi
];
const ENVS = [
  /process\.env\.([A-Z][A-Z0-9_]+)/g, /process\.env\[["']([A-Z][A-Z0-9_]+)["']\]/g, /import\.meta\.env\.([A-Z][A-Z0-9_]+)/g,
  /os\.environ(?:\.get\(|\[) ?["']([A-Z][A-Z0-9_]+)["']/g, /\b(?:getenv|env|Getenv)\( ?["']([A-Z][A-Z0-9_]+)["']/g
];
const CLIENT = /\b(?:axios|fetch|client|request|http|api|supertest|agent|page|cy)\b/i;

const CODE_LIKE = /\.(?:vue|svelte|astro|html|twig|erb|swift|dart|scala|sh)$/;
export const langOf = (file) => Object.keys(LANGS).find((k) => LANGS[k].test(file)) || null;

function signature(lines, index, name) {
  const first = lines[index];
  let text = first.slice(first.indexOf(name) + name.length);
  const open = text.indexOf('(');
  if (open < 0 || open > 80) return '';
  text = text.slice(open);
  let depth = 0;
  for (let next = index; next < Math.min(lines.length, index + MAX_ROWS); next++) {
    const from = next === index ? 0 : text.length;
    if (next > index) text += ` ${lines[next].slice(0, MAX_LINE).trim()}`;
    for (let i = from; i < text.length; i++) {
      if (text[i] === '(') depth += 1;
      else if (text[i] === ')') depth -= 1;
      if (text[i] === ')' && depth === 0) return tidy(text.slice(0, i + 1));
    }
  }
  return tidy(text);
}

const tidy = (text) => text.split(/\s+/).join(' ').replace(/\( /g, '(').replace(/,? \)/g, ')');

function isArrow(lines, index, name) {
  const line = lines[index].slice(0, MAX_LINE);
  if (!/^ ?= ?(?:async )?\(/.test(line.slice(line.indexOf(name) + name.length))) return false;
  const text = lines.slice(index, index + 20).join(' ').slice(0, 4000);
  const body = text.slice(text.indexOf('(', text.indexOf(name)));
  return /^ ?(?:=>|: ?[^=]{1,200}=>)/.test(body.slice(closes(body) + 1));
}

function closes(text) {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') { depth -= 1; if (depth === 0) return i; }
  }
  return -1;
}

function listExports(text) {
  const out = [];
  let from = 0;
  for (;;) {
    const at = text.indexOf('export ', from);
    if (at < 0) return out;
    from = at + 7;
    if (at > 0 && text[at - 1] !== '\n') continue;
    let open = from;
    if (text.startsWith('type ', open)) open += 5;
    if (text[open] !== '{') continue;
    const close = text.indexOf('}', open);
    if (close < 0 || close - open > 20000) continue;
    const line = text.slice(0, at).split('\n').length;
    for (const part of text.slice(open + 1, close).split(',')) {
      const words = part.trim().split(/\s+/);
      const name = words[words.length - 1];
      if (/^[\w$]+$/.test(name)) out.push({ kind: 'export', name, line, signature: '' });
    }
    from = close;
  }
}

export function surfaceOf(file, text) {
  const lang = langOf(file);
  if (!lang || text === null) return [];
  const rows = numbered(text);
  const lines = rows.filter((r) => !r.cut).map((r) => r.text);
  const out = [];
  let i = -1;
  let owner = '';
  for (const { line: at, text: full, cut } of rows) {
    if (!cut) i += 1;
    const line = TOP_LEVEL.has(lang) ? full : full.trim();
    for (const [re, kind] of cut ? [] : DECLARATIONS[lang]) {
      const m = line.match(re);
      if (!m) continue;
      if (kind === 'class') owner = m[1];
      const name = kind === 'method' && owner ? `${owner}.${m[1]}` : m[1];
      out.push({ kind, name, line: at, signature: kind === 'function' || kind === 'method' || (lang === 'js' && isArrow(lines, i, m[1])) ? signature(lines, i, m[1]) : '' });
      break;
    }
    for (const re of ROUTES) for (const m of full.matchAll(re)) {
      if (CLIENT.test(full.slice(Math.max(0, m.index - 20), m.index))) continue;
      out.push({ kind: 'route', name: `${m[1].toUpperCase()} ${m[2]}`, line: at, signature: '' });
    }
    for (const re of ENVS) for (const m of full.matchAll(re)) out.push({ kind: 'env', name: m[1], line: at, signature: '' });
  }
  if (lang === 'js') out.push(...listExports(text));
  const seen = new Set();
  return out.filter((s) => !seen.has(`${s.kind === 'env' || s.kind === 'route' ? s.kind : ''}:${s.name}`) && seen.add(`${s.kind === 'env' || s.kind === 'route' ? s.kind : ''}:${s.name}`));
}

export function compare(before, after) {
  const key = (s) => `${s.kind === 'env' || s.kind === 'route' ? s.kind : ''}:${s.name}`;
  const old = new Map(before.map((s) => [`${s.file}\0${key(s)}`, s]));
  const now = new Map(after.map((s) => [`${s.file}\0${key(s)}`, s]));
  const removed = before.filter((s) => !now.has(`${s.file}\0${key(s)}`));
  const added = after.filter((s) => !old.has(`${s.file}\0${key(s)}`));
  const out = [];
  for (const s of removed) {
    const target = added.find((a) => key(a) === key(s) && !a.taken);
    if (target) {
      target.taken = true;
      if (s.kind !== 'env') out.push({ change: 'moved', kind: s.kind, name: s.name, file: target.file, line: target.line, from: s.file, before: s.signature, after: target.signature });
    } else out.push({ change: 'removed', kind: s.kind, name: s.name, file: s.file, line: s.line, before: s.signature });
  }
  for (const s of after) {
    const was = old.get(`${s.file}\0${key(s)}`);
    if (was && was.signature !== s.signature) out.push({ change: 'changed', kind: s.kind, name: s.name, file: s.file, line: s.line, before: was.signature, after: s.signature });
  }
  for (const s of added) if (!s.taken) out.push({ change: 'added', kind: s.kind, name: s.name, file: s.file, line: s.line, after: s.signature });
  const order = { removed: 0, changed: 1, moved: 2, added: 3 };
  return out.sort((a, b) => order[a.change] - order[b.change] || a.file.localeCompare(b.file) || a.line - b.line);
}

export function usesOf(root, item) {
  const word = item.kind === 'route' ? item.name.split(' ')[1] : item.name.split('.').pop();
  if (!word || word.length < 3) return { count: 0, other: 0, where: [] };
  let text = '';
  try {
    text = git(['grep', '-n', '-I', '--untracked', '-F', ...(item.kind === 'route' ? [] : ['-w']), '-e', word, '--'], root);
  } catch (error) {
    if (error.status !== 1) throw new Error('searching for the uses failed (git grep)');
    return { count: 0, other: 0, where: [] };
  }
  const where = text.split('\n').filter(Boolean).map((l) => {
    const [file, line] = l.split(':', 2);
    return { file, line: Number(line) };
  }).filter((u) => u.file !== item.file && !/\.(?:md|lock|map)$|(^|\/)(?:package-lock\.json|CHANGELOG)/.test(u.file));
  const code = where.filter((u) => langOf(u.file) || CODE_LIKE.test(u.file));
  const other = where.filter((u) => !code.includes(u));
  const ranked = [...code.filter((u) => !TEST.test(u.file)), ...code.filter((u) => TEST.test(u.file)), ...other];
  return { count: code.length, other: other.length, where: ranked.slice(0, 5).map((u) => `${u.file}:${u.line}`) };
}

export function report(root, base) {
  const change = changesOf(root, { base, renames: false });
  const files = change.files.filter((f) => langOf(f.file) && !TEST.test(f.file));
  const tag = (file, text) => surfaceOf(file, text).map((s) => ({ ...s, file }));
  const before = files.filter((f) => f.status !== 'added').flatMap((f) => tag(f.file, oldText(root, change.from, f.file)));
  const after = files.filter((f) => existsSync(path.join(root, f.file))).flatMap((f) => tag(f.file, readText(path.join(root, f.file))));
  const items = compare(before, after).map((item) => (item.change === 'added' ? item : { ...item, uses: usesOf(root, item) }));
  const unread = new Set([...change.unread.filter((f) => langOf(f) || change.links.includes(f)), ...files.map((f) => f.file).filter((f) => existsSync(path.join(root, f)) && readText(path.join(root, f)) === null)]);
  return { base: change.base, files: files.length, items, unread: [...unread].sort() };
}

const brief = (text) => (!text ? '-' : text.length > 300 ? `${text.slice(0, 300)}...` : text);

export function format(result) {
  const count = (c) => result.items.filter((i) => i.change === c).length;
  const lines = [`surface: ${result.files} changed code file(s) against ${result.base}: ${count('removed')} removed, ${count('changed')} changed, ${count('moved')} moved, ${count('added')} added`];
  for (const i of result.items) {
    const detail = i.change === 'changed' ? `  ${brief(i.before)} -> ${brief(i.after)}` : i.change === 'moved' ? `  from ${i.from}${i.before === i.after ? '' : `, ${brief(i.before)} -> ${brief(i.after)}`}` : '';
    const uses = i.uses ? `  uses elsewhere: ${i.uses.count}${i.uses.other ? ` + ${i.uses.other} in files that are not code` : ''}${i.uses.where.length ? ` (${i.uses.where.join(', ')}${i.uses.count + i.uses.other > i.uses.where.length ? ', ...' : ''})` : ''}` : '';
    lines.push(`${i.change.padEnd(7)} ${i.kind} ${i.name}  ${i.file}:${i.line}${detail}${uses}`);
  }
  if (!result.items.length) lines.push('the public surface is unchanged');
  return lines.map(shown).join('\n');
}

function main(argv) {
  let opts;
  try { opts = readArgs(argv, ['base']); } catch (error) { console.error(`surface: ${error.message}`); return 2; }
  if (opts._.length || opts.help) { console.error('usage: surface.mjs [--base <ref>] [--json]'); return 2; }
  const root = repoRoot();
  if (!root) { console.error('surface: not a git repository'); return 2; }
  let result;
  try { result = report(root, opts.base); } catch (error) { console.error(`surface: ${error.message}`); return 2; }
  if (result.unread.length) console.error(unreadNote(result.unread));
  console.log(opts.json ? json(result) : format(result));
  return result.items.some((i) => i.change !== 'added') ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
