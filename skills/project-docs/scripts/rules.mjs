#!/usr/bin/env node
/*
 * Evidence for AGENTS.md rules, read from the code: each candidate rule comes with the files it was derived from, so
 * the agent drafts only rules a reviewer can trace. It reads the files git tracks (or walks the folder outside git,
 * skipping vendor and build folders) and reports:
 *   command    the install, test, lint, typecheck, format, build and check scripts of package.json, composer.json and
 *              Makefile targets, cited by file;
 *   naming     the case style (kebab-case, camelCase, PascalCase, snake_case) of the source file names of a top folder
 *              when at least 80% of at least 6 names share it, with three examples;
 *   tests      whether tests sit beside the code (`*.test.*`, `*.spec.*`, `*_test.*`) or in a tests folder (a top
 *              test, tests, spec or e2e folder, or tests and __tests__ anywhere), when one place holds 80% of them;
 *   generated  folders named generated or gen and files whose first lines say "@generated" or "DO NOT EDIT": never
 *              edit them by hand;
 *   commits    the Conventional Commits pattern when at least 80% of the last 50 subjects follow it (`git log`).
 * Standard before habit: the written standard is read from AGENTS.md, CONTRIBUTING.md and `.skribly/project.json`
 * (conventions.commitStyle and conventions.notes). Where it names a file-name case style, a test placement or a commit
 * style, every rule of that kind gets `standard: agrees` or `standard: breaks` with the line it came from, and a
 * folder or a commit history that breaks the standard without a habit strong enough for a rule is reported as kind
 * `standard`, so the person chooses between the habit and the standard instead of copying debt.
 * Read-only; nothing is started but `git ls-files` and `git log`. Usage: node rules.mjs [dir] [--json]
 * Exit codes: 0 done (even with no evidence), 2 usage error. Zero dependencies, Node 20+.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP_DIRS = new Set(['node_modules', 'vendor', 'dist', 'build', 'out', 'coverage', 'target', '.git', '.next', '.cache', '__pycache__', '.venv', 'venv']);
const SOURCE_EXT = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|php|rb|go|rs|java|kt|cs|swift)$/i;
const TEST_FILE = /(?:\.(?:test|spec)\.[^.]+$|_test\.[^.]+$|^test_[^/]+\.py$)/i;
const TEST_DIRS = new Set(['tests', '__tests__']);
const TOP_TEST_DIRS = new Set(['test', 'tests', 'spec', 'e2e']);
const COMMAND_SCRIPTS = ['install', 'setup', 'dev', 'test', 'test:e2e', 'lint', 'typecheck', 'format', 'format:check', 'build', 'check'];
const CONVENTIONAL = /^(?:feat|fix|docs|chore|refactor|test|perf|build|ci|style|revert)(?:\([^)]+\))?!?: \S/;
const GENERATED_MARK = /@generated|DO NOT EDIT|Code generated .* DO NOT EDIT/i;
const MIN_NAMES = 6;
const CASES = { 'kebab-case': /kebab[- ]case/i, camelCase: /camel ?case/i, PascalCase: /pascal ?case/i, snake_case: /snake[_ ]case/i };
const SHARE = 0.8;

const readText = (file) => {
  try { return readFileSync(file, 'utf8'); } catch { return null; }
};

const git = (root, args) => {
  const r = spawnSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return r.status === 0 ? r.stdout : null;
};

export function listFiles(root) {
  const tracked = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  if (tracked !== null) return tracked.split('\0').filter(Boolean).filter((f) => !f.split('/').some((p) => SKIP_DIRS.has(p))).sort();
  const out = [];
  const walk = (dir, rel) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name), next); }
      else if (entry.isFile()) out.push(next);
    }
  };
  walk(root, '');
  return out.sort();
}

export function caseOf(name) {
  const stem = name.replace(/\.[^.]+$/, '').replace(/\.(?:test|spec|d|stories|module)$/i, '');
  if (!/[A-Za-z]/.test(stem) || /^(?:index|main|mod|__init__)$/.test(stem)) return null;
  if (/^[a-z0-9]+$/.test(stem)) return null;
  if (/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(stem)) return 'kebab-case';
  if (/^[a-z0-9]+(?:_[a-z0-9]+)+$/.test(stem)) return 'snake_case';
  if (/^[a-z][a-z0-9]*(?:[A-Z][a-z0-9]*)+$/.test(stem)) return 'camelCase';
  if (/^[A-Z][a-z0-9]+(?:[A-Z][a-z0-9]*)*$/.test(stem)) return 'PascalCase';
  return null;
}

function commands(root, files) {
  const found = [];
  const pkg = files.includes('package.json') ? JSON.parse(readText(path.join(root, 'package.json')) || '{}') : null;
  if (pkg?.scripts) {
    const runner = files.includes('pnpm-lock.yaml') ? 'pnpm' : files.includes('yarn.lock') ? 'yarn' : files.includes('bun.lock') || files.includes('bun.lockb') ? 'bun' : 'npm';
    if (files.includes('package-lock.json') || runner !== 'npm') found.push({ kind: 'command', rule: `Install: \`${runner === 'npm' ? 'npm ci' : `${runner} install`}\``, sources: [runner === 'npm' ? 'package-lock.json' : files.find((f) => /^(?:pnpm-lock\.yaml|yarn\.lock|bun\.lockb?)$/.test(f))] });
    for (const name of COMMAND_SCRIPTS.filter((n) => typeof pkg.scripts[n] === 'string'))
      found.push({ kind: 'command', rule: `${name}: \`${runner === 'npm' && !['test', 'start'].includes(name) ? `npm run ${name}` : `${runner} ${name}`}\``, sources: ['package.json'] });
  }
  const composer = files.includes('composer.json') ? JSON.parse(readText(path.join(root, 'composer.json')) || '{}') : null;
  for (const name of Object.keys(composer?.scripts || {}).filter((n) => /^(?:test|lint|check|analyse|analyze|cs|format)$/.test(n)))
    found.push({ kind: 'command', rule: `${name}: \`composer ${name}\``, sources: ['composer.json'] });
  if (files.includes('Makefile')) {
    const targets = [...(readText(path.join(root, 'Makefile')) || '').matchAll(/^([a-z][\w-]*):(?!=)/gm)].map((m) => m[1]);
    for (const name of targets.filter((t) => /^(?:install|setup|test|lint|check|build|format)$/.test(t)))
      found.push({ kind: 'command', rule: `${name}: \`make ${name}\``, sources: ['Makefile'] });
  }
  return found;
}

function naming(files) {
  const byTop = new Map();
  for (const file of files.filter((f) => SOURCE_EXT.test(f) && f.includes('/'))) {
    const top = file.split('/')[0];
    if (top.startsWith('.')) continue;
    const style = caseOf(path.posix.basename(file));
    if (!style) continue;
    if (!byTop.has(top)) byTop.set(top, []);
    byTop.get(top).push({ file, style });
  }
  const found = [];
  for (const [top, names] of byTop) {
    if (names.length < MIN_NAMES) continue;
    const counts = names.reduce((all, n) => ({ ...all, [n.style]: (all[n.style] || 0) + 1 }), {});
    const [style, count] = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    if (count / names.length < SHARE) continue;
    found.push({ kind: 'naming', rule: `File names in \`${top}/\` are ${style} (${count} of ${names.length})`, sources: names.filter((n) => n.style === style).slice(0, 3).map((n) => n.file) });
  }
  return found;
}

const testFolderAt = (file) => {
  const dirs = file.split('/').slice(0, -1);
  return TOP_TEST_DIRS.has(dirs[0]) ? 0 : dirs.findIndex((p) => TEST_DIRS.has(p));
};

function tests(files) {
  const testFiles = files.filter((f) => SOURCE_EXT.test(f) && (TEST_FILE.test(path.posix.basename(f)) || testFolderAt(f) >= 0));
  if (testFiles.length < 3) return [];
  const inFolder = testFiles.filter((f) => testFolderAt(f) >= 0);
  const beside = testFiles.filter((f) => testFolderAt(f) < 0);
  if (inFolder.length / testFiles.length >= SHARE) {
    const folders = [...new Set(inFolder.map((f) => f.split('/').slice(0, testFolderAt(f) + 1).join('/')))];
    return [{ kind: 'tests', rule: `Tests live in ${folders.slice(0, 3).map((f) => `\`${f}/\``).join(', ')} (${inFolder.length} of ${testFiles.length})`, sources: inFolder.slice(0, 3) }];
  }
  if (beside.length / testFiles.length >= SHARE)
    return [{ kind: 'tests', rule: `Tests sit beside the code they test (${beside.length} of ${testFiles.length})`, sources: beside.slice(0, 3) }];
  return [];
}

function generated(root, files) {
  const dirs = [...new Set(files.flatMap((f) => {
    const parts = f.split('/');
    const at = parts.findIndex((p) => p === 'generated' || p === 'gen');
    return at >= 0 && at < parts.length - 1 ? [parts.slice(0, at + 1).join('/')] : [];
  }))];
  const found = dirs.map((dir) => ({ kind: 'generated', rule: `Never edit \`${dir}/\` by hand: it is generated`, sources: files.filter((f) => f.startsWith(`${dir}/`)).slice(0, 3) }));
  const marked = files.filter((f) => SOURCE_EXT.test(f) && !dirs.some((d) => f.startsWith(`${d}/`)) && GENERATED_MARK.test((readText(path.join(root, f)) || '').split('\n', 5).join('\n')));
  if (marked.length) found.push({ kind: 'generated', rule: 'Never edit files marked "@generated" or "DO NOT EDIT" by hand', sources: marked.slice(0, 3) });
  return found;
}

function commits(root) {
  const log = git(root, ['log', '-50', '--no-merges', '--format=%s']);
  const subjects = (log || '').split('\n').filter(Boolean);
  if (subjects.length < 5) return [];
  const conventional = subjects.filter((s) => CONVENTIONAL.test(s));
  if (conventional.length / subjects.length < SHARE) return [];
  return [{ kind: 'commits', rule: `Commit subjects follow Conventional Commits, e.g. \`${conventional[0]}\` (${conventional.length} of the last ${subjects.length})`, sources: ['git log -50 --no-merges'] }];
}

export function writtenStandard(root) {
  const lines = [];
  for (const doc of ['AGENTS.md', 'CONTRIBUTING.md']) {
    const text = readText(path.join(root, doc));
    if (text) text.split('\n').forEach((line, i) => lines.push({ source: `${doc}:${i + 1}`, text: line.trim() }));
  }
  let profile = null;
  try { profile = JSON.parse(readText(path.join(root, '.skribly', 'project.json')) || 'null'); } catch { profile = null; }
  const conventions = profile?.conventions || {};
  (conventions.notes || []).filter((n) => typeof n === 'string').forEach((note, i) => lines.push({ source: `.skribly/project.json conventions.notes[${i}]`, text: note }));
  const said = (test) => lines.find((l) => test(l.text));
  const fileCase = Object.entries(CASES).map(([style, re]) => ({ style, line: said((t) => re.test(t) && /\bfile/i.test(t)) })).find((c) => c.line);
  const beside = said((t) => /\btests?\b/i.test(t) && /\b(?:beside|next to|colocated|co-located|alongside)\b/i.test(t));
  const folder = said((t) => /\btests?\b/i.test(t) && /\bin (?:the )?`?(?:test|tests|__tests__)\/?`?(?:\s+(?:folder|directory))?(?=[\s.,;:)]|$)/i.test(t));
  const conventionalLine = said((t) => /conventional commits/i.test(t));
  const commitStyle = typeof conventions.commitStyle === 'string'
    ? { style: conventions.commitStyle, source: '.skribly/project.json conventions.commitStyle', text: `commitStyle: ${conventions.commitStyle}` }
    : conventionalLine ? { style: 'conventional', source: conventionalLine.source, text: conventionalLine.text } : null;
  return {
    fileCase: fileCase ? { style: fileCase.style, source: fileCase.line.source, text: fileCase.line.text } : null,
    tests: beside ? { place: 'beside', source: beside.source, text: beside.text } : folder ? { place: 'folder', source: folder.source, text: folder.text } : null,
    commits: commitStyle
  };
}

const quote = (text) => (text.length > 100 ? `${text.slice(0, 97)}...` : text);

export function againstStandard(root, files, rules, standard = writtenStandard(root)) {
  const marked = rules.map((rule) => {
    const mark = (agrees, said) => ({ ...rule, standard: { verdict: agrees ? 'agrees' : 'breaks', source: said.source, says: quote(said.text) } });
    if (rule.kind === 'naming' && standard.fileCase) return mark(rule.rule.includes(` are ${standard.fileCase.style} `), standard.fileCase);
    if (rule.kind === 'tests' && standard.tests) return mark(rule.rule.startsWith('Tests sit beside') === (standard.tests.place === 'beside'), standard.tests);
    if (rule.kind === 'commits' && standard.commits) return mark(standard.commits.style === 'conventional', standard.commits);
    return rule;
  });
  const extra = [];
  if (standard.fileCase) {
    const folders = new Set(rules.filter((r) => r.kind === 'naming').map((r) => /`([^`]+)\/`/.exec(r.rule)?.[1]));
    const byTop = new Map();
    for (const file of files.filter((f) => SOURCE_EXT.test(f) && f.includes('/') && !f.startsWith('.'))) {
      const style = caseOf(path.posix.basename(file));
      if (!style) continue;
      const top = file.split('/')[0];
      if (!byTop.has(top)) byTop.set(top, []);
      byTop.get(top).push({ file, style });
    }
    for (const [top, names] of byTop) {
      const off = names.filter((n) => n.style !== standard.fileCase.style);
      if (folders.has(top) || names.length < MIN_NAMES || !off.length) continue;
      extra.push({ kind: 'standard', rule: `${off.length} of ${names.length} file names in \`${top}/\` are not ${standard.fileCase.style}`, sources: off.slice(0, 3).map((n) => n.file), standard: { verdict: 'breaks', source: standard.fileCase.source, says: quote(standard.fileCase.text) } });
    }
  }
  if (standard.commits?.style === 'conventional' && !rules.some((r) => r.kind === 'commits')) {
    const subjects = (git(root, ['log', '-50', '--no-merges', '--format=%s']) || '').split('\n').filter(Boolean);
    const off = subjects.filter((s) => !CONVENTIONAL.test(s));
    if (subjects.length >= 5 && off.length)
      extra.push({ kind: 'standard', rule: `${off.length} of the last ${subjects.length} commit subjects do not follow Conventional Commits, e.g. \`${quote(off[0])}\``, sources: ['git log -50 --no-merges'], standard: { verdict: 'breaks', source: standard.commits.source, says: quote(standard.commits.text) } });
  }
  return [...marked, ...extra];
}

export function evidence(root) {
  const files = listFiles(root);
  const rules = [...commands(root, files), ...naming(files), ...tests(files), ...generated(root, files), ...commits(root)];
  return againstStandard(root, files, rules);
}

function main(argv) {
  const json = argv.includes('--json');
  const rest = argv.filter((a) => a !== '--json');
  if (rest.includes('--help') || rest.includes('-h')) {
    console.log('Usage: node rules.mjs [dir] [--json]\nPrints candidate AGENTS.md rules (commands, naming, tests, generated files, commits), each with the files it came from.');
    return 0;
  }
  if (rest.length > 1 || rest.some((a) => a.startsWith('-'))) {
    console.error('rules: usage: node rules.mjs [dir] [--json]');
    return 2;
  }
  const root = path.resolve(rest[0] ?? process.cwd());
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    console.error(`rules: not a folder: ${root}`);
    return 2;
  }
  const found = evidence(root);
  if (json) console.log(JSON.stringify({ rules: found }, null, 2));
  else if (!found.length) console.log('rules: no rule has enough evidence in this repository');
  else
    for (const r of found)
      console.log(`- [${r.kind}] ${r.rule}\n    from: ${r.sources.join(', ')}${r.standard ? `\n    standard: ${r.standard.verdict} ${r.standard.source} ("${r.standard.says}")` : ''}`);
  return 0;
}

function isEntry() {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) process.exitCode = main(process.argv.slice(2));
