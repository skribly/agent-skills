#!/usr/bin/env node
/*
 * Detects what a project is and how to work on it, and keeps it in .skribly/project.json, the project profile of
 * the Skribly core schema (schema/project.schema.json). Values a person set or changed by hand are never
 * overwritten: .skribly/project.detected.json remembers the last detection, and only values that still equal it
 * are refreshed. Shared by the project skill and the installer; edit shared/scripts/project.mjs, never a copy.
 * Agents run the commands of the profile, so a command is written, shown or kept only when it passes
 * commandProblem: no line break or control character, and a leading "cd <folder> && " only with a folder made of
 * plain segments (unsafePath in stack.mjs), and conventions.defaultBranch only when it passes branchProblem. A
 * value that fails, also one in a profile someone else wrote, is dropped and reported as skipped with the reason.
 * The check is narrow: it does not judge the command after the cd, so a profile from a repository you did not write
 * is still shown to the user before its commands run.
 * validate is a small JSON Schema check (type, properties, required, items, enum, const, minLength, pattern, uri and
 * date-time formats); readmeSummary takes the first prose paragraph of the README, cut at 300 characters; mergeProfile
 * is a three-way merge per field: a field that differs from the last detection was set by a person and is kept, a
 * field a person deleted stays deleted, and a field that still equals the last detection takes the new one.
 * The lines for people speak English by default and Polish with `--lang pl` or AGENT_SKILLS_LANG=pl (the system LANG
 * is not read). The words are scripts/lang/<lang>.json next to this script, copies of the CLI's
 * cli/lang/<lang>/project.json (the `detect.*` keys) that `manifest --write` refreshes and `manifest --check` keeps equal, so the project
 * skill speaks both without the CLI. `--json` always prints English, and so do the notes kept in the profile.
 * Usage: node project.mjs [dir] [--dry-run] [--json] [--lang en|pl]
 */
import { runFile } from './launch.mjs';
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { branchProblem, detectStack, listFiles, unsafePath } from './stack.mjs';

export const PROFILE_PATH = '.skribly/project.json';
export const DETECTED_PATH = '.skribly/project.detected.json';
export const SCHEMA_ID = 'https://core.skribly.pl/schemas/project.schema.json';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const LANGUAGES = ['en', 'pl'];
const WORDS = {};

function words(lang) {
  return (WORDS[lang] ??= JSON.parse(readFileSync(path.join(HERE, 'lang', `${lang}.json`), 'utf8')));
}

export function pickDetectLanguage(flag, env = process.env) {
  const wanted = String(flag ?? env.AGENT_SKILLS_LANG ?? 'en').toLowerCase();
  if (!LANGUAGES.includes(wanted)) throw new Error(`unknown language "${wanted}" (use en or pl)`);
  return wanted;
}

export function detectText(lang = 'en') {
  const own = lang === 'en' ? {} : words(lang);
  const en = words('en');
  return (key, values = {}) => String(own[key] ?? en[key] ?? key).replace(/\{(\w+)\}/g, (all, name) => (Object.hasOwn(values, name) ? String(values[name]) : all));
}

const REASONS = {
  'it is not a command': 'detect.reason.notCommand',
  'it holds a line break or another control character': 'detect.reason.control',
  'it changes folder in a form other than "cd <folder> && <command>"': 'detect.reason.cdForm',
  'the path is empty': 'detect.reason.pathEmpty',
  'the path has an empty segment': 'detect.reason.pathEmptySegment',
  'the path holds a line break or another control character': 'detect.reason.pathControl',
  'the path holds a character other than letters, digits, dot, underscore, hyphen and /': 'detect.reason.pathChars',
  'the path has a ".." segment': 'detect.reason.pathDotDot',
  'a segment of the path starts with a hyphen': 'detect.reason.pathHyphen',
  'the branch name is empty': 'detect.reason.branchEmpty',
  'the branch name holds a character other than letters, digits, dot, underscore, hyphen and /': 'detect.reason.branchChars',
  'the branch name starts with a hyphen': 'detect.reason.branchHyphen',
  'the branch name has a ".." segment': 'detect.reason.branchDotDot'
};

export function translateReason(reason, say) {
  const text = String(reason ?? '');
  const folder = text.match(/^its folder ("(?:[^"\\]|\\.)*") is unsafe: (.*)$/s);
  if (folder) return say('detect.reason.unsafeFolder', { folder: folder[1], reason: translateReason(folder[2], say) });
  return REASONS[text] ? say(REASONS[text]) : text;
}

