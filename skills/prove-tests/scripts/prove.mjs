#!/usr/bin/env node
/*
 * Proves that the tests of a change can fail. It copies the working files of the repository into a temporary folder
 * (tracked and new files, never ignored ones; node_modules, vendor and virtual environments are linked), runs the given
 * test command there with the change (must pass), then takes the change out of the source files while the tests stay and
 * runs it again (must fail). With --each it also takes out one hunk at a time and names the hunks no test notices.
 * The repository itself is never written to, so a stopped run leaves nothing to repair: a linked folder that holds a
 * changed file is copied instead, and before every write the real folder is resolved and has to lie inside the copy.
 * Tests and what only tests use stay in place, files whose change no test could notice (texts, images, lockfiles) are
 * left out, and a hunk that does not parse alone says nothing. node_modules gets a real folder with one link per
 * package, so a workspace package leads to its copy; caches of tools are not linked.
 * Paths are compared in their native form, because Windows also knows a folder by a short name (RUNNER~1).
 * Usage: node prove.mjs [--base <ref>] [--each] [--max <n>] [--with <path>] [--json] -- <test command>
 * Exit codes: 0 proved, 1 not proved (or an unnoticed hunk with --each), 2 usage error, 3 inconclusive (nothing to
 * prove, the tests fail with the change too, or the command cannot start). Zero dependencies, Node 20+.
 */
import { copyFileSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { revArgs, runSync } from './launch.mjs';

const USAGE = 'usage: node prove.mjs [--base <ref>] [--each] [--max <n>] [--with <path>] [--json] [--project <dir>] -- <test command>';
const TIMEOUT = 10 * 60 * 1000;
const LINKED = ['node_modules', 'vendor', '.venv', 'venv'];
const CACHE = /^\.(cache|vite|vite-temp|vitest)$/;

const TEST_FILE = /(^|\/)(tests?|__tests__|__mocks__|__snapshots__|specs?|e2e|cypress|fixtures|testdata)\/|[._-](test|spec|cy)\.[cm]?[jt]sx?$|[._-]test\.(py|go|exs?|dart)$|(^|\/)(test_[^/]*|conftest)\.py$|_spec\.rb$|(Test|Tests|IT|Spec)\.(java|kt|cs|php|swift|scala)$|(^|\/)(vitest|jest|playwright|cypress|karma)\.config\.[cm]?[jt]s$|(^|\/)(phpunit\.xml(\.dist)?|pytest\.ini)$/;
const SILENT = /\.(md|mdx|txt|rst|adoc|png|jpe?g|gif|svg|webp|avif|ico|woff2?|lock)$|(^|\/)(package-lock\.json|pnpm-lock\.yaml|LICENSE|CHANGELOG[^/]*|\.gitignore|\.editorconfig)$/i;

export const kindOf = (file) => (TEST_FILE.test(file) ? 'test' : SILENT.test(file) ? 'silent' : 'source');

export function parseHunks(diff) {
  const hunks = [];
  let hunk = null;
  for (const line of diff.split('\n')) {
    const m = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (m) {
      hunk = { newStart: Number(m[3]), newCount: m[4] === undefined ? 1 : Number(m[4]), old: [] };
      hunks.push(hunk);
    } else if (hunk && line.startsWith('-')) hunk.old.push(line.slice(1));
  }
  return hunks;
}

export function without(text, hunk) {
  const lines = text.split('\n');
  const at = hunk.newCount === 0 ? hunk.newStart : hunk.newStart - 1;
  lines.splice(at, hunk.newCount, ...hunk.old);
  return lines.join('\n');
}

const isBlank = (c) => c !== undefined && /\s/.test(c);

export function trivialLine(line) {
  let at = 0;
  while (at < line.length && isBlank(line[at])) at += 1;
  let end = line.length;
  while (end > at && isBlank(line[end - 1])) end -= 1;
  const body = line.slice(at, end);
  if (/[\n\r\u2028\u2029]/.test(body)) return false;
  if (body === '') return true;
  if (body.startsWith('//') || body.startsWith('*') || body.startsWith('/*')) return true;
  if (body.startsWith('#') && body[1] !== '[') return true;
  if (!body.startsWith('<!--')) return false;
  for (let k = 4; k + 3 <= body.length; k += 1) {
    if (body[k] === '-' && body[k + 1] === '-' && body[k + 2] === '>') return k + 3 === body.length;
  }
  return false;
}

export const trivial = (lines) => lines.every(trivialLine);

const UNPARSABLE = /SyntaxError|ParseError|Parse error|Unexpected token|IndentationError|error TS1\d{3}\b/;

export function failureKind(output) {
  if (/AssertionError|assert(ion)? .*fail|expected|toBe|toEqual|not equal|Failed asserting|FAILED .*assert|✕|--- FAIL/i.test(output)) return 'assertion';
  if (/Cannot find module|ERR_MODULE_NOT_FOUND|does not provide an export|ModuleNotFoundError|ImportError|cannot import name|is not exported|SyntaxError|undefined: |cannot find symbol|Class ".*" not found/i.test(output)) return 'load';
  return 'other';
}

const git = (repo, args, extra = {}) => runSync('git', ['-C', repo, ...args], { encoding: 'utf8', project: repo, maxBuffer: 256 * 1024 * 1024, ...extra });
function need(result, what) {
  if (result.error || result.status !== 0) throw new Error(`${what}: ${(result.stderr || result.error?.message || 'git failed').trim().split('\n')[0]}`);
  return result.stdout;
}

export function baseOf(repo, given) {
  if (given) return need(git(repo, ['rev-parse', '--verify', '--quiet', ...revArgs([`${given}^{commit}`], { command: 'rev-parse' })]), `unknown revision ${given}`).trim().split('\n').pop();
  const head = need(git(repo, ['rev-parse', 'HEAD']), 'the repository has no commit').trim();
  for (const ref of ['origin/develop', 'develop', 'origin/main', 'main', 'origin/master', 'master']) {
    const r = git(repo, ['merge-base', 'HEAD', ref]);
    if (r.status === 0 && r.stdout.trim() !== head) return r.stdout.trim();
  }
  return head;
}

export function changed(repo, base) {
  const out = [];
  const parts = need(git(repo, ['diff', '--name-status', '--no-renames', '-z', base, '--']), 'cannot diff').split('\0').filter(Boolean);
  for (let i = 0; i + 1 < parts.length; i += 2) out.push({ status: parts[i][0], file: parts[i + 1] });
  for (const file of need(git(repo, ['ls-files', '--others', '--exclude-standard', '-z']), 'cannot list new files').split('\0').filter(Boolean)) out.push({ status: 'A', file });
  return out.map((c) => ({ ...c, kind: kindOf(c.file) }));
}

export function placeIn(copy, file) {
  const target = path.resolve(copy, file);
  let dir = path.dirname(target);
  while (!lstatSync(dir, { throwIfNoEntry: false })) dir = path.dirname(dir);
  const real = path.relative(realpathSync.native(copy), realpathSync.native(dir));
  const leaves = real === '..' || real.startsWith(`..${path.sep}`) || path.isAbsolute(real);
  if (leaves || lstatSync(target, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error(`${file} leads out of the temporary copy through a link; nothing was written there`);
  return target;
}

const link = (target, at) => symlinkSync(target, at, process.platform === 'win32' ? 'junction' : 'dir');

function linkPackages(from, to, repo, copy, bring) {
  mkdirSync(to, { recursive: true });
  for (const e of readdirSync(from, { withFileTypes: true })) {
    const source = path.join(from, e.name);
    const target = path.join(to, e.name);
    if (e.name.startsWith('@') && e.isDirectory()) linkPackages(source, target, repo, copy, bring);
    else if (e.isDirectory()) {
      if (!CACHE.test(e.name)) bring(source, target);
    }
    else if (e.isSymbolicLink()) {
      let real;
      try {
        real = realpathSync.native(source);
      } catch {
        continue;
      }
      const inside = path.relative(repo, real);
      const own = !inside.startsWith('..') && !path.isAbsolute(inside) && !inside.split(path.sep).includes('node_modules');
      if (lstatSync(real).isDirectory()) link(own ? path.join(copy, inside) : real, target);
    } else if (e.isFile()) copyFileSync(source, target);
  }
}

function makeCopy(repo, extra, touched) {
  const copy = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'prove-tests-')));
  try {
    fillCopy(copy, repo, extra, touched);
    return copy;
  } catch (error) {
    rmSync(copy, { recursive: true, force: true });
    throw error;
  }
}

