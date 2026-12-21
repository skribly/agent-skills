#!/usr/bin/env node
/*
 * Looks a package up in its public registry before it is installed: does it exist, how old is it, who uses it, is it
 * deprecated, does it run a script on install, which licence, are there known advisories, and is its name one slip away
 * from a well-known package or one the project has. Agents invent package names, and invented names get registered by
 * strangers, so a name from memory is a guess until this says otherwise. Reads npm, PyPI and Packagist plus OSV.dev;
 * only the package name and version leave the machine, and a scope with its own registry in .npmrc is never sent.
 * Usage: node vet.mjs <name[@version]>... [--ecosystem npm|pypi|packagist] [--json] [--project <dir>]
 *        node vet.mjs --diff [--base <ref>]   (the dependencies the change adds)
 * Exit codes: 0 every package is fine, 1 at least one needs a decision or must not be installed, 2 usage error,
 * 3 the registry did not answer. Zero dependencies, Node 20+.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { revArgs, runSync } from './launch.mjs';

const USAGE = 'usage: node vet.mjs <name[@version]>... | --diff [--base <ref>]  [--ecosystem npm|pypi|packagist] [--json] [--project <dir>]';
const DAY = 86400000;
const NEW_PACKAGE_DAYS = 90;
const NEW_VERSION_DAYS = 7;
const FEW_DOWNLOADS = 1000;
const MANY_DOWNLOADS = 100000;
const OSV_NAME = { npm: 'npm', pypi: 'PyPI', packagist: 'Packagist' };
const NAME = {
  npm: /^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-zA-Z0-9~-][a-zA-Z0-9._~-]*$/,
  pypi: /^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$/,
  packagist: /^[a-z0-9]([_.-]?[a-z0-9]+)*\/[a-z0-9](([_.]|-{1,2})?[a-z0-9]+)*$/
};
const KNOWN = {
  npm: 'react react-dom next vue nuxt svelte astro angular express fastify koa lodash axios zod yup joi dayjs date-fns moment uuid nanoid chalk commander yargs dotenv typescript eslint prettier vite vitest jest mocha chai playwright puppeteer cypress webpack rollup esbuild tailwindcss postcss sass redux zustand jotai swr react-router react-hook-form framer-motion three d3 chart.js socket.io ws pg mysql2 mongoose prisma drizzle-orm sequelize typeorm redis ioredis bcrypt jsonwebtoken passport helmet cors multer sharp nodemailer stripe openai graphql rxjs cross-env rimraf glob semver'.split(' '),
  pypi: 'requests numpy pandas scipy matplotlib scikit-learn django flask fastapi pydantic sqlalchemy alembic celery redis psycopg2 psycopg pytest httpx aiohttp boto3 pillow beautifulsoup4 lxml pyyaml jinja2 click typer rich uvicorn gunicorn cryptography python-dateutil python-dotenv openai anthropic transformers torch tensorflow opencv-python setuptools wheel black ruff mypy'.split(' '),
  packagist: 'laravel/framework symfony/console symfony/http-foundation guzzlehttp/guzzle monolog/monolog phpunit/phpunit nesbot/carbon doctrine/orm twig/twig predis/predis league/flysystem spatie/laravel-permission livewire/livewire pestphp/pest'.split(' ')
};

/** Splits name@version, also for @scope/name@version and name==version of pip. */
export function parseSpec(spec) {
  const pip = /^([^=<>!~\s]+)==(.+)$/.exec(spec);
  if (pip) return { name: pip[1], version: pip[2] };
  const at = spec.indexOf('@', 1);
  return at === -1 ? { name: spec, version: null } : { name: spec.slice(0, at), version: spec.slice(at + 1) || null };
}