export function translateKind(kind, say) {
  const text = String(kind ?? '');
  const inProfile = text.match(/^(\w+) in (\.skribly\/project\.json)$/);
  if (inProfile) return say('detect.kind.inProfile', { kind: translateKind(inProfile[1], say), file: inProfile[2] });
  const key = `detect.kind.${text}`;
  const value = say(key);
  return value === key ? text : value;
}

const SCHEMA_CANDIDATES = [path.join(HERE, '..', 'schema', 'project.schema.json'), path.join(HERE, '..', '..', 'schema', 'project.schema.json')];

export function loadSchema() {
  const file = SCHEMA_CANDIDATES.find((f) => existsSync(f));
  if (!file) throw new Error(detectText('en')('detect.error.noSchema'));
  return JSON.parse(readFileSync(file, 'utf8'));
}

export function validate(value, schema = loadSchema(), where = '$') {
  const errors = [];
  const type = Array.isArray(value) ? 'array' : value === null ? 'null' : typeof value;
  if (schema.type && schema.type !== type && !(schema.type === 'integer' && Number.isInteger(value))) return [`${where}: expected ${schema.type}, got ${type}`];
  if ('const' in schema && value !== schema.const) errors.push(`${where}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value)) errors.push(`${where}: must be one of ${schema.enum.join(', ')}`);
  if (type === 'string') {
    if (schema.minLength && value.length < schema.minLength) errors.push(`${where}: shorter than ${schema.minLength}`);
    if (schema.pattern && !new RegExp(schema.pattern, 'u').test(value)) errors.push(`${where}: does not match ${schema.pattern}`);
    if (schema.format === 'uri' && !URL.canParse(value)) errors.push(`${where}: not a URL`);
  }
  if (type === 'array' && schema.items) value.forEach((item, i) => errors.push(...validate(item, schema.items, `${where}[${i}]`)));
  if (type === 'object') {
    for (const key of schema.required || []) if (!(key in value)) errors.push(`${where}: ${key} is required`);
    for (const [key, sub] of Object.entries(schema.properties || {})) if (key in value) errors.push(...validate(value[key], sub, `${where}.${key}`));
  }
  return errors;
}

const read = (root, rel) => {
  try { return readFileSync(path.join(root, rel), 'utf8'); } catch { return ''; }
};
const json = (root, rel) => {
  try { return JSON.parse(read(root, rel)); } catch { return null; }
};
const git = (args, cwd) => {
  try { return runFile('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; }
};
const slug = (s) => s.toLowerCase().replace(/\.js$/, 'js').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const uniq = (list) => [...new Set(list.filter(Boolean))];

const RUNTIME = { typescript: 'node', javascript: 'node', python: 'python', php: 'php', go: 'go', java: 'jvm', kotlin: 'jvm', ruby: 'ruby', rust: 'rust', csharp: 'dotnet' };
const PACKAGE_MANAGER = { npm: 'npm', pnpm: 'pnpm', yarn: 'yarn', bun: 'bun', composer: 'composer', pip: 'pip', uv: 'uv', poetry: 'poetry', pipenv: 'other', gradle: 'gradle', maven: 'maven' };
const CONVENTIONAL = /^[a-z]+(\([^)]*\))?!?: \S/;
const GITMOJI = /^(:[a-z0-9_+-]+:|\p{Extended_Pictographic})/u;
const POLISH = /[ąćęłńóśźż]|\b(dodano|dodanie|poprawka|poprawiono|naprawa|naprawiono|zmiana|usunięto|aktualizacja)\b/i;

function projectName(root) {
  const pyproject = read(root, 'pyproject.toml');
  const cargo = read(root, 'Cargo.toml');
  const module = read(root, 'go.mod').match(/^module\s+(\S+)/m)?.[1];
  return json(root, 'package.json')?.name
    || json(root, 'composer.json')?.name
    || pyproject.match(/^\[(?:project|tool\.poetry)\][^[]*?^name\s*=\s*"([^"]+)"/ms)?.[1]
    || cargo.match(/^\[package\][^[]*?^name\s*=\s*"([^"]+)"/ms)?.[1]
    || module?.split('/').pop()
    || path.basename(path.resolve(root));
}

function stripComments(text) {
  let out = '';
  let from = 0;
  for (;;) {
    const open = text.indexOf('<!--', from);
    if (open < 0) return out + text.slice(from);
    const close = text.indexOf('-->', open + 4);
    if (close < 0) return out + text.slice(from);
    out += text.slice(from, open);
    from = close + 3;
  }
}

function stripTags(text, replace = '', empty = false) {
  let out = '';
  let from = 0;
  for (;;) {
    const open = text.indexOf('<', from);
    if (open < 0) return out + text.slice(from);
    const close = text.indexOf('>', open + 1);
    if (close < 0) return out + text.slice(from);
    if (close === open + 1 && !empty) {
      out += text.slice(from, open + 1);
      from = open + 1;
      continue;
    }
    out += text.slice(from, open) + (typeof replace === 'function' ? replace(text.slice(open, close + 1)) : replace);
    from = close + 1;
  }
}

function summaryLinks(text) {
  const parts = [];
  let copied = 0;
  let at = text.indexOf('[');
  let close = -1;
  let paren = -1;
  while (at >= 0) {
    if (close <= at) close = text.indexOf(']', at + 1);
    if (close < 0) break;
    if (text[close + 1] === '(') {
      if (paren <= close + 1) paren = text.indexOf(')', close + 2);
      if (paren < 0) break;
      const start = at > copied && text[at - 1] === '!' ? at - 1 : at;
      parts.push(text.slice(copied, start), text.slice(at + 1, close));
      copied = paren + 1;
      at = text.indexOf('[', copied);
      continue;
    }
    at = text.indexOf('[', close + 1);
  }
  parts.push(text.slice(copied));
  return parts.join('');
}

export function readmeSummary(text) {
  for (const block of stripComments(text).split(/\n\s*\n/)) {
    const plain = summaryLinks(stripTags(block.split('\n').filter((l) => !/^\s*(#|<|!\[|\[!\[|```|---|\||>)/.test(l)).join(' ')))
      .replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim();
    if (plain.length >= 20) return plain.length > 300 ? `${plain.slice(0, 297).trimEnd()}...` : plain;
  }
  return undefined;
}

