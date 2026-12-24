#!/usr/bin/env node
/*
 * Mechanical half of the standard skill. It checks one repository against the Skribly standard by running, read-only,
 * the checks the standard ships in the repository's own .tools/ folder; a tool that core's sync-tools ships and that
 * is absent is a failure ("missing from .tools/: sync it from skribly/core"), only sync-todos.mjs, which belongs to
 * core alone, and the wording list where the record of the tools does not name it are skipped when absent: check-standard.mjs (always with --links; with --docs-only when there is no
 * package.json), check-headers.mjs, check-licenses.mjs (with a package.json), check-build.mjs and check-wording.mjs
 * (with .tools/wording.json) on a build output folder
 * (dist, site/dist, out/renderer, .next/static of a Next.js app, or the one given with --build), sync-todos.mjs --check, whether .tools/synced-from.json
 * names a source commit, and the per-agent files through this CLI's `agent-files --check` (reported as not checked, with
 * the command to run, when the CLI cannot be reached from the installed skill). It adds three checks of its own where
 * core's tools have none: the scripts build, test, lint and typecheck in package.json where the repository has the
 * matching tool, and git config core.hooksPath equal to .tools/hooks. The rules check-standard enforces (README order,
 * setup, check, format, format:check, .docs/TODO.md) are never repeated here. Every tool is started with
 * execFileSync(process.execPath, [script, ...args]) from the repository folder, never through a shell, and a --build
 * folder is a plain relative path (unsafePath of the shared stack.mjs) that stays inside the project. Nothing is
 * written. The checks are scripts of the repository itself and are executed: use it on repositories you trust.
 * Usage: node standard.mjs [--project <dir>] [--build <dir>] [--json]
 *        exit 0 when nothing failed, 1 when a check failed or the repository has no .tools/, 2 on wrong usage
 */
import { execFileSync } from 'node:child_process';
import { runFile } from './launch.mjs';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unsafePath } from './stack.mjs';

export const BUILD_DIRS = ['dist', 'site/dist', 'out/renderer', '.next/static'];
export const MAX_LINES = 20;
const TIMEOUT_MS = 10 * 60 * 1000;
const FIRST_TIME = path.join('reference', 'first-time.md');

const USAGE = `usage: standard.mjs [--project <dir>] [--build <dir>] [--json]
  --project <dir>  the repository to check (default: the current folder)
  --build <dir>    a build output folder inside the project (default: dist, site/dist, out/renderer, .next/static when present)
  --json           print the report as JSON
exit 0 when nothing failed, 1 when a check failed, 2 on wrong usage`;

export class UsageError extends Error {}

const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };
const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return null; } };
const here = () => path.dirname(fileURLToPath(import.meta.url));

export function parseArgs(argv) {
  const opt = { project: '.', build: null, json: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') opt.json = true;
    else if (a === '--help' || a === '-h') opt.help = true;
    else if (a === '--project' || a === '--build') {
      const value = argv[++i];
      if (value === undefined || value === '') throw new UsageError(`${a} needs a folder`);
      opt[a.slice(2)] = value;
    } else throw new UsageError(`unknown argument ${JSON.stringify(a)}`);
  }
  return opt;
}

export function buildFolder(project, value) {
  const target = path.resolve(project, value);
  const rel = path.relative(project, target).split(path.sep).join('/');
  if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) throw new UsageError(`--build ${value} is outside the project or is the project itself; it must be a folder below ${project}`);
  const problem = unsafePath(rel);
  if (problem) throw new UsageError(`--build ${value}: ${problem}`);
  if (existsSync(target)) {
    const real = path.relative(realpathSync(project), realpathSync(target));
    if (real.startsWith('..') || path.isAbsolute(real)) throw new UsageError(`--build ${value} resolves outside the project`);
  }
  return rel;
}

