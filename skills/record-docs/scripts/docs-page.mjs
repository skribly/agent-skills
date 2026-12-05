#!/usr/bin/env node
/*
 * The mechanical part of the record-docs skill. `find <word...>` locates the docs folder (`.docs/`, then `docs/`),
 * prints at most 10 pages whose path or first heading holds one of the words, worst match last, and names the docs
 * index (`index.md` or `README.md` at the folder's root), so the agent updates an existing page before it writes a
 * second one. `check <page>` says what the page still lacks: the five parts of the skill's shape (What it does, How
 * it is built, Decisions, Run and test, Limits) and a link from the docs index; exit code 1 when something is missing.
 * Only Markdown files are read, at most 2000 of them, and nothing outside the project.
 * Usage: node docs-page.mjs find <word...> [--project <dir>]
 *        node docs-page.mjs check <page> [--project <dir>]
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PARTS = ['What it does', 'How it is built', 'Decisions', 'Run and test', 'Limits'];
const MAX_FILES = 2000;

export function docsFolder(root) {
  for (const name of ['.docs', 'docs']) if (existsSync(path.join(root, name))) return name;
  return null;
}

function pages(root, dir, out = []) {
  for (const e of readdirSync(path.join(root, dir), { withFileTypes: true })) {
    if (out.length >= MAX_FILES) break;
    const rel = `${dir}/${e.name}`;
    if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') pages(root, rel, out);
    else if (e.isFile() && e.name.endsWith('.md')) out.push(rel);
  }
  return out;
}

const heading = (text) => (/^#\s+(.+)$/m.exec(text)?.[1] ?? '').trim();

export function indexOf(root, folder) {
  return ['index.md', 'README.md'].map((f) => `${folder}/${f}`).find((f) => existsSync(path.join(root, f))) ?? null;
}

export function findPages(root, words) {
  const folder = docsFolder(root);
  if (!folder) return { folder: null, index: null, hits: [] };
  const wanted = words.map((w) => w.toLowerCase()).filter(Boolean);
  const hits = [];
  for (const rel of pages(root, folder)) {
    const title = heading(readFileSync(path.join(root, rel), 'utf8'));
    const hay = `${rel} ${title}`.toLowerCase();
    const score = wanted.filter((w) => hay.includes(w)).length;
    if (score) hits.push({ rel, title, score });
  }
  hits.sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));
  return { folder, index: indexOf(root, folder), hits: hits.slice(0, 10) };
}

export function pageProblems(root, page) {
  const rel = page.replace(/\\/g, '/');
  if (path.isAbsolute(rel) || rel.split('/').includes('..')) return [`${page} is not a path inside the project`];
  const file = path.join(root, rel);
  if (!existsSync(file)) return [`${rel} does not exist`];
  const text = readFileSync(file, 'utf8');
  const out = PARTS.filter((p) => !new RegExp(`(^|\\n)(#+\\s*|\\*\\*)?${p}\\b`, 'i').test(text)).map((p) => `no "${p}" part`);
  const folder = docsFolder(root);
  const index = folder && indexOf(root, folder);
  if (!index) out.push(`no docs index (${folder ?? '.docs'}/index.md or README.md) to link it from`);
  else if (index !== rel) {
    const target = path.posix.relative(path.posix.dirname(index), rel);
    if (!readFileSync(path.join(root, index), 'utf8').includes(target)) out.push(`${index} does not link ${target}`);
  }
  return out;
}

export function main(argv, { cwd = process.cwd() } = {}) {
  const [command, ...rest] = argv;
  const at = rest.indexOf('--project');
  const root = path.resolve(cwd, at >= 0 ? rest[at + 1] ?? '.' : '.');
  const args = at >= 0 ? [...rest.slice(0, at), ...rest.slice(at + 2)] : rest;
  if (command === 'find' && args.length) {
    const r = findPages(root, args);
    if (!r.folder) {
      console.log('no docs folder (.docs/ or docs/): ask where the docs live before creating one');
      return 0;
    }
    console.log([`docs: ${r.folder}/, index: ${r.index ?? 'none'}`, ...(r.hits.length ? r.hits.map((h) => `${h.rel}${h.title ? `  # ${h.title}` : ''}`) : ['no page matches: a new page is fine'])].join('\n'));
    return 0;
  }
  if (command === 'check' && args[0]) {
    const problems = pageProblems(root, args[0]);
    console.log(problems.length ? `${args[0]}: ${problems.join('; ')}` : `${args[0]}: ok`);
    return problems.length ? 1 : 0;
  }
  console.error('usage: docs-page.mjs find <word...> | check <page> [--project <dir>]');
  return 2;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
