#!/usr/bin/env node
/*
 * Looks a package up in its public registry before it is installed: does it exist, how old is it, who uses it, is it
 * deprecated, does it run a script on install, which licence, are there known advisories, and is its name one slip away
 * from a well-known package or one the project has. Agents invent package names, and invented names get registered by
 * strangers, so a name from memory is a guess until this says otherwise. Reads npm, PyPI and Packagist plus OSV.dev;
 * only the package name and version leave the machine, and not even those when a private source is configured and the
 * name may belong to it (sources.mjs). Entries from git, an address or an option are never passed over: they ask
 * (manifests.mjs). What a registry sends is written by strangers: it is cut to one short line, a licence counts only as
 * an SPDX expression, and the publisher's words are quoted as such.
 * Usage: node vet.mjs <name[@version]>... [--ecosystem npm|pypi|packagist] [--public] [--json] [--project <dir>]
 *        node vet.mjs --diff [--base <ref>]   (the dependencies the change adds)
 *        --public: the user confirmed that these names are public packages; a scope with its own registry stays unsent
 * Exit codes: 0 every package is fine, 1 at least one needs a decision or must not be installed, 2 usage error,
 * 3 the registry did not answer. Zero dependencies, Node 20+.
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { revArgs, runSync } from './launch.mjs';
import { licence } from './licence.mjs';
import { clean, dependencies, keyOf, typed } from './manifests.mjs';
import { heldBack, privateSources } from './sources.mjs';

const USAGE = 'usage: node vet.mjs <name[@version]>... | --diff [--base <ref>]  [--ecosystem npm|pypi|packagist] [--public] [--json] [--project <dir>]';
const DAY = 86400000;
const NEW_PACKAGE_DAYS = 90;
const NEW_VERSION_DAYS = 7;
const FEW_DOWNLOADS = 1000;
const MANY_DOWNLOADS = 100000;
const OSV_NAME = { npm: 'npm', pypi: 'PyPI', packagist: 'Packagist' };
const NAME = {
  npm: /^(@[a-z0-9~-][a-z0-9._~-]*\/)?[a-zA-Z0-9~-][a-zA-Z0-9._~-]*$/,
  pypi: /^[A-Za-z0-9]([A-Za-z0-9._-]*[A-Za-z0-9])?$/,
  packagist: /^[a-z0-9]+([_.-][a-z0-9]+)*\/[a-z0-9]+(([_.]|-{1,2})[a-z0-9]+)*$/
};
const KNOWN = {
  npm: 'react react-dom next vue nuxt svelte astro angular express fastify koa lodash axios zod yup joi dayjs date-fns moment uuid nanoid chalk commander yargs dotenv typescript eslint prettier vite vitest jest mocha chai playwright puppeteer cypress webpack rollup esbuild tailwindcss postcss sass redux zustand jotai swr react-router react-hook-form framer-motion three d3 chart.js socket.io ws pg mysql2 mongoose prisma drizzle-orm sequelize typeorm redis ioredis bcrypt jsonwebtoken passport helmet cors multer sharp nodemailer stripe openai graphql rxjs cross-env rimraf glob semver'.split(' '),
  pypi: 'requests numpy pandas scipy matplotlib scikit-learn django flask fastapi pydantic sqlalchemy alembic celery redis psycopg2 psycopg pytest httpx aiohttp boto3 pillow beautifulsoup4 lxml pyyaml jinja2 click typer rich uvicorn gunicorn cryptography python-dateutil python-dotenv openai anthropic transformers torch tensorflow opencv-python setuptools wheel black ruff mypy'.split(' '),
  packagist: 'laravel/framework symfony/console symfony/http-foundation guzzlehttp/guzzle monolog/monolog phpunit/phpunit nesbot/carbon doctrine/orm twig/twig predis/predis league/flysystem spatie/laravel-permission livewire/livewire pestphp/pest'.split(' ')
};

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

const days = (from, now) => {
  const at = from ? Date.parse(from) : NaN;
  return Number.isFinite(at) ? Math.floor((now - at) / DAY) : null;
};
const text = (v) => (typeof v === 'string' ? v : v?.type || v?.name || '');
const address = (v) => {
  if (typeof v !== 'string' || v.length > 300 || /[\s"'<>`\\{}\p{C}]/u.test(v)) return null;
  return /^((git\+)?(https?|ssh|git):\/\/|git@|(github|gitlab|bitbucket):)[^/]/.test(v) || /^[\w.-]+\/[\w.-]+$/.test(v) ? v.replace(/\/\/[^/@]*@/, '//') : null;
};
const own = (group, key) => (group && Object.hasOwn(group, key) ? group[key] : undefined);

const REGISTRY = {
  async npm(name, version, get) {
    const doc = await get(`https://registry.npmjs.org/${name.replace('/', '%2F')}`);
    if (!doc) return null;
    const latest = doc['dist-tags']?.latest;
    const wanted = version && (own(doc['dist-tags'], version) || (own(doc.versions, version) ? version : null));
    const use = version && /^\d+\.\d+\.\d+/.test(version) ? wanted : wanted || latest;
    const v = own(doc.versions, use);
    const count = await get(`https://api.npmjs.org/downloads/point/last-week/${name}`).catch(() => null);
    const stated = v?.license ?? v?.licenses?.map?.(text) ?? '';
    return {
      version: use || null,
      missingVersion: !use || !v,
      created: doc.time?.created,
      released: doc.time?.[use],
      versions: Object.keys(doc.versions || {}).length,
      downloads: Number.isFinite(count?.downloads) ? count.downloads : null,
      countMissing: !Number.isFinite(count?.downloads),
      deprecated: v?.deprecated ? String(v.deprecated) : null,
      scripts: ['preinstall', 'install', 'postinstall'].filter((s) => v?.scripts?.[s]),
      licence: licence(Array.isArray(stated) ? stated : [text(stated)]),
      repository: typeof doc.repository === 'string' ? doc.repository : doc.repository?.url,
      taken: /-security(\.|$)/.test(use || '') && /security holding/i.test(doc.description || '')
    };
  },
  async pypi(name, version, get) {
    const doc = await get(`https://pypi.org/pypi/${name}/json`);
    if (!doc) return null;
    const use = version || doc.info?.version;
    const files = own(doc.releases, use);
    const dates = Object.values(doc.releases || {}).flat().map((f) => f.upload_time_iso_8601).filter(Boolean).sort();
    return {
      version: use,
      missingVersion: !files,
      created: dates[0],
      released: files?.[0]?.upload_time_iso_8601,
      versions: Object.keys(doc.releases || {}).length,
      downloads: null,
      deprecated: files?.length && files.every((f) => f.yanked) ? files[0].yanked_reason || 'yanked, no reason given' : null,
      scripts: files?.length && files.every((f) => f.packagetype === 'sdist') ? ['setup (source only)'] : [],
      licence: licence([doc.info?.license_expression || ''], [doc.info?.license || ''], (doc.info?.classifiers || []).filter((c) => /^License :: ./.test(c) && !/^License :: OSI Approved$/.test(c)).map((c) => c.split(' :: ').pop())),
      repository: Object.values(doc.info?.project_urls || {}).find((u) => /git(hub|lab)|codeberg|bitbucket/.test(u)) || doc.info?.home_page
    };
  },
  async packagist(name, version, get) {
    const doc = (await get(`https://packagist.org/packages/${name}.json`))?.package;
    if (!doc) return null;
    const stable = Object.values(doc.versions || {}).filter((v) => !/dev|alpha|beta|rc/i.test(v.version)).sort((a, b) => (a.time < b.time ? 1 : -1));
    const terms = (group) => (group.length > 1 ? [group.map((l) => (/\s/.test(l) ? `(${l})` : l)).join(' OR ')] : group);
    const v = version ? Object.values(doc.versions || {}).find((x) => x.version.replace(/^v/, '') === version.replace(/^v/, '')) : stable[0] || Object.values(doc.versions || {})[0];
    return {
      version: v?.version || null,
      missingVersion: !v,
      created: doc.time,
      released: v?.time,
      versions: Object.keys(doc.versions || {}).length,
      downloads: Number.isFinite(doc.downloads?.monthly) ? Math.round(doc.downloads.monthly / 4) : null,
      countMissing: !Number.isFinite(doc.downloads?.monthly),
      deprecated: doc.abandoned ? `abandoned${typeof doc.abandoned === 'string' && doc.abandoned ? `, use ${doc.abandoned}` : ''}` : null,
      scripts: v?.type === 'composer-plugin' ? ['composer plugin'] : [],
      licence: licence(terms([v?.license || []].flat())),
      repository: doc.repository
    };
  }
};

export async function vet({ name, version = null, ecosystem, get, installed = [], now = Date.now() }) {
  const result = { name: clean(name, 100), version: version && clean(version, 60), ecosystem, verdict: 'ok', stop: [], ask: [], facts: null };
  if (name.length > 214 || !NAME[ecosystem].test(name)) return { ...result, verdict: 'stop', stop: ['not a valid package name'] };
  const p = await REGISTRY[ecosystem](name, version, get);
  const near = [...new Set([...KNOWN[ecosystem], ...installed])].filter((k) => oneSlip(name, k));
  if (!p) return { ...result, verdict: 'stop', stop: [`does not exist in the registry${near.length ? `; did you mean ${near.join(' or ')}?` : '; the name is invented or misspelt'}`] };
  const age = days(p.created, now);
  const fresh = days(p.released, now);
  p.version = p.version && clean(p.version, 60);
  p.repository = address(p.repository);
  result.version = p.version || result.version;
  result.facts = { ageDays: age, releasedDays: fresh, versions: p.versions, weeklyDownloads: p.downloads, license: p.licence.id, repository: p.repository };
  if (p.taken) result.stop.push('the registry took this name over for security reasons');
  if (p.missingVersion) result.stop.push(`version ${result.version || 'latest'} does not exist`);
  if (!p.missingVersion) {
    const osv = await get('https://api.osv.dev/v1/query', { package: { name, ecosystem: OSV_NAME[ecosystem] }, version: String(p.version).replace(/^v/, '') }).catch(() => undefined);
    if (osv === undefined) result.ask.push('advisories could not be read (OSV.dev did not answer)');
    const ids = (osv?.vulns || []).filter((v) => !v.withdrawn).map((v) => (/^[\w.:-]{1,60}$/.test(v.id) ? v.id : 'an unnamed advisory'));
    const malicious = ids.filter((id) => id.startsWith('MAL-'));
    if (malicious.length) result.stop.push(`reported as malicious (${malicious.slice(0, 3).join(', ')})`);
    else if (ids.length) result.ask.push(`${ids.length} known ${ids.length === 1 ? 'advisory' : 'advisories'} for ${p.version} (${ids.slice(0, 3).join(', ')})`);
  }
  if (p.deprecated) result.ask.push(`deprecated; the publisher writes: "${clean(p.deprecated).replaceAll('"', "'")}"`);
  if (near.length && !(p.downloads >= MANY_DOWNLOADS) && !KNOWN[ecosystem].includes(name)) result.ask.push(`one slip away from ${near.join(', ')}`);
  if (age === null) result.ask.push('no publication date stated');
  else if (age < NEW_PACKAGE_DAYS) result.ask.push(`first published ${age} days ago`);
  else if (fresh !== null && fresh < NEW_VERSION_DAYS) result.ask.push(`${p.version} is ${fresh} days old; wait a week or take the version before`);
  if (p.countMissing) result.ask.push('the download count could not be read, so nothing says how widely it is used');
  else if (p.downloads !== null && p.downloads < FEW_DOWNLOADS) result.ask.push(`${p.downloads} downloads a week`);
  if (p.scripts.length) result.ask.push(`runs code on install: ${p.scripts.join(', ')}`);
  if (!p.licence.stated) result.ask.push('no licence stated');
  else if (!p.licence.id) result.ask.push('non-standard licence (not an SPDX expression); read it at the source');
  else if (/GPL/.test(p.licence.id) && !/LGPL| OR /.test(p.licence.id)) result.ask.push(`licence ${p.licence.id} binds the whole product`);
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

const read = (file) => (existsSync(file) ? readFileSync(file, 'utf8') : '');

function added(project, base) {
  const git = (...args) => runSync('git', ['-C', project, ...args], { encoding: 'utf8', project });
  const out = [];
  for (const [file, ecosystem] of Object.entries(MANIFESTS)) {
    if (!existsSync(path.join(project, file))) continue;
    const before = git('show', ...revArgs([`${base}:./${file}`]));
    let old = new Set();
    try {
      if (before.status === 0) old = new Set(dependencies(file, before.stdout).map(keyOf));
    } catch {
      old = new Set();
    }
    for (const entry of dependencies(file, read(path.join(project, file)))) if (!old.has(keyOf(entry))) out.push({ ...entry, ecosystem });
  }
  return out;
}

const line = (r) => {
  const f = r.facts;
  const facts = f ? [f.ageDays === null ? '' : `${Math.floor(f.ageDays / 365) || '<1'} y old`, f.weeklyDownloads === null ? '' : `${f.weeklyDownloads} downloads a week`, f.license || ''].filter(Boolean).join(', ') : '';
  return [`${r.verdict.toUpperCase().padEnd(4)} ${r.ecosystem} ${r.name}${r.version ? `@${r.version}` : ''}${r.alias ? ` installed as ${r.alias}` : ''}${facts ? `  (${facts})` : ''}`, ...[...r.stop, ...r.ask, ...(r.skip || [])].map((x) => `     - ${x}`)].join('\n');
};

async function main(argv) {
  const o = { project: process.cwd(), base: 'HEAD', specs: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') return process.stdout.write(`${USAGE}\n`), 0;
    else if (a === '--json') o.json = true;
    else if (a === '--diff') o.diff = true;
    else if (a === '--public') o.public = true;
    else if (['--ecosystem', '--project', '--base'].includes(a) && argv[i + 1] !== undefined) o[a.slice(2)] = argv[++i];
    else if (a.startsWith('-')) return process.stderr.write(`unknown option or missing value: ${a}\n${USAGE}\n`), 2;
    else o.specs.push(a);
  }
  if ((o.ecosystem && !REGISTRY[o.ecosystem]) || Boolean(o.diff) === o.specs.length > 0) return process.stderr.write(`${USAGE}\n`), 2;
  const project = path.resolve(o.project);
  const has = Object.keys(MANIFESTS).filter((f) => existsSync(path.join(project, f)));
  const fallback = o.ecosystem || MANIFESTS[has[0]] || (existsSync(path.join(project, 'pyproject.toml')) ? 'pypi' : 'npm');
  if (o.diff && !has.length) return process.stderr.write(`no ${Object.keys(MANIFESTS).join(', ')} in ${project}\n`), 2;
  let list;
  try {
    list = o.diff ? added(project, o.base).filter((x) => !o.ecosystem || x.ecosystem === o.ecosystem) : o.specs.map((s) => ({ ...typed(s, fallback), ecosystem: fallback }));
  } catch (error) {
    return process.stderr.write(`${error.message}\n`), 2;
  }
  if (!list.length) return process.stdout.write(o.json ? '[]\n' : `no dependency was added in ${has.join(', ')}\n`), 0;
  const sources = privateSources(project);
  const workspaces = new Set(existsSync(path.join(project, 'packages')) ? readdirSync(path.join(project, 'packages')).map((d) => json(read(path.join(project, 'packages', d, 'package.json'))).name).filter(Boolean) : []);
  const results = [];
  const present = has.flatMap((f) => {
    try {
      return dependencies(f, read(path.join(project, f))).filter((d) => d.from === 'registry').map((d) => ({ name: d.name, ecosystem: MANIFESTS[f] }));
    } catch {
      return [];
    }
  });
  for (const item of list) {
    const { name, version, ecosystem, alias } = item;
    const plain = { name: clean(name, 100), version: version && clean(version, 60), ecosystem, ...(alias ? { alias } : {}) };
    const answer = (verdict, reason) => results.push({ ...plain, verdict, stop: [], ask: verdict === 'ask' ? [reason] : [], ...(verdict === 'skip' ? { skip: [reason] } : {}), facts: null });
    if (item.from === 'local' || (ecosystem === 'npm' && workspaces.has(name))) {
      answer('skip', item.why || 'a workspace of the project; not looked up');
      continue;
    }
    const held = item.from === 'other' ? item.why : heldBack(item, ecosystem, sources, o.public);
    if (held) {
      answer('ask', held);
      continue;
    }
    const installed = present.filter((d) => d.ecosystem === ecosystem && d.name !== name && NAME[ecosystem].test(d.name)).map((d) => d.name);
    try {
      const result = await vet({ name, version, ecosystem, get, installed });
      if (alias) {
        result.alias = alias;
        if (KNOWN[ecosystem].includes(alias)) result.ask.push(`installed under the name of ${alias}, which is another package`);
      }
      if (item.note) result.ask.push(item.note);
      if (result.verdict === 'ok' && result.ask.length) result.verdict = 'ask';
      results.push(result);
    } catch (error) {
      results.push({ ...plain, verdict: 'unknown', stop: [], ask: [`the registry did not answer: ${clean(error.cause?.code || error.message)}`], facts: null });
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