function projectDescription(root) {
  const pyproject = read(root, 'pyproject.toml');
  const own = json(root, 'package.json')?.description || json(root, 'composer.json')?.description
    || pyproject.match(/^\[(?:project|tool\.poetry)\][^[]*?^description\s*=\s*"([^"]+)"/ms)?.[1];
  return own?.trim() || readmeSummary(read(root, 'README.md'));
}

export function commandProblem(command) {
  if (typeof command !== 'string' || !command.trim()) return 'it is not a command';
  if (/[\u0000-\u001f\u007f]/.test(command)) return 'it holds a line break or another control character';
  const text = command.trimStart();
  if (!/^cd\s/i.test(text)) return null;
  const cd = text.match(/^cd ([^\s&|;<>]+) && \S/);
  if (!cd) return 'it changes folder in a form other than "cd <folder> && <command>"';
  const reason = unsafePath(cd[1]);
  return reason ? `its folder ${JSON.stringify(cd[1])} is unsafe: ${reason}` : null;
}

export function dropUnsafeCommands(profile) {
  const skipped = [];
  const branch = profile?.conventions?.defaultBranch;
  if (branch !== undefined && branchProblem(branch)) {
    delete profile.conventions.defaultBranch;
    skipped.push({ path: 'conventions.defaultBranch', kind: 'branch', reason: branchProblem(branch) });
  }
  if (!profile?.commands || typeof profile.commands !== 'object') return skipped;
  for (const [key, value] of Object.entries(profile.commands)) {
    const reason = commandProblem(value);
    if (!reason) continue;
    delete profile.commands[key];
    skipped.push({ path: `commands.${key}`, kind: 'command', reason });
  }
  return skipped;
}

