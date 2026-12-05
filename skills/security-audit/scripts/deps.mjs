#!/usr/bin/env node
/*
 * Dependency vulnerability audit with compact output.
 * Uses the ecosystem's own audit tool when present (npm, pnpm, composer, pip-audit), otherwise OSV.dev.
 * Usage: node deps.mjs [dir] [--osv] [--offline] [--json]
 */

import { runSync } from './launch.mjs';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OSV = 'https://api.osv.dev/v1';
const SEVERITY_ORDER = ['critical', 'high', 'moderate', 'medium', 'low', 'info', 'unknown'];

const readText = (file) => {
  try { return readFileSync(file, 'utf8'); } catch { return ''; }
};
const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
};

const run = (cmd, args, cwd) => {
  const result = runSync(cmd, args, { cwd, encoding: 'utf8', maxBuffer: 128 * 1024 * 1024, timeout: 180_000 });
  if (result.error) return null;
  return { code: result.status, stdout: result.stdout || '', stderr: result.stderr || '' };
};
const has = (cmd, cwd) => {
  const probe = runSync(cmd, ['--version'], { cwd, encoding: 'utf8', timeout: 20_000 });
  return !probe.error && probe.status === 0;
};


export function npmPackages(lock) {
  const out = new Map();
  if (lock?.packages) {
    const root = lock.packages[''] || {};
    const declared = new Set(Object.keys({ ...root.dependencies, ...root.devDependencies, ...root.optionalDependencies, ...root.peerDependencies }));
    for (const [key, info] of Object.entries(lock.packages)) {
      if (!key || !info?.version || info.link) continue;
      const name = info.name || key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
      const topLevel = key.split('node_modules/').length === 2;
      out.set(`${name}@${info.version}`, { name, version: info.version, dev: Boolean(info.dev), direct: topLevel && declared.has(name) });
    }
  } else if (lock?.dependencies) {
    const walk = (deps, depth) => {
      for (const [name, info] of Object.entries(deps)) {
        if (info?.version && !/^(file|link|git)/.test(info.version)) out.set(`${name}@${info.version}`, { name, version: info.version, dev: Boolean(info.dev), direct: depth === 0 });
        if (info?.dependencies) walk(info.dependencies, depth + 1);
      }
    };
    walk(lock.dependencies, 0);
  }
  return [...out.values()];
}

export function yarnPackages(text) {
  const out = new Map();
  let names = [];
  for (const line of text.split(/\r?\n/)) {
    if (/^\S/.test(line) && line.trim().endsWith(':') && !line.startsWith('#')) {
      names = line.slice(0, -1).split(',').map((s) => s.trim().replace(/^"|"$/g, ''))
        .map((spec) => spec.slice(0, spec.indexOf('@', 1) > 0 ? spec.indexOf('@', 1) : spec.length))
        .filter((n) => n && n !== '__metadata');
      continue;
    }
    const version = line.match(/^\s+version:?\s+"?([^"\s]+)"?/);
    if (version && names.length) {
      for (const name of new Set(names)) out.set(`${name}@${version[1]}`, { name, version: version[1] });
      names = [];
    }
  }
  return [...out.values()];
}

export function composerPackages(lock) {
  return [...(lock?.packages || []), ...(lock?.['packages-dev'] || []).map((p) => ({ ...p, dev: true }))]
    .filter((p) => p.name && p.version)
    .map((p) => ({ name: p.name, version: String(p.version).replace(/^v/, ''), dev: Boolean(p.dev) }));
}