const lines = (text) => String(text || '').split(/\r?\n/).map((l) => l.replace(/\s+$/, '')).filter((l, i, all) => l !== '' || i < all.length - 1);

export function runTool(project, script, args = []) {
  try {
    execFileSync(process.execPath, [script, ...args], { cwd: project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024, timeout: TIMEOUT_MS });
    return { ok: true };
  } catch (error) {
    const text = [error.stdout, error.stderr].filter(Boolean).join('\n');
    const output = lines(text);
    if (typeof error.status === 'number') return { ok: false, exit: error.status, output };
    return { ok: false, exit: null, output: output.length ? output : [`the tool did not finish: ${error.code || error.message}`] };
  }
}

const ok = (name, detail) => ({ name, status: 'ok', ...(detail ? { detail } : {}) });
const skipped = (name, reason) => ({ name, status: 'skipped', reason });
const failure = (name, output, exit = null) => ({ name, status: 'fail', exit, output });

const MISSING = 'missing from .tools/: sync it from skribly/core';

function tool(project, file, args, detail, required = true) {
  const script = path.join(project, '.tools', file);
  if (!isFile(script)) return required ? failure(file, [MISSING]) : skipped(file, `.tools/${file} is not in this repository`);
  const r = runTool(project, script, args);
  return r.ok ? ok(file, detail) : failure(file, r.output, r.exit);
}

function buildChecks(project, build) {
  const folders = build ? [build] : BUILD_DIRS.filter((d) => isDir(path.join(project, ...d.split('/'))));
  const existing = folders.filter((d) => isDir(path.join(project, ...d.split('/'))));
  const wording = isFile(path.join(project, '.tools', 'wording.json'));
  const record = readJson(path.join(project, '.tools', 'synced-from.json'));
  const noList = Array.isArray(record?.files) && !record.files.includes('.tools/wording.json');
  const abs = existing.map((d) => path.join(project, ...d.split('/')));
  const detail = existing.join(', ');
  const listed = 'the wording list goes to private site repositories only';
  const wordingTool = () => (!wording && noList ? skipped('check-wording.mjs', listed) : wording ? tool(project, 'check-wording.mjs', abs, detail) : failure('check-wording.mjs', [`wording.json ${MISSING}`]));
  if (!existing.length) {
    const present = (file) => isFile(path.join(project, '.tools', file));
    return [
      present('check-build.mjs') ? skipped('check-build.mjs', 'nothing built') : failure('check-build.mjs', [MISSING]),
      present('check-wording.mjs') && wording ? skipped('check-wording.mjs', 'nothing built') : wordingTool()
    ];
  }
  return [tool(project, 'check-build.mjs', abs, detail), wordingTool()];
}

function syncedFrom(project) {
  const name = 'synced-from.json';
  const file = path.join(project, '.tools', name);
  if (!isFile(file)) {
    return isFile(path.join(project, '.tools', 'sync-tools.mjs'))
      ? skipped(name, 'this repository holds the source of the tools')
      : failure(name, ['.tools/synced-from.json is missing: the tools did not come from skribly/core through its sync-tools script']);
  }
  const record = readJson(file);
  if (!record || typeof record !== 'object') return failure(name, ['.tools/synced-from.json is not valid JSON']);
  if (record.public === true && typeof record.repo === 'string' && record.commit === undefined) return ok(name, `${record.repo}, a public repository: the source is not named on purpose`);
  if (typeof record.commit !== 'string' || !/^[0-9a-f]{7,40}$/.test(record.commit)) return failure(name, ['.tools/synced-from.json names no source commit']);
  return ok(name, `${record.source || 'unknown source'} ${record.commit.slice(0, 7)}`);
}

export function findCli(project, scriptDir = here()) {
  const roots = [path.resolve(realpathSyncSafe(scriptDir), '..', '..', '..'), project];
  for (const root of roots) {
    const cli = path.join(root, 'cli', 'agent-skills.mjs');
    if (isFile(cli) && readJson(path.join(root, 'package.json'))?.name === 'agent-skills') return cli;
  }
  return null;
}
const realpathSyncSafe = (p) => { try { return realpathSync(p); } catch { return p; } };