function commands(root, main) {
  if (!main || unsafePath(main.dir)) return {};
  const dir = path.join(root, main.dir);
  const prefix = main.dir === '.' ? '' : `cd ${main.dir} && `;
  const has = (rel) => existsSync(path.join(dir, rel));
  const pm = main.packageManagers[0];
  const langs = main.languages.join(' ');
  const scripts = json(dir, 'package.json')?.scripts || {};
  const run = { npm: 'npm run', pnpm: 'pnpm', yarn: 'yarn', bun: 'bun run' }[pm] || 'npm run';
  const py = { poetry: 'poetry run ', uv: 'uv run ', pipenv: 'pipenv run ' }[pm] || '';
  const out = {};
  out.install = {
    npm: has('package-lock.json') ? 'npm ci' : 'npm install', pnpm: 'pnpm install', yarn: 'yarn install', bun: 'bun install',
    composer: 'composer install', poetry: 'poetry install', uv: 'uv sync', pipenv: 'pipenv install',
    pip: has('requirements.txt') ? 'pip install -r requirements.txt' : 'pip install -e .', gradle: undefined, maven: undefined
  }[pm] || (/Go/.test(langs) ? 'go mod download' : /Rust/.test(langs) ? 'cargo fetch' : /Ruby/.test(langs) ? 'bundle install' : undefined);
  const devScript = ['dev', 'start', 'serve'].find((s) => scripts[s]);
  out.dev = devScript ? `${run} ${devScript}`
    : main.frameworks.includes('Laravel') ? 'php artisan serve'
    : main.frameworks.includes('Django') ? `${py}python manage.py runserver`
    : main.frameworks.includes('Rails') ? 'bin/rails server'
    : /Go/.test(langs) && has('main.go') ? 'go run .'
    : /Rust/.test(langs) ? 'cargo run' : undefined;
  out.build = main.build[0] ? main.build[0].replace(prefix, '') : /Go/.test(langs) ? 'go build ./...' : /Rust/.test(langs) ? 'cargo build' : undefined;
  out.test = main.tests[0]?.command.replace(prefix, '');
  out.lint = main.lint[0]?.replace(prefix, '');
  out.typecheck = main.typecheck[0]?.replace(prefix, '');
  out.format = scripts.format ? `${run} format`
    : main.lint.some((c) => c.includes('pint')) ? 'vendor/bin/pint'
    : main.lint.some((c) => c.includes('ruff')) ? `${py}ruff format .`
    : main.lint.some((c) => c.includes('biome')) ? `${main.lint.find((c) => c.includes('biome')).replace(prefix, '').replace(' check ', ' format --write ')}`
    : /Go/.test(langs) ? 'gofmt -w .' : /Rust/.test(langs) ? 'cargo fmt' : undefined;
  for (const [key, value] of Object.entries(out)) {
    if (value) out[key] = `${prefix}${value}`;
    else delete out[key];
  }
  return out;
}

function rawDefaultBranch(root) {
  const remoteHead = git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], root).replace(/^origin\//, '');
  const local = git(['branch', '--format=%(refname:short)'], root).split('\n');
  return remoteHead || ['main', 'master', 'develop'].find((b) => local.includes(b)) || git(['symbolic-ref', '--short', 'HEAD'], root) || undefined;
}

export function commitConventions(root) {
  const subjects = git(['log', '--no-merges', '-n50', '--format=%s'], root).split('\n').filter(Boolean);
  const out = {};
  if (subjects.length >= 5) {
    const share = (re) => subjects.filter((s) => re.test(s)).length / subjects.length;
    out.commitStyle = share(CONVENTIONAL) >= 0.6 ? 'conventional' : share(GITMOJI) >= 0.4 ? 'gitmoji' : 'free';
    out.commitLanguage = share(POLISH) >= 0.3 ? 'pl' : 'en';
  }
  const branch = rawDefaultBranch(root);
  if (branch && !branchProblem(branch)) out.defaultBranch = branch;
  return out;
}

export function detectProfile(root) {
  return detectWithSkipped(root).profile;
}

