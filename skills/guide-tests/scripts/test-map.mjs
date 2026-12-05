#!/usr/bin/env node
/*
 * Maps the tests a project already has for the guide-tests skill: every test file by level (unit, integration, end
 * to end, read from its folder and name), grouped by domain (the folder under tests/, test/, spec/ or __tests__, or
 * the folder a colocated test sits in; files under fixtures/ are data, not tests), and the switch that runs each level
 * in any stack: package.json and composer.json scripts, pytest markers, PHPUnit test suites, Go build tags in test
 * files and a Playwright or Cypress config. A level without a switch gets the line to add for the runner found.
 * Prints a few lines so the agent puts a new test where the project expects it, at the right level, without
 * globbing the tree itself.
 * Usage: node test-map.mjs [--project <dir>] [--json]
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP = new Set(['node_modules', '.git', 'vendor', 'dist', 'build', 'coverage', '.venv', 'venv', 'target', '.next', '.nuxt', '.output', '.turbo', '.cache', '__pycache__', '.tasks', 'storage', 'bin', 'obj']);
const MAX_FILES = 20000;
const TEST_NAME = /(\.(test|spec|cy)\.[cm]?[jt]sx?$)|(^test_.+\.py$)|(_test\.(py|go)$)|(Tests?\.(php|java|kt|cs)$)|(_spec\.rb$)|(\.(test|spec)\.(php|rb|py)$)/;
const TEST_DIRS = new Set(['tests', 'test', 'spec', '__tests__']);
const E2E = new Set(['e2e', 'playwright', 'cypress', 'end-to-end', 'acceptance', 'browser']);
const INTEGRATION = new Set(['integration', 'int', 'feature', 'features', 'functional', 'api']);
const UNIT = new Set(['unit', 'units']);
const DATA = new Set(['fixtures', '__fixtures__', 'testdata', '__snapshots__']);
export const LEVELS = ['unit', 'integration', 'e2e'];

export function listFiles(root) {
  const out = [];
  const walk = (dir, rel) => {
    if (out.length >= MAX_FILES) return;
    let entries;
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { if (!SKIP.has(e.name)) walk(path.join(dir, e.name), r); }
      else if (out.length < MAX_FILES) out.push(r);
    }
  };
  walk(root, '');
  return out;
}

export function classify(file) {
  const parts = file.split('/');
  const name = parts[parts.length - 1];
  const dirs = parts.slice(0, -1).map((p) => p.toLowerCase());
  if (!TEST_NAME.test(name) && !/\.e2e\.[cm]?[jt]sx?$/.test(name)) return null;
  if (dirs.some((d) => DATA.has(d))) return null;
  const level = dirs.some((d) => E2E.has(d)) || /\.(e2e|cy)\./.test(name) ? 'e2e'
    : dirs.some((d) => INTEGRATION.has(d)) || /\.(int|integration)\./.test(name) ? 'integration' : 'unit';
  const top = dirs.findIndex((d) => TEST_DIRS.has(d) || E2E.has(d));
  let domain;
  if (top >= 0) {
    const after = parts.slice(top + 1, -1).filter((d) => !UNIT.has(d.toLowerCase()) && !INTEGRATION.has(d.toLowerCase()) && !E2E.has(d.toLowerCase()));
    domain = after[0] || '(root)';
  } else domain = parts.length > 1 ? parts[parts.length - 2] : '(root)';
  return { file, level, domain, colocated: top < 0 };
}

const read = (root, rel) => {
  try { return readFileSync(path.join(root, rel), 'utf8'); } catch { return ''; }
};
const levelOf = (name) => {
  const n = name.toLowerCase();
  return /(^|[:_-])(e2e|playwright|cypress)([:_-]|$)/.test(n) ? 'e2e'
    : /(^|[:_-])(int|integration|api|feature)([:_-]|$)/.test(n) ? 'integration'
    : /^test$|(^|[:_-])unit([:_-]|$)/.test(n) ? 'unit' : null;
};

export function levelScripts(root, files = []) {
  const out = {};
  const add = (level, line) => { if (level && !(out[level] ||= []).includes(line)) out[level].push(line); };
  for (const [manifest, run] of [['package.json', 'npm run'], ['composer.json', 'composer run']]) {
    let scripts = {};
    try { scripts = JSON.parse(read(root, manifest) || '{}').scripts || {}; } catch {}
    for (const [name, cmd] of Object.entries(scripts)) add(levelOf(name), `${run} ${name} (${String(Array.isArray(cmd) ? cmd.join(' && ') : cmd).slice(0, 60)})`);
  }
  const pytest = `${read(root, 'pytest.ini')}\n${read(root, 'pyproject.toml')}\n${read(root, 'setup.cfg')}`;
  for (const m of pytest.matchAll(/["'\s](integration|e2e)\s*:/g)) add(m[1], `pytest -m ${m[1]}`);
  const phpunit = read(root, 'phpunit.xml') || read(root, 'phpunit.xml.dist');
  for (const m of phpunit.matchAll(/<testsuite\s+name="([A-Za-z0-9 _-]+)"/g)) add(levelOf(m[1]) || (m[1].toLowerCase() === 'unit' ? 'unit' : null), `vendor/bin/phpunit --testsuite ${m[1]}`);
  for (const f of files.filter((x) => x.endsWith('_test.go')).slice(0, 400)) {
    const tag = read(root, f).match(/^\/\/go:build\s+(integration|e2e)\b/m)?.[1];
    if (tag) add(tag, `go test -tags ${tag} ./...`);
  }
  if (files.some((f) => /^playwright\.config\.[cm]?[jt]s$/.test(f))) add('e2e', 'npx playwright test');
  if (files.some((f) => /^cypress\.config\.[cm]?[jt]s$/.test(f))) add('e2e', 'npx cypress run');
  return out;
}

export function switchHint(level, root, files = []) {
  if (level === 'unit') return 'the default test command';
  const env = level === 'integration' ? 'TEST_INTEGRATION=1' : 'TEST_E2E=1 E2E_BASE_URL=<running app>';
  if (existsSync(path.join(root, 'package.json'))) return `add "test:${level === 'integration' ? 'integration' : 'e2e'}" to package.json, running the ${level} files with ${env}`;
  if (read(root, 'pyproject.toml') || existsSync(path.join(root, 'pytest.ini'))) return `register the "${level}" marker in the pytest config and run pytest -m ${level}`;
  if (existsSync(path.join(root, 'composer.json'))) return `add a "${level === 'integration' ? 'Feature' : 'E2E'}" testsuite to phpunit.xml`;
  if (files.some((f) => f.endsWith('_test.go'))) return `put //go:build ${level} on the ${level} test files and run go test -tags ${level} ./...`;
  return `guard the ${level} files with ${env}`;
}

export function mapTests(root, files = listFiles(root)) {
  const tests = files.map(classify).filter(Boolean);
  const levels = Object.fromEntries(LEVELS.map((l) => [l, tests.filter((t) => t.level === l).length]));
  const domains = {};
  for (const t of tests) {
    const d = (domains[t.domain] ||= { unit: 0, integration: 0, e2e: 0 });
    d[t.level]++;
  }
  const colocated = tests.filter((t) => t.colocated).length;
  const scripts = levelScripts(root, files);
  const missing = Object.fromEntries(LEVELS.filter((l) => !scripts[l]).map((l) => [l, switchHint(l, root, files)]));
  return { total: tests.length, levels, domains, layout: !tests.length ? 'none' : colocated > tests.length / 2 ? 'colocated' : 'tests folder', scripts, missing, capped: files.length >= MAX_FILES };
}

function main(argv) {
  const at = argv.indexOf('--project');
  const root = path.resolve(at >= 0 ? argv[at + 1] || '.' : '.');
  const map = mapTests(root);
  if (argv.includes('--json')) { console.log(JSON.stringify(map, null, 2)); return 0; }
  console.log(`${map.total} test file(s), layout: ${map.layout}${map.capped ? ` (stopped at ${MAX_FILES} files)` : ''}`);
  console.log(`levels: ${LEVELS.map((l) => `${l} ${map.levels[l]}`).join(' · ')}`);
  const domains = Object.entries(map.domains).sort((a, b) => b[1].unit + b[1].integration + b[1].e2e - (a[1].unit + a[1].integration + a[1].e2e));
  for (const [name, c] of domains.slice(0, 15)) console.log(`  ${name.padEnd(20)} unit ${c.unit} · integration ${c.integration} · e2e ${c.e2e}`);
  if (domains.length > 15) console.log(`  ... ${domains.length - 15} more domain(s)`);
  for (const l of LEVELS) console.log(`run ${l}: ${map.scripts[l] ? map.scripts[l].join(', ') : `no switch found; ${map.missing[l]}`}`);
  return 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