export function pythonPackages(dir) {
  const out = new Map();
  const poetry = readText(path.join(dir, 'poetry.lock'));
  for (const block of poetry.split(/\n\[\[package\]\]\n/)) {
    const name = block.match(/^name = "([^"]+)"/m)?.[1];
    const version = block.match(/^version = "([^"]+)"/m)?.[1];
    if (name && version) out.set(`${name}@${version}`, { name, version });
  }
  for (const file of ['requirements.txt', 'requirements-dev.txt', 'requirements/base.txt', 'requirements/prod.txt']) {
    for (const line of readText(path.join(dir, file)).split(/\r?\n/)) {
      const m = line.match(/^\s*([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?\s*==\s*([A-Za-z0-9_.+-]+)/);
      if (m) out.set(`${m[1]}@${m[2]}`, { name: m[1], version: m[2] });
    }
  }
  return [...out.values()];
}


export function parseNpmAudit(json) {
  return Object.values(json?.vulnerabilities || {}).map((v) => {
    const advisories = (v.via || []).filter((x) => typeof x === 'object');
    const fix = v.fixAvailable;
    return {
      name: v.name,
      version: v.range || '',
      severity: v.severity || 'unknown',
      fixed: fix === true ? 'npm audit fix' : fix && typeof fix === 'object' ? `${fix.name}@${fix.version}${fix.isSemVerMajor ? ' (major)' : ''}` : 'no fix',
      ids: advisories.map((a) => (a.url || '').split('/').pop() || a.source).filter(Boolean),
      title: advisories[0]?.title || (v.via || []).filter((x) => typeof x === 'string').map((x) => `via ${x}`).join(', '),
      direct: Boolean(v.isDirect)
    };
  });
}

export function parsePnpmAudit(json) {
  return Object.values(json?.advisories || {}).map((a) => ({
    name: a.module_name,
    version: [...new Set((a.findings || []).map((f) => f.version))].join(', ') || a.vulnerable_versions,
    severity: a.severity || 'unknown',
    fixed: a.patched_versions || 'no fix',
    ids: [a.github_advisory_id, ...(a.cves || [])].filter(Boolean),
    title: a.title || '',
    direct: (a.findings || []).some((f) => (f.paths || []).some((p) => p.split('>').length <= 2))
  }));
}

export function parseComposerAudit(json) {
  const out = [];
  for (const [name, list] of Object.entries(json?.advisories || {})) {
    for (const a of Array.isArray(list) ? list : Object.values(list)) {
      out.push({ name, version: a.affectedVersions || '', severity: (a.severity || 'unknown').toLowerCase(), fixed: '', ids: [a.advisoryId, a.cve].filter(Boolean), title: a.title || '', direct: null });
    }
  }
  return out;
}

export function parsePipAudit(json) {
  const deps = Array.isArray(json) ? json : json?.dependencies || [];
  return deps.flatMap((d) => (d.vulns || []).map((v) => ({
    name: d.name,
    version: d.version,
    severity: 'unknown',
    fixed: (v.fix_versions || []).join(', ') || 'no fix',
    ids: [v.id, ...(v.aliases || [])].filter(Boolean),
    title: (v.description || '').split('\n')[0].slice(0, 100),
    direct: null
  })));
}


const osvSeverity = (vuln) => {
  const db = vuln.database_specific?.severity;
  if (db) return String(db).toLowerCase();
  const score = (vuln.severity || []).map((s) => Number(String(s.score).match(/^\d+(\.\d+)?$/)?.[0])).find((n) => !Number.isNaN(n));
  if (score >= 9) return 'critical';
  if (score >= 7) return 'high';
  if (score >= 4) return 'medium';
  if (score > 0) return 'low';
  return 'unknown';
};

const osvFixed = (vuln, name) => {
  const fixes = new Set();
  for (const affected of vuln.affected || []) {
    if (affected.package?.name?.toLowerCase() !== name.toLowerCase()) continue;
    for (const range of affected.ranges || []) for (const event of range.events || []) if (event.fixed) fixes.add(event.fixed);
  }
  return [...fixes].join(' | ') || 'no fix';
};

export async function osvAudit(packages, ecosystem, fetchImpl = globalThis.fetch) {
  const findings = [];
  const details = new Map();
  for (let i = 0; i < packages.length; i += 500) {
    const batch = packages.slice(i, i + 500);
    const response = await fetchImpl(`${OSV}/querybatch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ queries: batch.map((p) => ({ package: { name: p.name, ecosystem }, version: p.version })) }),
      signal: AbortSignal.timeout(60_000)
    });
    if (!response.ok) throw new Error(`OSV HTTP ${response.status}`);
    const { results = [] } = await response.json();
    results.forEach((result, index) => {
      for (const vuln of result.vulns || []) findings.push({ pkg: batch[index], id: vuln.id });
    });
  }
  const ids = [...new Set(findings.map((f) => f.id))].slice(0, 80);
  await Promise.all(ids.map(async (id) => {
    try {
      const response = await fetchImpl(`${OSV}/vulns/${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(30_000) });
      if (response.ok) details.set(id, await response.json());
    } catch {}
  }));
  const grouped = new Map();
  for (const { pkg, id } of findings) {
    const key = `${pkg.name}@${pkg.version}`;
    const vuln = details.get(id) || { id };
    const entry = grouped.get(key) || { name: pkg.name, version: pkg.version, severity: 'unknown', fixed: '', ids: [], title: '', direct: pkg.direct ?? null, dev: pkg.dev };
    entry.ids.push(id);
    const severity = osvSeverity(vuln);
    if (SEVERITY_ORDER.indexOf(severity) < SEVERITY_ORDER.indexOf(entry.severity)) entry.severity = severity;
    entry.fixed = entry.fixed || osvFixed(vuln, pkg.name);
    entry.title = entry.title || vuln.summary || '';
    grouped.set(key, entry);
  }
  return [...grouped.values()];
}


export function detect(dir) {
  const found = [];
  if (existsSync(path.join(dir, 'package-lock.json')) || existsSync(path.join(dir, 'npm-shrinkwrap.json'))) found.push('npm');
  if (existsSync(path.join(dir, 'pnpm-lock.yaml'))) found.push('pnpm');
  if (existsSync(path.join(dir, 'yarn.lock'))) found.push('yarn');
  if (existsSync(path.join(dir, 'composer.lock'))) found.push('composer');
  if (['poetry.lock', 'requirements.txt', 'requirements-dev.txt', 'Pipfile.lock'].some((f) => existsSync(path.join(dir, f)))) found.push('python');
  return found;
}

