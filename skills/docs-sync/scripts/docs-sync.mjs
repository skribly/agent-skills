#!/usr/bin/env node
/*
 * Mechanical half of the docs-sync skill. It reads the rule "Docs move with the code" live from the plan's rules.md
 * and checks a change against it: when the diff against the base branch (plus the working tree) touches something a
 * user can see, the Polish and English language files, the repository's .docs/, CHANGELOG.md and the matching docs
 * page must have changed in the same change, and each language-file pair must hold the same keys. The docs page of
 * docs.skribly.pl lives in another repository, so outside it that line is reported as manual. Read-only; it never
 * edits a file. The check also enforces the rule "Finished work leaves the TODO": it fails on a file named TODO,
 * ROADMAP or PLAN outside .docs/ (the generated .docs/TODO.md, .docs/plan/ and .docs/archive/ are allowed; inside
 * .docs/ only files beside TODO.md count), and on a .docs/TODO.md that still lists a step the plan marks as done.
 * Usage: node docs-sync.mjs rule | check [--base develop] [--repo <dir>] [--visible <regex>]      options: --plan <dir>
 *        (plan default: .docs/plan or skriblyCore/.docs/plan)
 */
import { revArgs, runSync } from './launch.mjs';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VISIBLE = /^(src|app|pages|components|public|cli|bin|skills|packages|apps)\//;
const TESTS = /(^|\/)(tests?|__tests__|e2e)\/|\.(test|spec)\.[a-z]+$/;
const LANG_DIR = /(^|\/)(locales?|i18n|lang|languages|messages|translations)\//i;
const LANG_FILE = /(^|[./_-])(pl|en)\.(json|ya?ml)$/i;
const LANG_DATA = /\.(json|ya?ml)$/i;
const DOCS_PAGE = /(^|\/)src\/content\/docs\//;

export function findPlan(explicit, cwd = process.cwd()) {
  const candidates = explicit ? [explicit] : [path.join(cwd, '.docs/plan'), path.join(cwd, 'skriblyCore/.docs/plan'), path.join(cwd, '../skriblyCore/.docs/plan')];
  const hit = candidates.map((c) => path.resolve(c)).find((c) => existsSync(path.join(c, 'rules.md')));
  if (!hit) throw new Error('no plan folder with rules.md found; pass --plan <dir>');
  return hit;
}