function agentFiles(project, scriptDir) {
  const name = 'agent-files --check';
  if (!isFile(path.join(project, 'AGENTS.md'))) return skipped(name, 'no AGENTS.md');
  const cli = findCli(project, scriptDir);
  if (!cli) return skipped(name, `not checked: the CLI cannot be reached from this copy of the skill; run: agent-skills agent-files --project ${JSON.stringify(project)} --check`);
  const r = runTool(project, cli, ['agent-files', '--project', project, '--check']);
  return r.ok ? ok(name) : failure(name, r.output, r.exit);
}

const TOOLING = {
  typecheck: (project, deps) => (isFile(path.join(project, 'tsconfig.json')) ? 'tsconfig.json' : deps.typescript ? 'typescript is a dependency' : null),
  lint: (project, deps) => {
    const files = ['.oxlintrc.json', 'oxlint.json', 'eslint.config.js', 'eslint.config.mjs', 'eslint.config.cjs', 'eslint.config.ts', '.eslintrc', '.eslintrc.json', '.eslintrc.js', '.eslintrc.cjs', 'biome.json', 'biome.jsonc'];
    const file = files.find((f) => isFile(path.join(project, f)));
    if (file) return file;
    const dep = ['oxlint', 'eslint', '@biomejs/biome'].find((d) => deps[d]);
    return dep ? `${dep} is a dependency` : null;
  },
  test: (project, deps) => {
    const dir = ['test', 'tests', '__tests__'].find((d) => isDir(path.join(project, d)));
    if (dir) return `${dir}/ exists`;
    const dep = ['vitest', 'jest', 'mocha', 'ava', '@playwright/test'].find((d) => deps[d]);
    return dep ? `${dep} is a dependency` : null;
  },
  build: (project, deps) => {
    const names = ['vite', 'astro', 'next', 'webpack', 'rollup', 'tsup', 'esbuild', 'electron-vite', 'nuxt', '@sveltejs/kit', '@react-router/dev'];
    const stems = ['vite', 'astro', 'next', 'nuxt', 'webpack', 'rollup', 'tsup', 'electron.vite'];
    const exts = ['js', 'mjs', 'cjs', 'ts', 'mts'];
    const file = stems.flatMap((s) => exts.map((e) => `${s}.config.${e}`)).find((f) => isFile(path.join(project, f)));
    if (file) return file;
    const dep = names.find((d) => deps[d]);
    return dep ? `${dep} is a dependency` : null;
  }
};

function scriptsCheck(project) {
  const name = 'package.json scripts';
  const file = path.join(project, 'package.json');
  if (!isFile(file)) return skipped(name, 'no package.json');
  const pkg = readJson(file);
  if (!pkg || typeof pkg !== 'object') return failure(name, ['package.json is not valid JSON']);
  const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? pkg.scripts : {};
  const deps = { ...pkg.optionalDependencies, ...pkg.dependencies, ...pkg.devDependencies };
  const missing = [];
  for (const [script, find] of Object.entries(TOOLING)) {
    const why = find(project, deps);
    if (why && typeof scripts[script] !== 'string') missing.push(`package.json lacks the "${script}" script (${why})`);
  }
  return missing.length ? failure(name, missing) : ok(name);
}