function fillCopy(copy, repo, extra, touched) {
  const bring = (from, to) => {
    const inside = `${path.relative(repo, from).split(path.sep).join('/')}/`;
    if (touched.some((f) => f.startsWith(inside))) cpSync(from, to, { recursive: true, verbatimSymlinks: true });
    else link(from, to);
  };
  const files = need(git(repo, ['ls-files', '--cached', '--others', '--exclude-standard', '-z']), 'cannot list the files').split('\0').filter(Boolean);
  const dirs = new Set(['']);
  for (const file of [...files, ...extra]) {
    const from = path.join(repo, file);
    const to = path.join(copy, file);
    for (let d = path.dirname(file); d !== '.'; d = path.dirname(d)) dirs.add(d);
    let stat;
    try {
      stat = lstatSync(from);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    mkdirSync(path.dirname(to), { recursive: true });
    copyFileSync(from, to);
  }
  for (const d of dirs)
    for (const name of LINKED) {
      const from = path.join(repo, d, name);
      const to = path.join(copy, d, name);
      if (!existsSync(from) || existsSync(to) || !existsSync(path.dirname(to))) continue;
      if (name === 'node_modules') linkPackages(from, to, repo, copy, bring);
      else bring(from, to);
    }
}

export function prove({ repo, base: given, command, each = false, max = 12, extra = [], log = () => {} }) {
  const root = realpathSync.native(need(git(repo, ['rev-parse', '--show-toplevel']), 'not a git repository').trim());
  const base = baseOf(root, given);
  const files = changed(root, base);
  const source = files.filter((f) => f.kind === 'source');
  const tests = files.filter((f) => f.kind === 'test' && f.status !== 'D');
  const result = { base: base.slice(0, 12), source: source.map((f) => f.file), tests: tests.map((f) => f.file), verdict: 'inconclusive', reason: '', hunks: [] };
  if (!source.length) return { ...result, reason: 'no source file changed, so there is no change to take out' };
  const copy = makeCopy(root, extra, source.map((f) => f.file));
  const env = { ...process.env, CI: '1' };
  delete env.NODE_TEST_CONTEXT;
  const run = () => {
    const r = runSync(command[0], command.slice(1), { cwd: copy, encoding: 'utf8', timeout: TIMEOUT, maxBuffer: 64 * 1024 * 1024, env });
    if (r.error && r.status === null) throw new Error(`cannot run ${command[0]}: ${r.error.message}`);
    return { ok: r.status === 0, output: `${r.stdout}\n${r.stderr}` };
  };
  const put = (file, content) => {
    const target = placeIn(copy, file);
    if (content === null) rmSync(target, { force: true });
    else {
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
  };
  try {
    const now = new Map(source.map((f) => [f.file, existsSync(placeIn(copy, f.file)) ? readFileSync(placeIn(copy, f.file)) : null]));
    const green = run();
    log(`with the change      ${green.ok ? 'pass' : 'FAIL'}`);
    if (!green.ok) return { ...result, reason: 'the tests fail with the change in place; fix them first, or name an ignored file they need with --with', output: tail(green.output) };
    for (const f of source) {
      const before = f.status === 'A' ? null : need(git(root, ['show', `${base}:${f.file}`], { encoding: 'buffer' }), `cannot read ${f.file} of ${base}`);
      put(f.file, before);
    }
    const red = run();
    log(`without the change   ${red.ok ? 'PASS' : 'fail'}`);
    if (red.ok) return { ...result, verdict: 'not proved', reason: 'the tests pass without the change, so they do not check it' };
    const kind = failureKind(red.output);
    result.failure = kind;
    result.verdict = 'proved';
    result.reason =
      kind === 'load'
        ? 'red without the change, but only because a file, an export or a name is missing; use --each to see whether the behaviour is checked'
        : 'red without the change';
    result.output = tail(red.output);
    if (!each) return result;
    for (const [file, content] of now) put(file, content);
    for (const f of source.filter((x) => x.status !== 'D' && now.get(x.file))) {
      const text = now.get(f.file).toString('utf8');
      if (text.includes('\0')) continue;
      const diff = f.status === 'A' ? '' : need(git(root, ['diff', '-U0', '--no-color', '--no-ext-diff', '--no-renames', base, '--', f.file]), 'cannot diff');
      for (const h of parseHunks(diff)) {
        const added = text.split('\n').slice(h.newStart - 1, h.newStart - 1 + h.newCount);
        if (trivial(added) && trivial(h.old)) continue;
        const where = `${f.file}:${h.newStart}${h.newCount > 1 ? `-${h.newStart + h.newCount - 1}` : ''}`;
        if (result.hunks.filter((x) => x.noticed !== null || x.broken).length >= max) {
          result.hunks.push({ where, noticed: null });
          continue;
        }
        put(f.file, without(text, h));
        const r = run();
        put(f.file, now.get(f.file));
        const broken = !r.ok && UNPARSABLE.test(r.output);
        result.hunks.push({ where, noticed: broken ? null : !r.ok, ...(broken ? { broken } : {}) });
        log(`without ${where}   ${broken ? 'does not parse alone' : r.ok ? 'PASS (no test notices it)' : 'fail (noticed)'}`);
      }
    }
    return result;
  } finally {
    rmSync(copy, { recursive: true, force: true });
  }
}

const tail = (text) =>
  text
    .split('\n')
    .filter((l) => /fail|error|expected|received|assert|✕|not ok/i.test(l))
    .slice(0, 6)
    .map((l) => l.trim().slice(0, 200));

function main(argv) {
  const cut = argv.indexOf('--');
  const own = cut === -1 ? argv : argv.slice(0, cut);
  const command = cut === -1 ? [] : argv.slice(cut + 1);
  const o = { repo: process.cwd(), extra: [] };
  for (let i = 0; i < own.length; i++) {
    const a = own[i];
    const value = () => {
      const v = own[++i];
      if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`);
      return v;
    };
    try {
      if (a === '--help' || a === '-h') {
        process.stdout.write(`${USAGE}\n`);
        return 0;
      }
      if (a === '--each') o.each = true;
      else if (a === '--json') o.json = true;
      else if (a === '--base') o.base = value();
      else if (a === '--project') o.repo = path.resolve(value());
      else if (a === '--with') {
        const v = path.normalize(value());
        if (path.isAbsolute(v) || v.startsWith('..')) throw new Error('--with takes a path inside the repository');
        o.extra.push(v);
      } else if (a === '--max') {
        o.max = Number(value());
        if (!Number.isInteger(o.max) || o.max < 1) throw new Error('--max takes a whole number above 0');
      } else throw new Error(`unknown option ${a}`);
    } catch (error) {
      process.stderr.write(`${error.message}\n${USAGE}\n`);
      return 2;
    }
  }
  if (!command.length) {
    process.stderr.write(`the test command is missing after --\n${USAGE}\n`);
    return 2;
  }
  let r;
  try {
    r = prove({ ...o, command, log: o.json ? undefined : (line) => process.stdout.write(`${line}\n`) });
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 3;
  }
  const missed = r.hunks.filter((h) => h.noticed === false);
  if (o.json) process.stdout.write(`${JSON.stringify(r, null, 2)}\n`);
  else {
    process.stdout.write(`${r.verdict}: ${r.reason}\n`);
    for (const line of r.output || []) process.stdout.write(`  ${line}\n`);
    if (o.each && r.hunks.length) {
      const run = r.hunks.filter((h) => h.noticed !== null).length;
      const broken = r.hunks.filter((h) => h.broken).length;
      const left = r.hunks.length - run - broken;
      process.stdout.write(`hunks: ${run - missed.length} of ${run} noticed by a test${broken ? `, ${broken} cannot be taken out alone` : ''}${left ? `, ${left} not run (--max)` : ''}\n`);
      for (const h of missed) process.stdout.write(`  no test notices ${h.where}\n`);
    }
  }
  return r.verdict === 'inconclusive' ? 3 : r.verdict === 'proved' && !missed.length ? 0 : 1;
}

const isMain = () => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
