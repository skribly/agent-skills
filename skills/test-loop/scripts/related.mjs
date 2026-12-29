#!/usr/bin/env node
/*
 * Lists files changed on this branch (plus uncommitted) and the test files that most likely cover them. The lists
 * are meant to be pasted after a test runner, so a path that is not made of plain segments (unsafePath in stack.mjs)
 * is left out and listed as skipped with the reason; a base branch from workflow.md must pass branchProblem.
 * Usage: node related.mjs [--base <branch>] [--json]
 */

import { revArgs, runFile } from './launch.mjs';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { branchProblem, unsafePath } from './stack.mjs';
import { workflowFile } from './task-paths.mjs';

const git = (args, cwd) => {
  try {
    return runFile('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
};
const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);

const TEST_FILE = /(\.|_)(test|spec)\.[^.]+$|(^|\/)test_[^/]+$|Test\.(php|java|kt|cs)$|(^|\/)(__tests__|tests?|spec)\//;
const SOURCE_EXT = /\.(m?[jt]sx?|cjs|vue|svelte|py|php|go|rb|rs|java|kt|cs)$/;

export const isTest = (file) => TEST_FILE.test(file.replace(/\\/g, '/'));

export const stem = (file) => path.basename(file)
  .replace(/\.[^.]+$/, '')
  .replace(/[._-](test|spec)$/i, '')
  .replace(/^test_/, '')
  .replace(/Test$/, '')
  .toLowerCase();

const FAMILIES = [/\.(m|c)?[jt]sx?$|\.(vue|svelte)$/, /\.py$/, /\.php$/, /\.go$/, /\.rb$/, /\.rs$/, /\.(java|kt)$/, /\.cs$/];
const family = (file) => FAMILIES.findIndex((re) => re.test(file));

const shared = (a, b) => {
  const pa = a.split('/');
  const pb = b.split('/');
  let n = 0;
  while (n < pa.length && n < pb.length && pa[n] === pb[n]) n++;
  return n;
};

export function relatedTests(changed, allFiles) {
  const tests = allFiles.filter(isTest);
  const map = {};
  for (const file of changed) {
    if (isTest(file)) {
      map[file] = [file];
      continue;
    }
    if (!SOURCE_EXT.test(file)) continue;
    const s = stem(file);
    const same = (t) => family(t) === family(file);
    if (s === 'index') {
      const dirStem = path.basename(path.dirname(file)).toLowerCase();
      map[file] = tests.filter((t) => same(t) && stem(t) === dirStem).sort((a, b) => shared(b, file) - shared(a, file)).slice(0, 3);
      continue;
    }
    map[file] = tests.filter((t) => same(t) && stem(t) === s).sort((a, b) => shared(b, file) - shared(a, file)).slice(0, 3);
  }
  return map;
}

export function detectBase(cwd, explicit) {
  if (explicit) return explicit;
  const workflow = workflowFile(git(['rev-parse', '--show-toplevel'], cwd) || cwd);
  if (workflow) {
    const match = readFileSync(workflow, 'utf8').match(/^-\s*Base branch:\s*([^\s<]+)/m);
    if (match && !branchProblem(match[1])) {
      const name = match[1];
      if (git(['rev-parse', '--verify', '--quiet', ...revArgs([`origin/${name}`], { command: 'rev-parse' })], cwd)) return `origin/${name}`;
      if (git(['rev-parse', '--verify', '--quiet', ...revArgs([name], { command: 'rev-parse' })], cwd)) return name;
    }
  }
  const head = git(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], cwd);
  if (head) return head;
  for (const name of ['origin/main', 'origin/master', 'origin/develop', 'main', 'master', 'develop']) {
    if (git(['rev-parse', '--verify', '--quiet', name], cwd)) return name;
  }
  return '';
}

const revs = (list, command) => {
  try { return revArgs(list, { command }); } catch (error) { console.error(`related: ${error.message}`); process.exit(2); }
};

function main(argv) {
  const cwd = process.cwd();
  const root = git(['rev-parse', '--show-toplevel'], cwd);
  if (!root) {
    console.error('related: not a git repository.');
    process.exit(1);
  }
  const baseIndex = argv.indexOf('--base');
  const base = detectBase(root, baseIndex >= 0 ? argv[baseIndex + 1] : '');
  const current = git(['branch', '--show-current'], root);
  const onBase = base && (base === current || base.endsWith(`/${current}`));
  const committed = base && !onBase ? lines(git(['diff', '--name-only', ...revs([`${base}...HEAD`]), '--'], root)) : [];
  const working = lines(git(['diff', '--name-only', 'HEAD'], root));
  const untracked = lines(git(['ls-files', '--others', '--exclude-standard'], root));
  const skipped = [];
  const plain = (f) => {
    const reason = unsafePath(f);
    if (reason && !skipped.some((s) => s.path === f)) skipped.push({ path: f, reason });
    return !reason;
  };
  const changed = [...new Set([...committed, ...working, ...untracked])]
    .filter((f) => !f.startsWith('.tasks/') && !f.startsWith('.skribly/') && existsSync(path.join(root, f))).filter(plain);
  const all = [...new Set([...lines(git(['ls-files'], root)), ...untracked])].filter(plain);
  const map = relatedTests(changed, all);
  const toRun = [...new Set(Object.values(map).flat())];
  const uncovered = Object.entries(map).filter(([, t]) => !t.length).map(([f]) => f);

  if (argv.includes('--json')) {
    console.log(JSON.stringify({ base, changed, tests: map, toRun, uncovered, skipped }, null, 2));
    return;
  }
  console.log(`base: ${base || '(none found; pass --base)'}${onBase ? ' (you are on it: only uncommitted changes)' : ''}`);
  console.log(`changed (${changed.length}): ${changed.slice(0, 30).join(' ')}${changed.length > 30 ? ' …' : ''}`);
  console.log(`tests to run (${toRun.length}): ${toRun.join(' ') || '-'}`);
  if (uncovered.length) console.log(`no test found for: ${uncovered.slice(0, 20).join(' ')}`);
  for (const s of skipped) console.log(`skipped path ${JSON.stringify(s.path)}: ${s.reason}`);
  const configs = ['tsconfig.json', 'eslint.config.js', 'eslint.config.mjs', '.eslintrc.json', '.eslintrc.js', 'phpstan.neon', 'pyproject.toml', 'phpunit.xml', 'vitest.config.ts', 'jest.config.js']
    .filter((f) => existsSync(path.join(root, f)));
  if (configs.length) console.log(`configs: ${configs.join(' ')}`);
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
