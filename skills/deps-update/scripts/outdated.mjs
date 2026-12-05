#!/usr/bin/env node
/*
 * Outdated dependencies grouped by risk (patch / minor / major), with changelog links where they are known.
 * npm, pnpm, composer, pip, poetry, uv. Usage: node outdated.mjs [dir] [--json]
 */

import { runSync } from './launch.mjs';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run = (cmd, args, cwd) => {
  const r = runSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 180_000 });
  return r.error ? null : r.stdout || '';
};
const parse = (text) => {
  try { return JSON.parse(text); } catch { return null; }
};

export function bump(current, latest) {
  const a = String(current || '').replace(/^[^\d]*/, '').split(/[.+-]/).map(Number);
  const b = String(latest || '').replace(/^[^\d]*/, '').split(/[.+-]/).map(Number);
  if (!b.length || Number.isNaN(b[0])) return 'unknown';
  if (a[0] !== b[0]) return 'major';
  if (a[0] === 0 && a[1] !== b[1]) return 'major';
  if (a[1] !== b[1]) return 'minor';
  if (a[2] !== b[2]) return 'patch';
  return 'other';
}

const repoUrl = (repo) => {
  const url = typeof repo === 'string' ? repo : repo?.url;
  if (!url) return '';
  const m = String(url).replace(/^git\+/, '').replace(/\.git$/, '').match(/github\.com[/:]([^/]+\/[^/#]+)/);
  return m ? `https://github.com/${m[1]}/releases` : '';
};

export function fromNpm(json, dir = '') {
  return Object.entries(json || {}).map(([name, v]) => {
    const info = Array.isArray(v) ? v[0] : v;
    let changelog = '';
    try { changelog = repoUrl(JSON.parse(readFileSync(path.join(dir, 'node_modules', name, 'package.json'), 'utf8')).repository); } catch {}
    return { name, current: info.current || '-', wanted: info.wanted, latest: info.latest, type: /dev/i.test(info.type || info.dependencyType || '') ? 'dev' : 'prod', changelog: changelog || `https://www.npmjs.com/package/${name}?activeTab=versions`, deprecated: Boolean(info.isDeprecated) };
  });
}

export function fromComposer(json, dir = '') {
  return (json?.installed || []).filter((p) => p['latest-status'] !== 'up-to-date').map((p) => {
    let changelog = '';
    try {
      const meta = JSON.parse(readFileSync(path.join(dir, 'vendor', p.name, 'composer.json'), 'utf8'));
      changelog = repoUrl(meta.support?.source || meta.homepage);
    } catch {}
    return { name: p.name, current: String(p.version).replace(/^v/, ''), wanted: '', latest: String(p.latest).replace(/^v/, ''), type: 'prod', changelog: changelog || `https://packagist.org/packages/${p.name}`, deprecated: Boolean(p.abandoned) };
  });
}

export function fromPip(json) {
  return (json || []).map((p) => ({ name: p.name, current: p.version, wanted: '', latest: p.latest_version, type: 'prod', changelog: `https://pypi.org/project/${p.name}/#history`, deprecated: false }));
}

export function fromPoetry(text) {
  return text.split('\n').map((l) => l.trim().match(/^([A-Za-z0-9_.-]+)\s+(?:\(!\)\s+)?(\S+)\s+(\S+)/)).filter(Boolean)
    .map(([, name, current, latest]) => ({ name, current, wanted: '', latest, type: 'prod', changelog: `https://pypi.org/project/${name}/#history`, deprecated: false }));
}

export function group(packages) {
  const groups = { major: [], minor: [], patch: [], other: [], missing: [] };
  for (const p of packages) {
    const kind = !p.current || p.current === '-' ? 'missing' : bump(p.current, p.latest);
    (groups[kind] || groups.other).push({ ...p, bump: kind });
  }
  return groups;
}

export function format(results) {
  const out = [];
  for (const r of results) {
    const g = group(r.packages);
    out.push(`${r.manager}: ${r.packages.length - g.missing.length} outdated (major ${g.major.length}, minor ${g.minor.length}, patch ${g.patch.length})${r.note ? ` (${r.note})` : ''}`);
    if (g.missing.length) out.push(`  not installed (${g.missing.length}): install dependencies first (npm ci / composer install) for accurate versions`);
    for (const kind of ['patch', 'minor', 'major', 'other']) {
      if (!g[kind].length) continue;
      out.push(`  ${kind}:`);
      for (const p of g[kind]) out.push(`    ${p.name} ${p.current} -> ${p.latest}${p.type === 'dev' ? ' [dev]' : ''}${p.deprecated ? ' DEPRECATED/ABANDONED' : ''}${kind === 'major' || kind === 'other' ? `  ${p.changelog}` : ''}`);
    }
  }
  return out.join('\n') || 'no supported package manager found';
}

function main(argv) {
  const dir = path.resolve(argv.find((a) => !a.startsWith('--')) || '.');
  const has = (f) => existsSync(path.join(dir, f));
  const results = [];
  if (has('package.json')) {
    if (has('pnpm-lock.yaml')) results.push({ manager: 'pnpm', packages: fromNpm(parse(run('pnpm', ['outdated', '--format', 'json'], dir) || '{}'), dir) });
    else if (has('yarn.lock')) results.push({ manager: 'yarn', packages: [], note: 'run `yarn outdated` (classic) or `yarn upgrade-interactive` (berry) yourself' });
    else results.push({ manager: 'npm', packages: fromNpm(parse(run('npm', ['outdated', '--json', '--long'], dir) || '{}'), dir) });
  }
  if (has('composer.json')) results.push({ manager: 'composer', packages: fromComposer(parse(run('composer', ['outdated', '--direct', '--format=json', '--no-interaction'], dir) || '{}'), dir) });
  if (has('poetry.lock')) results.push({ manager: 'poetry', packages: fromPoetry(run('poetry', ['show', '--outdated', '--top-level'], dir) || '') });
  else if (has('uv.lock')) results.push({ manager: 'uv', packages: fromPip(parse(run('uv', ['pip', 'list', '--outdated', '--format', 'json'], dir) || '[]')) });
  else if (has('requirements.txt') || has('pyproject.toml')) results.push({ manager: 'pip', packages: fromPip(parse(run('pip', ['list', '--outdated', '--format=json'], dir) || '[]')), note: 'pip lists the active environment; activate the project venv first' });
  console.log(argv.includes('--json') ? JSON.stringify(results.map((r) => ({ ...r, groups: group(r.packages) })), null, 2) : format(results));
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
