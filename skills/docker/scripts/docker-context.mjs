#!/usr/bin/env node
/*
 * What `docker build` would send to the builder, without Docker: walks the build context, applies .dockerignore (or
 * <Dockerfile>.dockerignore, which wins) and prints the size and the number of files left, the largest folders and
 * files, and what should never enter an image: env files, private keys, .git, dependency folders. Patterns follow the
 * documented rules of .dockerignore: relative to the context root, `*` within one name, `**` across folders, `!` takes
 * a path back in, the last matching line wins, a matched folder covers what is in it. Symbolic links are counted as
 * links, never followed. No file is read except the ignore file; nothing is written.
 * Usage: node docker-context.mjs [context-folder] [--file <Dockerfile>] [--json]
 *        exit 0 clean, 1 something in the context should not be there, 2 usage
 */
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SECRET = /(^|\/)(?:\.env(?:\.(?!example$|sample$|template$|dist$)[\w.-]+)?|id_(?:rsa|ed25519|ecdsa)|[^/]+\.(?:pem|key|p12|pfx)|\.npmrc|\.netrc|credentials(?:\.json|\.env)?|\.aws\/.*)$/;
const HEAVY = ['.git', 'node_modules', '.venv', 'venv', 'vendor', '__pycache__', 'dist', 'build', 'target', '.next', 'coverage', '.idea', '.vscode'];
const MAX_FILES = 200000;

export function toRegExp(pattern) {
  let out = '';
  for (let i = 0; i < pattern.length; i++) {
    const c = pattern[i];
    if (c === '*' && pattern[i + 1] === '*') {
      i += 1;
      if (pattern[i + 1] === '/') { i += 1; out += '(?:[^/]+/)*'; } else {
        while (pattern[i + 1] === '*') i += 1;
        out += '.*';
      }
    } else if (c === '*') out += '[^/]*';
    else if (c === '?') out += '[^/]';
    else out += c.replace(/[\\^$+.()|{}[\]]/g, '\\$&');
  }
  return new RegExp(`^${out}(?:/.*)?$`);
}

export function parseIgnore(text) {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).flatMap((raw) => {
    const back = raw.startsWith('!');
    const pattern = path.posix.normalize((back ? raw.slice(1) : raw).trim().replace(/^\/+/, '')).replace(/\/+$/, '');
    return !pattern || pattern === '.' || pattern.length > 500 ? [] : [{ back, re: toRegExp(pattern) }];
  });
}

export const ignored = (rules, file) => rules.reduce((out, r) => (r.re.test(file) ? !r.back : out), false);

export function scan(root, rules) {
  const files = [];
  const kept = rules.some((r) => r.back);
  const walk = (dir, rel) => {
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (files.length >= MAX_FILES) return;
      const next = rel ? `${rel}/${e.name}` : e.name;
      const out = ignored(rules, next);
      if (e.isDirectory()) { if (!out || kept) walk(path.join(dir, e.name), next); } else if (!out) files.push({ file: next, size: lstatSync(path.join(dir, e.name)).size });
    }
  };
  walk(root, '');
  return files;
}

export function summarise(files) {
  const groups = new Map();
  for (const f of files) {
    const top = f.file.includes('/') ? `${f.file.split('/')[0]}/` : f.file;
    const g = groups.get(top) || { name: top, files: 0, size: 0 };
    g.files += 1;
    g.size += f.size;
    groups.set(top, g);
  }
  const heavy = new Map();
  for (const f of files) {
    const parts = f.file.split('/');
    const at = parts.slice(0, -1).findIndex((p) => HEAVY.includes(p));
    if (at < 0) continue;
    const name = `${parts.slice(0, at + 1).join('/')}/`;
    heavy.set(name, (heavy.get(name) || 0) + f.size);
  }
  return {
    files: files.length,
    size: files.reduce((n, f) => n + f.size, 0),
    groups: [...groups.values()].sort((a, b) => b.size - a.size),
    secrets: files.filter((f) => SECRET.test(f.file)).map((f) => f.file),
    heavy: [...heavy].map(([name, size]) => ({ name, size })).sort((a, b) => b.size - a.size),
    largest: [...files].sort((a, b) => b.size - a.size).slice(0, 5).filter((f) => f.size > 1024 * 1024)
  };
}

export const human = (n) => (n >= 1024 ** 2 ? `${(n / 1024 ** 2).toFixed(1)} MB` : n >= 1024 ? `${(n / 1024).toFixed(1)} kB` : `${n} B`);

export function format(s, ignoreFile) {
  const lines = [`docker-context: ${s.files} file(s), ${human(s.size)} would be sent (${ignoreFile ? `after ${ignoreFile}` : 'no .dockerignore: everything goes'})`];
  lines.push(...s.groups.slice(0, 6).map((g) => `  ${human(g.size).padStart(9)}  ${g.name}${g.files > 1 ? `  (${g.files} files)` : ''}`));
  for (const f of s.secrets.slice(0, 10)) lines.push(`high    ${f}  secret-in-context  one COPY . . puts it in a layer for good: add it to .dockerignore`);
  for (const h of s.heavy.slice(0, 10)) lines.push(`${h.name.startsWith('.git/') ? 'medium' : 'low'}  ${h.name}  not-needed  ${human(h.size)} the image does not need, or builds itself: add it to .dockerignore`);
  for (const f of s.largest) lines.push(`low     ${f.file}  large-file  ${human(f.size)}`);
  return lines.join('\n');
}

function main(argv) {
  const at = argv.indexOf('--file');
  const file = at >= 0 ? argv[at + 1] : 'Dockerfile';
  const dirs = argv.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
  if (dirs.length > 1 || !file || argv.includes('--help')) { console.error('usage: docker-context.mjs [context-folder] [--file <Dockerfile>] [--json]'); return 2; }
  let root;
  try { root = realpathSync(dirs[0] || '.'); } catch { console.error(`docker-context: no folder ${dirs[0]}`); return 2; }
  const own = path.resolve(root, `${file}.dockerignore`);
  const ignoreFile = [own, path.join(root, '.dockerignore')].find((f) => existsSync(f));
  const result = summarise(scan(root, ignoreFile ? parseIgnore(readFileSync(ignoreFile, 'utf8')) : []));
  console.log(argv.includes('--json') ? JSON.stringify(result, null, 2) : format(result, ignoreFile && path.relative(root, ignoreFile)));
  return result.secrets.length || result.heavy.some((h) => h.name === '.git/') ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