export function readRule(plan, title = 'Docs move with the code') {
  const lines = readFileSync(path.join(plan, 'rules.md'), 'utf8').split(/\r?\n/);
  const at = lines.findIndex((l) => l.startsWith(`- **${title}`));
  if (at < 0) {
    if (title !== 'Docs move with the code') return null;
    throw new Error('rules.md has no "Docs move with the code" rule');
  }
  const body = [lines[at]];
  for (let i = at + 1; i < lines.length && lines[i] && !/^(- |#)/.test(lines[i]); i++) body.push(lines[i]);
  return body.join('\n').replace(/^- /, '');
}

const LIST_EXT = /\.(md|mdx|markdown|txt)$|^[^.]*$/i;
const LIST_NAME = /(^|[^a-z])(todos?|roadmaps?|plans?)([^a-z]|$)/i;
const ALLOWED_LIST = /(^|\/)\.docs\/(TODO\.md$|plan\/|archive\/)/;
const TODO_HEADING = /^##\s+Steps and waves that touch this repository\s*$/;

export function staleLists(files) {
  return files.filter((f) => {
    const base = f.split('/').pop();
    if (!LIST_EXT.test(base) || !LIST_NAME.test(base.replace(/\.[^.]*$/, ''))) return false;
    if (ALLOWED_LIST.test(f)) return false;
    const inDocs = f.match(/^(.*\/)?\.docs\/(.*)$/);
    return !inDocs || !inDocs[2].includes('/');
  });
}

export function listedSteps(text) {
  const lines = text.split(/\r?\n/);
  const at = lines.findIndex((l) => TODO_HEADING.test(l));
  if (at < 0) return [];
  const ids = [];
  for (let i = at + 1; i < lines.length && !/^#{1,6} /.test(lines[i]); i++) {
    const m = lines[i].match(/^- ([A-Z]+\d+(?:-[A-Z])?)\b/);
    if (m) ids.push(m[1]);
  }
  return ids;
}

export function stepDone(plan, id) {
  const dir = path.join(plan, 'steps');
  const files = [id, `${id}-A`, `${id}-B`].map((n) => path.join(dir, `${n}.md`)).filter((f) => existsSync(f));
  const boxes = files.flatMap((f) => readFileSync(f, 'utf8').split(/\r?\n/).map((l) => l.match(/^\s*- \[([ x~])\] /)).filter(Boolean));
  return boxes.length > 0 && boxes.every((m) => m[1] === 'x');
}

export function hygiene(repo, plan) {
  const lsz = runSync('git', ['-C', repo, 'ls-files', '-z', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8', project: repo });
  if (lsz.status !== 0) throw new Error(`${repo} is not a git repository`);
  const files = [...new Set(lsz.stdout.split('\0').filter(Boolean))].sort();
  const out = [];
  const stale = staleLists(files);
  out.push({ name: 'no TODO, ROADMAP or PLAN file outside .docs/archive/', status: stale.length ? 'FAIL' : 'pass', detail: stale.length ? `${stale.join(', ')}: move each to .docs/archive/ with the date in its name (git mv)` : '' });
  const todo = path.join(repo, '.docs', 'TODO.md');
  if (!existsSync(todo)) out.push({ name: '.docs/TODO.md lists no finished step', status: 'n/a', detail: 'no .docs/TODO.md' });
  else if (!plan) out.push({ name: '.docs/TODO.md lists no finished step', status: 'manual', detail: 'plan not found; pass --plan <dir>' });
  else {
    const done = listedSteps(readFileSync(todo, 'utf8')).filter((id) => stepDone(plan, id));
    out.push({ name: '.docs/TODO.md lists no finished step', status: done.length ? 'FAIL' : 'pass', detail: done.length ? `${done.join(', ')} done in the plan: run the generator (sync-todos) so the step leaves the TODO and gets a dated line in .docs/archive/DONE.md` : '' });
  }
  return out;
}

export const isTest = (f) => TESTS.test(f);
export const isLang = (f) => LANG_FILE.test(f) || (LANG_DIR.test(f) && LANG_DATA.test(f) && /(^|[./_-])(pl|en)([./_-]|$)/i.test(f));
export const isVisible = (f, re = VISIBLE) => !isTest(f) && !/\.mdx?$/.test(f) && (re.test(f) || isLang(f));

export function flatten(value, prefix = '') {
  if (value === null || typeof value !== 'object') return [prefix];
  return Object.entries(value).flatMap(([k, v]) => flatten(v, prefix ? `${prefix}.${k}` : k));
}

export function parity(repo, files) {
  const problems = [];
  const seen = new Set();
  for (const f of files.filter((x) => x.endsWith('.json'))) {
    const m = f.match(/(^|[./_-])(pl|en)(?=[./_-]|$)/i) || f.match(/(^|\/)(pl|en)\//i);
    if (!m) continue;
    const other = f.replace(m[2], m[2].toLowerCase() === 'pl' ? 'en' : 'pl');
    const key = [f, other].sort().join('|');
    if (seen.has(key) || !existsSync(path.join(repo, f)) || !existsSync(path.join(repo, other))) continue;
    seen.add(key);
    try {
      const a = new Set(flatten(JSON.parse(readFileSync(path.join(repo, f), 'utf8'))));
      const b = new Set(flatten(JSON.parse(readFileSync(path.join(repo, other), 'utf8'))));
      const miss = [...a].filter((k) => !b.has(k)).map((k) => `${other} lacks ${k}`).concat([...b].filter((k) => !a.has(k)).map((k) => `${f} lacks ${k}`));
      if (miss.length) problems.push(`${f} and ${other}: ${miss.slice(0, 5).join('; ')}${miss.length > 5 ? ` (+${miss.length - 5})` : ''}`);
    } catch (error) { problems.push(`${f}: not valid JSON (${error.message})`); }
  }
  return problems;
}

function git(repo, ...args) {
  const r = runSync('git', ['-C', repo, ...args], { encoding: 'utf8', project: repo });
  return { ok: r.status === 0, out: (r.stdout || '').trim() };
}

export function changedFiles(repo, base) {
  const committed = git(repo, 'diff', '--name-only', ...revArgs([`${base}...HEAD`]), '--');
  if (!committed.ok) throw new Error(`cannot diff against ${base}; pass --base <branch>`);
  const run = runSync('git', ['-C', repo, 'status', '--porcelain', '-uall'], { encoding: 'utf8', project: repo });
  if (run.status !== 0) throw new Error('cannot read the working tree with git status');
  const status = run.stdout || '';
  const working = status.split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^.* -> /, ''));
  return [...new Set([...committed.out.split('\n').filter(Boolean), ...working])];
}

export function evaluate(repo, files, visibleRe = VISIBLE) {
  const visible = files.filter((f) => isVisible(f, visibleRe));
  if (!visible.length) return [{ name: 'user-visible change', status: 'n/a', detail: 'nothing a user can see changed' }];
  const out = [{ name: 'user-visible change', status: 'pass', detail: `${visible.length} file(s), e.g. ${visible[0]}` }];
  const langFiles = files.filter(isLang);
  const hasLang = git(repo, 'ls-files').out.split('\n').some(isLang);
  if (!hasLang) out.push({ name: 'language files', status: 'n/a', detail: 'the repository has none' });
  else {
    const pl = langFiles.some((f) => /(^|[./_-])pl([./_-]|$)/i.test(f));
    const en = langFiles.some((f) => /(^|[./_-])en([./_-]|$)/i.test(f));
    out.push({ name: 'language files (pl and en)', status: pl && en ? 'pass' : 'FAIL', detail: `changed: ${pl ? 'pl' : 'no pl'}, ${en ? 'en' : 'no en'}; both are updated in the same change` });
    const gaps = parity(repo, langFiles);
    out.push({ name: 'language keys match', status: gaps.length ? 'FAIL' : 'pass', detail: gaps.join(' | ') });
  }
  out.push({ name: '.docs/ updated', status: files.some((f) => /(^|\/)\.docs\//.test(f)) ? 'pass' : 'FAIL', detail: 'a user-visible change updates the repository .docs/' });
  out.push({ name: 'CHANGELOG.md updated', status: files.includes('CHANGELOG.md') ? 'pass' : 'FAIL', detail: 'add an entry under Unreleased' });
  const page = files.some((f) => DOCS_PAGE.test(f));
  out.push({ name: 'docs page', status: page ? 'pass' : 'manual', detail: 'the matching page of docs.skribly.pl (skriblyDocs, src/content/docs and its /pl/ twin) is changed in the same merge; confirm it' });
  return out;
}

function main(argv) {
  const opt = { base: 'develop' };
  const args = [];
  for (let i = 0; i < argv.length; i++) {
    if (['--plan', '--repo', '--base', '--visible'].includes(argv[i])) opt[argv[i].slice(2)] = argv[++i];
    else args.push(argv[i]);
  }
  try {
    if (args[0] === 'rule') {
      const plan = findPlan(opt.plan, opt.repo ? path.resolve(opt.repo) : process.cwd());
      console.log(readRule(plan));
      const finished = readRule(plan, 'Finished work leaves the TODO');
      if (finished) console.log(`\n${finished}`);
    } else if (args[0] === 'check') {
      const repo = path.resolve(opt.repo || '.');
      const results = evaluate(repo, changedFiles(repo, opt.base), opt.visible ? new RegExp(opt.visible) : VISIBLE);
      let plan = null;
      try { plan = findPlan(opt.plan, opt.repo ? path.resolve(opt.repo) : process.cwd()); } catch { plan = null; }
      results.push(...hygiene(repo, plan));
      for (const r of results) console.log(`${r.status.padEnd(6)} ${r.name}${r.status === 'pass' || !r.detail ? '' : `: ${r.detail}`}`);
      if (results.some((r) => r.status === 'FAIL')) process.exit(1);
    } else {
      console.error('usage: docs-sync.mjs rule | check [--base develop] [--repo <dir>] [--visible <regex>]  [--plan <dir>]');
      process.exit(2);
    }
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exit(1);
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
