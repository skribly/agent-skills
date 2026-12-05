#!/usr/bin/env node
/*
 * Which end-to-end specs touch what changed: derives tokens (component names, routes, data-testid values)
 * from the changed files and greps the spec files for them. Changed specs are always included. The run line is
 * meant to be pasted into a shell, so a spec path that is not made of plain segments (unsafePath in stack.mjs) is
 * left out of it and listed as skipped with the reason.
 * Usage: node affected-specs.mjs [--base origin/main] [--json]
 */

import { revArgs, runFile } from './launch.mjs';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unsafePath } from './stack.mjs';

const git = (args, cwd) => {
  try { return runFile('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).trim(); } catch { return ''; }
};
const lines = (t) => t.split('\n').filter(Boolean);

export const SPEC = /(^|\/)(e2e|tests?|playwright|cypress)\/.*\.(spec|test|cy)\.[cm]?[jt]sx?$|\.e2e\.[cm]?[jt]sx?$/;
const GENERIC = new Set(['index', 'page', 'layout', 'route', 'main', 'app', 'utils', 'util', 'helpers', 'types', 'style', 'styles', 'component', 'components', 'views', 'view', 'store', 'api', 'test', 'spec', 'config', 'constants']);

export function routeOf(file) {
  const m = file.replace(/\\/g, '/').match(/(?:^|\/)(?:app|pages|routes|views|resources\/views|src\/routes|src\/pages|src\/app)\/(.+)$/);
  if (!m) return '';
  const parts = m[1].split('/').slice(0, -1).filter((p) => !/^[([]|^\(|^_|^@/.test(p) && p !== 'index');
  const leaf = path.posix.basename(m[1]).replace(/\..*$/, '');
  if (!['page', 'index', 'route', '+page', 'layout', '+layout'].includes(leaf) && !/^\[/.test(leaf)) parts.push(leaf);
  return parts.length ? `/${parts.join('/')}` : '';
}

export function tokensFor(file, addedText = '') {
  const tokens = new Set();
  const stem = path.posix.basename(file.replace(/\\/g, '/')).replace(/\..*$/, '');
  if (stem.length >= 4 && !GENERIC.has(stem.toLowerCase())) tokens.add(stem);
  const kebab = stem.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();
  if (kebab !== stem && kebab.length >= 4 && !GENERIC.has(kebab)) tokens.add(kebab);
  const route = routeOf(file);
  if (route && route.length > 2) tokens.add(route);
  for (const m of addedText.matchAll(/data-(?:testid|test|cy)=["'`{]+([\w-]{3,})/g)) tokens.add(m[1]);
  return [...tokens];
}

export function match(specFiles, tokensByFile, readSpec) {
  const hits = new Map();
  for (const spec of specFiles) {
    const text = readSpec(spec);
    for (const [file, tokens] of tokensByFile) {
      for (const token of tokens) {
        if (text.includes(token)) {
          const entry = hits.get(spec) || new Set();
          entry.add(`${token} (${path.posix.basename(file)})`);
          hits.set(spec, entry);
        }
      }
    }
  }
  return hits;
}

const revs = (list, command) => {
  try { return revArgs(list, { command }); } catch (error) { console.error(`affected-specs: ${error.message}`); process.exit(2); }
};

function main(argv) {
  const root = git(['rev-parse', '--show-toplevel'], process.cwd());
  if (!root) {
    console.error('affected-specs: not a git repository');
    process.exit(2);
  }
  let base = argv.includes('--base') ? argv[argv.indexOf('--base') + 1] : '';
  if (!base) base = ['origin/main', 'origin/master', 'origin/develop', 'main', 'master'].find((b) => git(['rev-parse', '--verify', '--quiet', b], root)) || '';
  const baseRange = base ? revs([`${base}...HEAD`]) : [];
  const committed = base ? lines(git(['diff', '--name-only', ...baseRange, '--'], root)) : [];
  const changed = [...new Set([...committed, ...lines(git(['diff', '--name-only', 'HEAD'], root)), ...lines(git(['ls-files', '--others', '--exclude-standard'], root))])].filter((f) => existsSync(path.join(root, f)));
  const all = lines(git(['ls-files', '--cached', '--others', '--exclude-standard'], root));
  const skipped = [];
  const plain = (f) => {
    const reason = unsafePath(f);
    if (reason && !skipped.some((s) => s.path === f)) skipped.push({ path: f, reason });
    return !reason;
  };
  const specFiles = all.filter((f) => SPEC.test(f)).filter(plain);
  const changedSpecs = changed.filter((f) => SPEC.test(f)).filter(plain);
  const tokensByFile = new Map();
  for (const file of changed.filter((f) => !SPEC.test(f) && /\.(m?[jt]sx?|vue|svelte|astro|html|php|py|erb|twig|css|scss)$/.test(f))) {
    const added = (base ? git(['diff', '-U0', ...baseRange, '--', file], root) : '') + git(['diff', '-U0', 'HEAD', '--', file], root);
    const tokens = tokensFor(file, added.split('\n').filter((l) => l.startsWith('+')).join('\n'));
    if (tokens.length) tokensByFile.set(file, tokens);
  }
  const hits = match(specFiles.filter((s) => !changedSpecs.includes(s)), tokensByFile, (f) => {
    try { return readFileSync(path.join(root, f), 'utf8'); } catch { return ''; }
  });
  const result = { base, changed: changed.length, specFiles: specFiles.length, changedSpecs, skipped, related: [...hits].map(([spec, why]) => ({ spec, why: [...why].slice(0, 4) })) };
  if (argv.includes('--json')) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  for (const s of skipped) console.log(`skipped spec ${JSON.stringify(s.path)}: ${s.reason}`);
  const run = [...changedSpecs, ...result.related.map((r) => r.spec)];
  console.log(`base ${base || '-'} · ${changed.length} changed file(s) · ${specFiles.length} spec file(s) in repo`);
  for (const s of changedSpecs) console.log(`  changed  ${s}`);
  for (const r of result.related) console.log(`  related  ${r.spec}  <- ${r.why.join(', ')}`);
  console.log(run.length ? `run: npx playwright test ${run.join(' ')}` : 'no spec matches the change: ask before running the whole suite, or add a spec for the change');
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