async function auditEcosystem(kind, dir, { forceOsv, offline }) {
  const lockPath = path.join(dir, existsSync(path.join(dir, 'package-lock.json')) ? 'package-lock.json' : 'npm-shrinkwrap.json');
  const packagesFor = () => {
    if (kind === 'npm') return { list: npmPackages(readJson(lockPath)), ecosystem: 'npm' };
    if (kind === 'yarn') return { list: yarnPackages(readText(path.join(dir, 'yarn.lock'))), ecosystem: 'npm' };
    if (kind === 'composer') return { list: composerPackages(readJson(path.join(dir, 'composer.lock'))), ecosystem: 'Packagist' };
    if (kind === 'python') return { list: pythonPackages(dir), ecosystem: 'PyPI' };
    return { list: [], ecosystem: 'npm' };
  };
  if (offline) return { kind, tool: 'offline', packages: packagesFor().list.length, findings: [] };
  if (!forceOsv) {
    if (kind === 'npm' && has('npm', dir)) {
      const r = run('npm', ['audit', '--json'], dir);
      const json = r && (() => { try { return JSON.parse(r.stdout); } catch { return null; } })();
      if (json?.vulnerabilities) return { kind, tool: 'npm audit', findings: parseNpmAudit(json) };
    }
    if (kind === 'pnpm' && has('pnpm', dir)) {
      const r = run('pnpm', ['audit', '--json'], dir);
      const json = r && (() => { try { return JSON.parse(r.stdout); } catch { return null; } })();
      if (json?.advisories) return { kind, tool: 'pnpm audit', findings: parsePnpmAudit(json) };
    }
    if (kind === 'composer' && has('composer', dir)) {
      const r = run('composer', ['audit', '--format=json', '--locked', '--no-interaction'], dir);
      const json = r && (() => { try { return JSON.parse(r.stdout); } catch { return null; } })();
      if (json?.advisories) return { kind, tool: 'composer audit', findings: parseComposerAudit(json) };
    }
    if (kind === 'python' && has('pip-audit', dir) && existsSync(path.join(dir, 'requirements.txt'))) {
      const r = run('pip-audit', ['-f', 'json', '-r', 'requirements.txt', '--progress-spinner', 'off'], dir);
      const json = r && (() => { try { return JSON.parse(r.stdout); } catch { return null; } })();
      if (json) return { kind, tool: 'pip-audit', findings: parsePipAudit(json) };
    }
  }
  if (kind === 'pnpm') return { kind, tool: 'none', findings: [], note: 'pnpm not available; run `pnpm audit` or use --osv with a package-lock.json' };
  const { list, ecosystem } = packagesFor();
  if (!list.length) return { kind, tool: 'OSV', packages: 0, findings: [], note: 'no pinned versions found' };
  return { kind, tool: 'OSV.dev', packages: list.length, findings: await osvAudit(list, ecosystem) };
}

export function format(results) {
  const lines = [];
  for (const r of results) {
    const counts = {};
    for (const f of r.findings) counts[f.severity] = (counts[f.severity] || 0) + 1;
    const summary = Object.entries(counts).sort((a, b) => SEVERITY_ORDER.indexOf(a[0]) - SEVERITY_ORDER.indexOf(b[0])).map(([s, n]) => `${s} ${n}`).join(', ');
    lines.push(`${r.kind}: ${r.tool}${r.packages !== undefined ? ` (${r.packages} packages)` : ''}: ${r.findings.length ? summary : 'no known vulnerabilities'}${r.note ? ` (${r.note})` : ''}${r.error ? ` (error: ${r.error})` : ''}`);
    const sorted = [...r.findings].sort((a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity) || Number(Boolean(b.direct)) - Number(Boolean(a.direct)));
    for (const f of sorted.slice(0, 40)) {
      const tags = [f.direct === true ? 'direct' : f.direct === false ? 'transitive' : '', f.dev ? 'dev' : ''].filter(Boolean).join(', ');
      lines.push(`  ${f.severity.toUpperCase().padEnd(8)} ${f.name} ${f.version} -> ${f.fixed || '?'}  ${f.ids.slice(0, 3).join(' ')}  ${f.title.slice(0, 90)}${tags ? `  [${tags}]` : ''}`);
    }
    if (sorted.length > 40) lines.push(`  … ${sorted.length - 40} more (use --json)`);
  }
  return lines.join('\n');
}

async function main(argv) {
  const dir = path.resolve(argv.find((a) => !a.startsWith('--')) || '.');
  const opts = { forceOsv: argv.includes('--osv'), offline: argv.includes('--offline') };
  const kinds = detect(dir);
  if (!kinds.length) {
    console.log('deps: no supported lockfile found (package-lock.json, pnpm-lock.yaml, yarn.lock, composer.lock, poetry.lock, requirements.txt).');
    return;
  }
  const results = [];
  for (const kind of kinds) {
    try {
      results.push(await auditEcosystem(kind, dir, opts));
    } catch (error) {
      results.push({ kind, tool: 'failed', findings: [], error: error.message });
    }
  }
  if (argv.includes('--json')) console.log(JSON.stringify(results, null, 2));
  else console.log(format(results));
  process.exitCode = results.some((r) => r.findings.some((f) => f.severity === 'critical' || f.severity === 'high')) ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