function hooksPath(project) {
  const name = 'git core.hooksPath';
  if (!isDir(path.join(project, '.tools', 'hooks'))) return skipped(name, 'no .tools/hooks');
  const git = (args) => {
    try { return { ok: true, out: runFile('git', args, { cwd: project, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() }; } catch { return { ok: false, out: '' }; }
  };
  if (!git(['rev-parse', '--git-dir']).ok) return skipped(name, 'not a git repository');
  const value = git(['config', '--local', 'core.hooksPath']).out;
  const norm = value.replace(/\\/g, '/').replace(/^\.\//, '').replace(/\/+$/, '');
  if (norm === '.tools/hooks') return ok(name);
  return failure(name, [value ? `core.hooksPath is ${JSON.stringify(value)}, not .tools/hooks` : 'core.hooksPath is not set', 'run the setup script of the repository (npm run setup): it sets git config core.hooksPath .tools/hooks']);
}

export function runChecks(project, { build = null, scriptDir = here() } = {}) {
  const root = path.resolve(project);
  if (!isDir(path.join(root, '.tools'))) {
    return { project: root, onStandard: false, reason: 'no .tools/ folder', firstTime: path.resolve(scriptDir, '..', FIRST_TIME), checks: [], summary: { ok: 0, failed: 0, skipped: 0 } };
  }
  const hasPackage = isFile(path.join(root, 'package.json'));
  const checks = [
    tool(root, 'check-standard.mjs', hasPackage ? ['--links'] : ['--docs-only', '--links'], hasPackage ? 'code repository' : 'docs only'),
    tool(root, 'check-headers.mjs', []),
    hasPackage ? tool(root, 'check-licenses.mjs', []) : skipped('check-licenses.mjs', 'no package.json'),
    ...buildChecks(root, build),
    tool(root, 'sync-todos.mjs', ['--check'], undefined, false),
    syncedFrom(root),
    agentFiles(root, scriptDir),
    scriptsCheck(root),
    hooksPath(root)
  ];
  const count = (s) => checks.filter((c) => c.status === s).length;
  return { project: root, onStandard: true, checks, summary: { ok: count('ok'), failed: count('fail'), skipped: count('skipped') } };
}

export function cutOutput(output) {
  return { shown: output.slice(0, MAX_LINES), more: Math.max(0, output.length - MAX_LINES) };
}

export function formatReport(report) {
  if (!report.onStandard) return `not on the standard: ${report.project} has no .tools/ folder; read ${report.firstTime}`;
  const width = Math.max(...report.checks.map((c) => c.name.length));
  const out = report.checks.map((c) => {
    const state = c.status === 'skipped' ? `skipped: ${c.reason}` : c.status;
    return `${c.name.padEnd(width)}  ${state}${c.detail ? ` (${c.detail})` : ''}`;
  });
  for (const c of report.checks.filter((x) => x.status === 'fail')) {
    const { shown, more } = cutOutput(c.output);
    out.push('', `-- ${c.name}${c.exit === null ? '' : ` (exit ${c.exit})`}`, ...shown.map((l) => `   ${l}`));
    if (more) out.push(`   (${more} more lines not shown; run the tool for all of them)`);
  }
  const s = report.summary;
  out.push('', `standard: ${s.ok} ok, ${s.failed} failed, ${s.skipped} skipped`);
  return out.join('\n');
}

export function jsonReport(report) {
  if (!report.onStandard) return { ...report };
  return {
    ...report,
    checks: report.checks.map((c) => {
      if (c.status !== 'fail') return c;
      const { shown, more } = cutOutput(c.output);
      return { ...c, output: shown, moreLines: more };
    })
  };
}

function main(argv) {
  let opt;
  let project;
  let build = null;
  try {
    opt = parseArgs(argv);
    if (opt.help) { console.log(USAGE); return 0; }
    project = path.resolve(opt.project);
    if (!isDir(project)) throw new UsageError(`--project ${opt.project} is not a folder`);
    project = realpathSync(project);
    if (opt.build) build = buildFolder(project, opt.build);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`error: ${error.message}\n${USAGE}`);
    return 2;
  }
  const report = runChecks(project, { build });
  console.log(opt.json ? JSON.stringify(jsonReport(report), null, 2) : formatReport(report));
  return !report.onStandard || report.summary.failed ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
