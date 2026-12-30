#!/usr/bin/env node
/*
 * What this project really has installed, and which rules of this skill apply to it. Reads the version of each
 * framework from node_modules or vendor/composer/installed.json first, then from a lock file (package-lock.json,
 * pnpm-lock.yaml, yarn.lock, composer.lock, uv.lock, poetry.lock, Gemfile.lock, go.mod, pubspec.lock,
 * packages.lock.json), then from the declared range, and says which. With a reference file for the framework it prints
 * the ids of the rules whose version range covers the installed version, so only those lines are read. --find <name>
 * looks the symbol up in the installed package itself (type declarations first, then sources) and prints file and
 * line: not found means the version does not have it. Reads files only; no network.
 * Usage: node installed.mjs [package...] [--find <symbol>] [--project <dir>] [--json]
 *        exit 0 found, 1 a named package or symbol was not found, 2 usage
 */
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REFERENCES = path.join(HERE, '..', 'reference');
const KNOWN = { next: 'nextjs', react: 'react', vue: 'vue', '@angular/core': 'angular', express: 'express', hono: 'hono', astro: 'astro', electron: 'electron', tailwindcss: 'tailwind', 'pg-boss': 'pg-boss', 'laravel/framework': 'laravel', php: 'php', django: 'django', pydantic: 'pydantic', sqlalchemy: 'sqlalchemy', rails: 'rails', flutter: 'flutter' };
const PACKAGE = /^(?:@[a-z0-9~][\w.~-]*\/)?[a-z0-9~][\w.~-]*(?:\/[a-z0-9][\w.-]*)*$/i;
const SYMBOL = /^[A-Za-z_$][\w$]{0,99}$/;
const SOURCES = /\.(?:d\.[cm]?ts|php|py|rb|go)$/;
const MAX_FILES = 6000;

const read = (root, rel) => { try { return readFileSync(path.join(root, rel), 'utf8'); } catch { return ''; } };
const json = (root, rel) => { try { return JSON.parse(read(root, rel)); } catch { return null; } };
const plain = (version) => String(version || '').replace(/^v/, '').match(/^\d+(?:\.\d+){0,3}/)?.[0] || '';
const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function locked(root, name) {
  const npm = json(root, 'package-lock.json');
  const own = npm?.packages?.[`node_modules/${name}`] || npm?.dependencies?.[name];
  if (own?.version) return [plain(own.version), 'package-lock.json'];
  const yarn = read(root, 'yarn.lock').match(new RegExp(`^"?${escape(name)}@[^\\n]{1,300}:\\n {2}version:? "?([\\d.]+)`, 'm'));
  if (yarn) return [yarn[1], 'yarn.lock'];
  const pnpm = read(root, 'pnpm-lock.yaml').match(new RegExp(`^ {2}['"]?/?${escape(name)}[@/](\\d[\\d.]*)`, 'm'));
  if (pnpm) return [pnpm[1], 'pnpm-lock.yaml'];
  const composer = json(root, 'composer.lock');
  const php = [...(composer?.packages || []), ...(composer?.['packages-dev'] || [])].find((p) => p.name === name);
  if (php) return [plain(php.version), 'composer.lock'];
  for (const file of ['uv.lock', 'poetry.lock']) {
    const m = read(root, file).replace(/\r/g, '').match(new RegExp(`^name = "${escape(name)}"\\nversion = "([\\d.]+)`, 'mi'));
    if (m) return [m[1], file];
  }
  const gem = read(root, 'Gemfile.lock').match(new RegExp(`^ {4}${escape(name)} \\(([\\d.]+)`, 'm'));
  if (gem) return [gem[1], 'Gemfile.lock'];
  const go = read(root, 'go.mod').match(new RegExp(`^(?:require )?\\s?${escape(name)} v([\\d.]+)`, 'm'));
  if (go) return [go[1], 'go.mod'];
  const dart = read(root, 'pubspec.lock').replace(/\r/g, '').match(new RegExp(`^ {2}${escape(name)}:\\n(?: {4}[^\\n]{0,300}\\n){1,12}? {4}version: "([\\d.]+)`, 'm'));
  if (dart) return [dart[1], 'pubspec.lock'];
  const nuget = Object.values(json(root, 'packages.lock.json')?.dependencies || {}).map((d) => Object.entries(d).find(([k]) => k.toLowerCase() === name.toLowerCase())?.[1]?.resolved).find(Boolean);
  return nuget ? [plain(nuget), 'packages.lock.json'] : null;
}

function declared(root, name) {
  const pkg = json(root, 'package.json');
  const composer = json(root, 'composer.json');
  const range = pkg?.dependencies?.[name] || pkg?.devDependencies?.[name] || composer?.require?.[name] || composer?.['require-dev']?.[name];
  if (range) return [String(range).match(/\d+(?:\.\d+){0,2}/)?.[0] || '', `range ${range}, nothing installed`];
  const text = `${read(root, 'requirements.txt')}\n${read(root, 'pyproject.toml')}`;
  const m = text.match(new RegExp(`^\\s{0,8}["']?${escape(name)}(?:\\[[^\\]]{0,80}\\])?\\s?([=~<>!]=?[^"'\\n#]{1,60})`, 'mi'));
  return m ? [m[1].match(/\d+(?:\.\d+){0,2}/)?.[0] || '', `range ${m[1].trim()}, nothing installed`] : null;
}