/** One slip apart: a letter added, dropped, changed or two swapped, or only the separators or a "js" ending differ. */
export function oneSlip(a, b) {
  if (a === b) return false;
  const bare = (s) => s.toLowerCase().replace(/[._-]/g, '').replace(/js$/, '');
  if (bare(a) === bare(b)) return true;
  if (Math.min(a.length, b.length) < 4 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const [x, y] = [a.slice(i), b.slice(i)];
  return x.slice(1) === y || x === y.slice(1) || x.slice(1) === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
}

/** The npm scopes with a registry of their own and whether the default registry is not the public one; no token is read. */
export function privateScopes(npmrc) {
  const scopes = [];
  let ownDefault = false;
  for (const line of String(npmrc).split(/\r?\n/)) {
    const m = /^\s*(?:(@[^:\s]+):)?registry\s*=\s*(\S+)/.exec(line);
    if (!m || /^https?:\/\/registry\.(npmjs\.org|yarnpkg\.com)\/?$/.test(m[2])) continue;
    if (m[1]) scopes.push(m[1]);
    else ownDefault = true;
  }
  return { scopes, ownDefault };
}

const days = (from, now) => (from ? Math.floor((now - new Date(from).getTime()) / DAY) : null);
const text = (v) => (typeof v === 'string' ? v : v?.type || v?.name || '');

/* One shape for the three registries, or null when the package does not exist. */
const REGISTRY = {
  async npm(name, version, get) {
    const doc = await get(`https://registry.npmjs.org/${name.replace('/', '%2F')}`);
    if (!doc) return null;
    const latest = doc['dist-tags']?.latest;
    const wanted = version && (doc['dist-tags']?.[version] || (doc.versions?.[version] ? version : null));
    const use = version && /^\d+\.\d+\.\d+/.test(version) ? wanted : wanted || latest;
    const v = doc.versions?.[use];
    const count = await get(`https://api.npmjs.org/downloads/point/last-week/${name}`).catch(() => null);
    return {
      version: use || null,
      missingVersion: !use || !v,
      created: doc.time?.created,
      released: doc.time?.[use],
      versions: Object.keys(doc.versions || {}).length,
      downloads: count?.downloads ?? null,
      deprecated: v?.deprecated ? String(v.deprecated) : null,
      scripts: ['preinstall', 'install', 'postinstall'].filter((s) => v?.scripts?.[s]),
      license: text(v?.license),
      repository: text(doc.repository) || doc.repository?.url || null,
      taken: /-security(\.|$)/.test(use || '') && /security holding/i.test(doc.description || '')
    };
  },
  async pypi(name, version, get) {
    const doc = await get(`https://pypi.org/pypi/${name}/json`);
    if (!doc) return null;
    const use = version || doc.info?.version;
    const files = doc.releases?.[use];
    const dates = Object.values(doc.releases || {}).flat().map((f) => f.upload_time_iso_8601).filter(Boolean).sort();
    return {
      version: use,
      missingVersion: !files,
      created: dates[0],
      released: files?.[0]?.upload_time_iso_8601,
      versions: Object.keys(doc.releases || {}).length,
      downloads: null,
      deprecated: files?.length && files.every((f) => f.yanked) ? `yanked: ${files[0].yanked_reason || 'no reason given'}` : null,
      scripts: files?.length && files.every((f) => f.packagetype === 'sdist') ? ['setup (source only)'] : [],
      license: doc.info?.license_expression || (doc.info?.license || '').split('\n')[0].slice(0, 60) || (doc.info?.classifiers || []).filter((c) => c.startsWith('License')).map((c) => c.split(' :: ').pop()).join(', '),
      repository: Object.values(doc.info?.project_urls || {}).find((u) => /git(hub|lab)|codeberg|bitbucket/.test(u)) || doc.info?.home_page || null
    };
  },
  async packagist(name, version, get) {
    const doc = (await get(`https://packagist.org/packages/${name}.json`))?.package;
    if (!doc) return null;
    const stable = Object.values(doc.versions || {}).filter((v) => !/dev|alpha|beta|rc/i.test(v.version)).sort((a, b) => (a.time < b.time ? 1 : -1));
    const v = version ? Object.values(doc.versions || {}).find((x) => x.version.replace(/^v/, '') === version.replace(/^v/, '')) : stable[0] || Object.values(doc.versions || {})[0];
    return {
      version: v?.version || null,
      missingVersion: !v,
      created: doc.time,
      released: v?.time,
      versions: Object.keys(doc.versions || {}).length,
      downloads: doc.downloads?.monthly === undefined ? null : Math.round(doc.downloads.monthly / 4),
      deprecated: doc.abandoned ? `abandoned${typeof doc.abandoned === 'string' ? `, use ${doc.abandoned}` : ''}` : null,
      scripts: v?.type === 'composer-plugin' ? ['composer plugin'] : [],
      license: (v?.license || []).join(' or '),
      repository: doc.repository || null
    };
  }
};

/** Judges one package. get(url, body?) answers parsed JSON or null for 404; installed: names the project has already. */
export async function vet({ name, version = null, ecosystem, get, installed = [], now = Date.now() }) {
  const result = { name, version, ecosystem, verdict: 'ok', stop: [], ask: [], facts: null };
  if (!NAME[ecosystem].test(name) || name.length > 214) return { ...result, verdict: 'stop', stop: ['not a valid package name'] };
  const p = await REGISTRY[ecosystem](name, version, get);
  const near = [...new Set([...KNOWN[ecosystem], ...installed])].filter((k) => oneSlip(name, k));
  if (!p) return { ...result, verdict: 'stop', stop: [`does not exist in the registry${near.length ? `; did you mean ${near.join(' or ')}?` : '; the name is invented or misspelt'}`] };
  const age = days(p.created, now);
  const fresh = days(p.released, now);
  result.version = p.version || version;
  result.facts = { ageDays: age, releasedDays: fresh, versions: p.versions, weeklyDownloads: p.downloads, license: p.license || null, repository: p.repository };
  if (p.taken) result.stop.push('the registry took this name over for security reasons');
  if (p.missingVersion) result.stop.push(`version ${version || 'latest'} does not exist`);
  if (!p.missingVersion) {
    const osv = await get('https://api.osv.dev/v1/query', { package: { name, ecosystem: OSV_NAME[ecosystem] }, version: String(p.version).replace(/^v/, '') }).catch(() => undefined);
    if (osv === undefined) result.ask.push('advisories could not be read (OSV.dev did not answer)');
    const ids = (osv?.vulns || []).filter((v) => !v.withdrawn).map((v) => v.id);
    const malicious = ids.filter((id) => id.startsWith('MAL-'));
    if (malicious.length) result.stop.push(`reported as malicious (${malicious.slice(0, 3).join(', ')})`);
    else if (ids.length) result.ask.push(`${ids.length} known ${ids.length === 1 ? 'advisory' : 'advisories'} for ${p.version} (${ids.slice(0, 3).join(', ')})`);
  }
  if (p.deprecated) result.ask.push(`deprecated: ${p.deprecated.replace(/\s+/g, ' ').slice(0, 160)}`);
  if (near.length && !(p.downloads >= MANY_DOWNLOADS) && !KNOWN[ecosystem].includes(name)) result.ask.push(`one slip away from ${near.join(', ')}`);
  if (age !== null && age < NEW_PACKAGE_DAYS) result.ask.push(`first published ${age} days ago`);
  else if (fresh !== null && fresh < NEW_VERSION_DAYS) result.ask.push(`${p.version} is ${fresh} days old; wait a week or take the version before`);
  if (p.downloads !== null && p.downloads < FEW_DOWNLOADS) result.ask.push(`${p.downloads} downloads a week`);
  if (p.scripts.length) result.ask.push(`runs code on install: ${p.scripts.join(', ')}`);
  if (!p.license) result.ask.push('no licence stated');
  else if (/GPL/i.test(p.license) && !/LGPL| OR /i.test(p.license)) result.ask.push(`licence ${p.license} binds the whole product`);
  if (!p.repository) result.ask.push('no source repository stated');
  result.verdict = result.stop.length ? 'stop' : result.ask.length ? 'ask' : 'ok';
  return result;
}

async function get(url, body) {
  const r = await fetch(url, { signal: AbortSignal.timeout(15000), headers: { accept: 'application/json', 'user-agent': 'vet-dependency', ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${new URL(url).host} answered ${r.status}`);
  return r.json();
}

const json = (value) => {
  try {
    return JSON.parse(value);
  } catch {
    return {};
  }
};
const MANIFESTS = { 'package.json': 'npm', 'composer.json': 'packagist', 'requirements.txt': 'pypi' };

/** The dependencies a manifest names, as [name, version or null]. Links, files and git addresses are left out. */
export function dependencies(file, content) {
  if (file === 'requirements.txt')
    return String(content).split(/\r?\n/).map((l) => /^([A-Za-z0-9][\w.-]*)(?:\[[^\]]*\])?\s*(?:==\s*([\w.+-]+))?/.exec(l.trim())).filter(Boolean).map((m) => [m[1], m[2] || null]);
  const doc = json(content);
  const groups = file === 'composer.json' ? [doc.require, doc['require-dev']] : [doc.dependencies, doc.devDependencies, doc.optionalDependencies, doc.peerDependencies];
  return groups.flatMap((g) => Object.entries(g || {}))
    .filter(([n, v]) => (file === 'composer.json' ? n.includes('/') : !/^(workspace|file|link|git|https?|github|catalog|npm):|\//.test(v)))
    .map(([n, v]) => [n, /^\d+\.\d+\.\d+/.test(v) ? v : null]);
}

const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

function added(project, base) {
  const git = (...args) => runSync('git', ['-C', project, ...args], { encoding: 'utf8', project });
  const out = [];
  for (const [file, ecosystem] of Object.entries(MANIFESTS)) {
    if (!existsSync(path.join(project, file))) continue;
    const before = git('show', ...revArgs([`${base}:./${file}`]));
    const old = new Set(dependencies(file, before.status === 0 ? before.stdout : '').map(([n]) => n));
    for (const [name, version] of dependencies(file, read(path.join(project, file)))) if (!old.has(name)) out.push({ name, version, ecosystem });
  }
  return out;
}

const line = (r) => {
  const f = r.facts;
  const facts = f ? [f.ageDays === null ? '' : `${Math.floor(f.ageDays / 365) || '<1'} y old`, f.weeklyDownloads === null ? '' : `${f.weeklyDownloads} downloads a week`, f.license || ''].filter(Boolean).join(', ') : '';
  return [`${r.verdict.toUpperCase().padEnd(4)} ${r.ecosystem} ${r.name}${r.version ? `@${r.version}` : ''}${facts ? `  (${facts})` : ''}`, ...[...r.stop, ...r.ask].map((x) => `     - ${x}`)].join('\n');
};

async function main(argv) {
  const o = { project: process.cwd(), base: 'HEAD', specs: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') return process.stdout.write(`${USAGE}\n`), 0;
    else if (a === '--json') o.json = true;
    else if (a === '--diff') o.diff = true;
    else if (['--ecosystem', '--project', '--base'].includes(a) && argv[i + 1] !== undefined) o[a.slice(2)] = argv[++i];
    else if (a.startsWith('-')) return process.stderr.write(`unknown option or missing value: ${a}\n${USAGE}\n`), 2;
    else o.specs.push(a);
  }
  if ((o.ecosystem && !REGISTRY[o.ecosystem]) || Boolean(o.diff) === o.specs.length > 0) return process.stderr.write(`${USAGE}\n`), 2;
  const project = path.resolve(o.project);
  const has = Object.keys(MANIFESTS).filter((f) => existsSync(path.join(project, f)));
  const fallback = o.ecosystem || MANIFESTS[has[0]] || (existsSync(path.join(project, 'pyproject.toml')) ? 'pypi' : 'npm');
  let list;
  try {
    list = o.diff ? added(project, o.base).filter((x) => !o.ecosystem || x.ecosystem === o.ecosystem) : o.specs.map((s) => ({ ...parseSpec(s), ecosystem: fallback }));
  } catch (error) {
    return process.stderr.write(`${error.message}\n`), 2;
  }
  if (!list.length) return process.stdout.write('no dependency was added\n'), 0;
  const own = privateScopes(read(path.join(project, '.npmrc')));
  const workspaces = new Set(existsSync(path.join(project, 'packages')) ? readdirSync(path.join(project, 'packages')).map((d) => json(read(path.join(project, 'packages', d, 'package.json'))).name).filter(Boolean) : []);
  const results = [];
  for (const item of list) {
    const local = item.ecosystem === 'npm' && (own.ownDefault || own.scopes.includes(item.name.split('/')[0]) || workspaces.has(item.name));
    if (local) {
      results.push({ ...item, verdict: 'ask', stop: [], ask: ['belongs to the project or its own registry; not looked up, so its name stays here'], facts: null });
      continue;
    }
    const installed = has.filter((f) => MANIFESTS[f] === item.ecosystem).flatMap((f) => dependencies(f, read(path.join(project, f)))).map(([n]) => n).filter((n) => n !== item.name);
    try {
      results.push(await vet({ ...item, get, installed }));
    } catch (error) {
      results.push({ ...item, verdict: 'unknown', stop: [], ask: [`the registry did not answer: ${error.cause?.code || error.message}`], facts: null });
    }
  }
  process.stdout.write(o.json ? `${JSON.stringify(results, null, 2)}\n` : `${results.map(line).join('\n')}\n`);
  if (results.some((r) => r.verdict === 'stop' || r.verdict === 'ask')) return 1;
  return results.some((r) => r.verdict === 'unknown') ? 3 : 0;
}

const isMain = () => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};
if (isMain()) process.exitCode = await main(process.argv.slice(2));