function detectWithSkipped(root) {
  const files = listFiles(root);
  const stack = detectStack(root, files);
  const main = stack.projects.find((p) => p.dir === '.') || stack.projects[0];
  const languages = uniq(stack.projects.flatMap((p) => p.languages.flatMap((l) => l.split('/'))).map((l) => (l === 'C#' ? 'csharp' : l.toLowerCase())));
  const runtimes = uniq(languages.map((l) => RUNTIME[l]));
  if (stack.containers.length) runtimes.push('docker');
  let packageManager = PACKAGE_MANAGER[main?.packageManagers[0]];
  const mainLangs = main ? main.languages.join(' ') : '';
  if (!packageManager && main) packageManager = /Go/.test(mainLangs) ? 'go' : /Rust/.test(mainLangs) ? 'cargo' : /C#/.test(mainLangs) ? 'dotnet' : undefined;
  const notes = [];
  if (stack.ci.length) notes.push(`CI runs ${stack.ci.slice(0, 3).join(', ')}; keep it green.`);
  if (stack.containers.length) notes.push(`Containers: ${stack.containers.slice(0, 3).join(', ')}.`);
  if (stack.projects.length > 1 || main?.monorepo.length) notes.push(`Several packages (${stack.projects.map((p) => (p.dir === '.' ? 'root' : p.dir)).join(', ')}); run checks in the package you change.`);
  for (const doc of ['AGENTS.md', 'CLAUDE.md', 'CONTRIBUTING.md']) if (files.includes(doc)) notes.push(`Follow ${doc}.`);
  if (stack.migrations.length) notes.push(`Migrations: ${stack.migrations.map((m) => `${m.framework} in ${m.dir}`).join(', ')}.`);
  const profile = {
    version: 1,
    name: projectName(root),
    description: projectDescription(root),
    stack: runtimes,
    languages,
    packageManager,
    frameworks: uniq(stack.projects.flatMap((p) => p.frameworks).map(slug)),
    commands: commands(root, main),
    conventions: { ...commitConventions(root), ...(notes.length ? { notes } : {}) }
  };
  if (!profile.description) delete profile.description;
  if (!profile.packageManager) delete profile.packageManager;
  const skipped = [...stack.skipped, ...dropUnsafeCommands(profile)];
  const rawBranch = rawDefaultBranch(root);
  if (rawBranch && branchProblem(rawBranch)) skipped.push({ path: rawBranch, kind: 'branch', reason: branchProblem(rawBranch) });
  return { profile, skipped };
}

const NESTED = ['commands', 'conventions'];
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function flatten(profile = {}) {
  const out = {};
  for (const [key, value] of Object.entries(profile)) {
    if (['$schema', 'version', 'updatedAt'].includes(key)) continue;
    if (NESTED.includes(key) && value && typeof value === 'object') for (const [k, v] of Object.entries(value)) out[`${key}.${k}`] = v;
    else out[key] = value;
  }
  return out;
}

export function mergeProfile(current, previous, detected) {
  const cur = flatten(current || {});
  const prev = flatten(previous || {});
  const next = flatten(detected);
  const kept = [];
  const changed = [];
  const merged = {};
  for (const key of new Set([...Object.keys(cur), ...Object.keys(prev), ...Object.keys(next)])) {
    const inCur = key in cur;
    const inPrev = key in prev;
    let value;
    if (!current) value = next[key];
    else if (inCur && (!inPrev || !same(cur[key], prev[key]))) {
      value = cur[key];
      if (key in next && !same(value, next[key])) kept.push(key);
    } else if (!inCur && inPrev) value = undefined;
    else value = next[key];
    if (value === undefined) {
      if (inCur) changed.push(key);
      continue;
    }
    if (!inCur || !same(cur[key], value)) changed.push(key);
    merged[key] = value;
  }
  const profile = { $schema: typeof current?.$schema === 'string' && current.$schema ? current.$schema : SCHEMA_ID, version: 1 };
  for (const [key, value] of Object.entries(merged)) {
    const [head, tail] = key.split('.');
    if (tail) profile[head] = { ...profile[head], [tail]: value };
    else profile[key] = value;
  }
  const order = ['$schema', 'version', 'name', 'description', 'stack', 'languages', 'packageManager', 'frameworks', 'commands', 'conventions', 'tracker'];
  const sorted = {};
  for (const key of [...order, ...Object.keys(profile)]) if (key in profile && !(key in sorted)) sorted[key] = profile[key];
  return { profile: sorted, kept, changed };
}