export function versionOf(root, name) {
  const node = json(root, `node_modules/${name}/package.json`);
  if (node?.version) return { name, version: plain(node.version), from: 'node_modules', dir: `node_modules/${name}` };
  const list = json(root, 'vendor/composer/installed.json');
  const vendor = (Array.isArray(list) ? list : list?.packages || []).find((p) => p.name === name);
  if (vendor) return { name, version: plain(vendor.version), from: 'vendor', dir: `vendor/${name}` };
  const hit = locked(root, name) || declared(root, name);
  return hit && hit[0] ? { name, version: hit[0], from: hit[1], dir: null } : null;
}

const parts = (v) => v.split('.').map(Number);
const compareVersions = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};

export function covers(range, version) {
  const text = range.trim();
  if (text === 'any' || text === '*') return true;
  const open = text.match(/^(\d+(?:\.\d+)*)\+$/);
  if (open) return compareVersions(version, open[1]) >= 0;
  const span = text.match(/^(\d+(?:\.\d+)*) ?(?:-|to) ?(\d+(?:\.\d+)*)$/);
  if (span) return compareVersions(version, span[1]) >= 0 && compareVersions(parts(version).slice(0, parts(span[2]).length).join('.'), span[2]) <= 0;
  return parts(text).every((n, i) => !Number.isFinite(n) || n === (parts(version)[i] || 0));
}

export function rulesFor(id, version, folder = REFERENCES) {
  const text = read(folder, `${id}.md`);
  return [...text.matchAll(/^- \*\*([\w./-]+)\*\* \((\w+), ([^)]{1,40})\)/gm)].filter((m) => covers(m[3], version)).map((m) => ({ id: m[1], severity: m[2] }));
}

export function findSymbol(root, dir, symbol) {
  const re = new RegExp(`(?:^|[^\\w$])${escape(symbol)}(?:$|[^\\w$])`);
  const define = new RegExp(`(?:function|class|interface|type|const|let|var|def|enum|trait|func)\\s+${escape(symbol)}(?:$|[^\\w$])`);
  const hits = [];
  let count = 0;
  const walk = (at) => {
    let entries = [];
    try { entries = readdirSync(at, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (count >= MAX_FILES) return;
      const full = path.join(at, e.name);
      if (e.isDirectory()) { if (!['node_modules', 'test', 'tests', '__tests__'].includes(e.name)) walk(full); continue; }
      if (!SOURCES.test(e.name) || statSync(full).size > 2 * 1024 * 1024) continue;
      count += 1;
      const lines = readFileSync(full, 'utf8').split('\n');
      for (let i = 0; i < lines.length && hits.length < 400; i++) {
        const line = lines[i].slice(0, 2000);
        if (re.test(line)) hits.push({ file: path.relative(root, full).split(path.sep).join('/'), line: i + 1, defines: define.test(line), text: line.trim().slice(0, 160), deprecated: lines.slice(Math.max(0, i - 6), i).some((l) => /@deprecated/.test(l)) });
      }
    }
  };
  walk(path.join(root, dir));
  return hits.sort((a, b) => Number(b.defines) - Number(a.defines) || a.file.length - b.file.length || a.line - b.line).slice(0, 5);
}

function main(argv) {
  const opts = { names: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--find' || argv[i] === '--project') opts[argv[i].slice(2)] = argv[++i];
    else if (argv[i] === '--json') opts.json = true;
    else opts.names.push(argv[i]);
  }
  if (opts.names.some((n) => !PACKAGE.test(n)) || ('find' in opts && (!SYMBOL.test(opts.find || '') || !opts.names.length))) {
    console.error('usage: installed.mjs [package...] [--find <symbol>, with the package] [--project <dir>] [--json]');
    return 2;
  }
  const root = path.resolve(opts.project || '.');
  if (!existsSync(root)) { console.error(`installed: no folder ${opts.project}`); return 2; }
  const wanted = opts.names.length ? opts.names : Object.keys(KNOWN);
  const found = wanted.map((n) => versionOf(root, n)).filter(Boolean).map((f) => {
    const id = KNOWN[f.name];
    const rules = id ? rulesFor(id, f.version) : [];
    const docs = f.dir ? ['dist/docs', 'docs', 'llms.txt'].map((d) => `${f.dir}/${d}`).find((d) => existsSync(path.join(root, d))) || null : null;
    return { ...f, reference: id && existsSync(path.join(REFERENCES, `${id}.md`)) ? `reference/${id}.md` : null, rules, docs, find: opts.find ? (f.dir ? findSymbol(root, f.dir, opts.find) : null) : undefined };
  });
  const missing = opts.names.filter((n) => !found.some((f) => f.name === n));
  if (opts.json) console.log(JSON.stringify({ found, missing }, null, 2));
  else {
    for (const f of found) {
      console.log(`${f.name} ${f.version} (${f.from})${f.docs ? `  docs ${f.docs}` : ''}`);
      if (f.reference) console.log(f.rules.length ? `  read in ${f.reference}: ${f.rules.map((r) => `${r.id} (${r.severity})`).join(', ')}` : `  ${f.reference}: no rule for this version`);
      if (f.find === null) console.log(`  ${opts.find}: its files are not in this folder: ask the language (python -m pydoc, go doc, gem open)`);
      else if (f.find) console.log(f.find.length ? f.find.map((h) => `  ${opts.find}: ${h.file}:${h.line}${h.deprecated ? ' (deprecated)' : ''}  ${h.text}`).join('\n') : `  ${opts.find}: not in ${f.name} ${f.version}: do not use it`);
    }
    for (const n of missing) console.log(`${n}: not in this project`);
    if (!found.length && !missing.length) console.log('no known framework in this folder: name a package');
  }
  return missing.length || found.some((f) => f.find === null || f.find?.length === 0) ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