export function updateProfile(root, { dryRun = false, now = new Date() } = {}) {
  const file = path.join(root, PROFILE_PATH);
  const sidecar = path.join(root, DETECTED_PATH);
  let current = null;
  if (existsSync(file)) {
    try { current = JSON.parse(readFileSync(file, 'utf8')); } catch (error) { throw new Error(detectText('en')('detect.error.notJson', { file: PROFILE_PATH, error: error.message })); }
  }
  let previous = null;
  try { previous = JSON.parse(readFileSync(sidecar, 'utf8')); } catch { previous = null; }
  const { profile: detected, skipped } = detectWithSkipped(root);
  const { profile, kept, changed } = mergeProfile(current, previous, detected);
  for (const entry of dropUnsafeCommands(profile)) {
    skipped.push({ ...entry, kind: `${entry.kind} in ${PROFILE_PATH}` });
    if (!changed.includes(entry.path)) changed.push(entry.path);
    const at = kept.indexOf(entry.path);
    if (at >= 0) kept.splice(at, 1);
  }
  if (profile.commands && !Object.keys(profile.commands).length) delete profile.commands;
  profile.updatedAt = changed.length || !current?.updatedAt ? now.toISOString() : current.updatedAt;
  const errors = validate(profile);
  if (errors.length) throw new Error(detectText('en')('detect.error.schema', { file: PROFILE_PATH, errors: errors.join('\n  ') }));
  const written = !dryRun && (changed.length > 0 || !current || !same(previous, detected));
  if (written) {
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, `${JSON.stringify(profile, null, 2)}\n`);
    writeFileSync(sidecar, `${JSON.stringify(detected, null, 2)}\n`);
  }
  const pending = changed.length > 0 || !current;
  return { file, profile, kept, changed, created: !current, written, dryRun, pending, skipped };
}

export function formatResult(r, root = '.', lang = 'en') {
  const say = detectText(lang);
  const p = r.profile;
  const c = p.commands || {};
  const cv = p.conventions || {};
  const lines = [
    `${path.relative(root, r.file) || r.file}: ${r.dryRun && r.pending ? say(r.created ? 'detect.wouldCreate' : 'detect.wouldUpdate') : r.written ? say(r.created ? 'detect.created' : 'detect.updated') : say('detect.unchanged')}${r.changed.length && !r.created && (r.written || r.dryRun) ? ` (${r.changed.join(', ')})` : ''}`,
    `${p.name}: ${[...(p.languages || []), ...(p.frameworks || [])].join(', ') || say('detect.unknownStack')}${p.packageManager ? ` · ${p.packageManager}` : ''}`,
    say('detect.commands', { list: Object.entries(c).map(([k, v]) => `${k} \`${v}\``).join(' · ') || '-' }),
    say('detect.conventions', {
      list: [cv.commitStyle && say('detect.commits', { style: cv.commitStyle }), cv.commitLanguage && say('detect.inLanguage', { language: cv.commitLanguage }), cv.defaultBranch && say('detect.base', { branch: cv.defaultBranch })].filter(Boolean).join(', ') || '-'
    })
  ];
  if (cv.notes?.length) lines.push(...cv.notes.map((n) => `  - ${n}`));
  if (r.kept.length) lines.push(say('detect.kept', { list: r.kept.join(', ') }));
  for (const k of r.skipped || []) lines.push(say('detect.skipped', { kind: translateKind(k.kind, say), path: JSON.stringify(k.path), reason: translateReason(k.reason, say) }));
  return lines.join('\n');
}

export function detectErrorText(error, lang = 'en') {
  const message = String(error?.message ?? error);
  if (lang === 'en') return message;
  const say = detectText(lang);
  const notJson = message.match(/^(\.skribly\/project\.json) is not valid JSON \((.*)\); fix it by hand, nothing was written$/s);
  if (notJson) return say('detect.error.notJson', { file: notJson[1], error: notJson[2] });
  const schema = message.match(/^(\.skribly\/project\.json) would not match the schema, nothing was written:\n([\s\S]*)$/);
  if (schema) return say('detect.error.schema', { file: schema[1], errors: schema[2].replace(/^ {2}/, '') });
  if (message === 'project.schema.json not found next to this script') return say('detect.error.noSchema');
  const unknown = message.match(/^unknown language "([^"]*)" \(use en or pl\)$/);
  if (unknown) return say('detect.unknownLanguage', { lang: unknown[1] });
  return message;
}

function main(argv) {
  const args = [];
  let flag;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--lang') flag = argv[++i] ?? '';
    else if (a.startsWith('--lang=')) flag = a.slice('--lang='.length);
    else args.push(a);
  }
  const root = path.resolve(args.find((a) => !a.startsWith('--')) || '.');
  let lang = 'en';
  try {
    lang = pickDetectLanguage(flag);
    const result = updateProfile(root, { dryRun: args.includes('--dry-run') });
    console.log(args.includes('--json') ? JSON.stringify(result, null, 2) : formatResult(result, root, lang));
    return 0;
  } catch (error) {
    console.error(detectErrorText(error, lang));
    return 1;
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
