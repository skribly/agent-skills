#!/usr/bin/env node
/*
 * The mechanical part of the report skill: `draft <task-id>` reads SPEC.md (or TASK.md) of the task, takes the
 * title from its first heading and one table row per acceptance criterion (`- [ ]` or `- [x]` lines under
 * "Acceptance criteria"), and prints the report in the skill's shape with `?` where the agent fills in the place, the
 * check and the result from the diff and the checks it ran. It ends with the changed files against the base (git,
 * three-dot diff, plus uncommitted and untracked files), so the agent cites them without reading the whole diff.
 * The task folder is `.skribly/tasks/<id>/`, or the `.tasks/<id>/` an older version made (task-paths.mjs). In TASK.md the
 * text of the issue stands as a quote; its headings and check boxes count like those of a spec.
 * `--write` saves the draft as REPORT.md in that folder and refuses to replace one unless `--force`. A task id is
 * letters, digits, dots, dashes and underscores only; a spec title that already starts with the id is kept as it is.
 * Usage: node report.mjs draft <task-id> [--base <ref>] [--write [--force]] [--project <dir>]
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { revArgs, runSync } from './launch.mjs';
import { taskFolder } from './task-paths.mjs';

const TASK_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;

const isTerm = (c) => c === '\n' || c === '\r' || c === '\u2028' || c === '\u2029';
const isBlank = (c) => c !== undefined && /\s/.test(c);

export function criterion(line) {
  let s = line;
  if (s.endsWith('\r\n')) s = s.slice(0, -2);
  else if (s.length && isTerm(s[s.length - 1])) s = s.slice(0, -1);
  let at = 0;
  while (at < s.length && isBlank(s[at])) at += 1;
  if (s[at] !== '-') return null;
  at += 1;
  const dash = at;
  while (at < s.length && isBlank(s[at])) at += 1;
  if (at === dash || s[at] !== '[') return null;
  const mark = s[at + 1];
  if (!(mark === ' ' || mark === 'x' || mark === 'X') || s[at + 2] !== ']') return null;
  at += 3;
  const gap = at;
  while (at < s.length && isBlank(s[at])) at += 1;
  if (at === gap) return null;
  if (at >= s.length) return at - gap >= 2 && !isTerm(s[s.length - 1]) ? { mark, text: s[s.length - 1] } : null;
  for (let i = at; i < s.length; i++) if (isTerm(s[i])) return null;
  let end = s.length;
  while (end > at && isBlank(s[end - 1])) end -= 1;
  return { mark, text: s.slice(at, end) };
}

export function readSpec(text) {
  const lines = String(text).split(/\r?\n/);
  const title = (lines.find((l) => /^#\s+\S/.test(l)) ?? '').replace(/^#\s+/, '').replace(/^(\S+) — /, '$1: ').trim();
  const criteria = [];
  let inCriteria = false;
  for (const line of lines.map((l) => l.replace(/^> ?/, ''))) {
    if (/^##\s+/.test(line)) inCriteria = /^##\s+acceptance criteria\s*$/i.test(line);
    else if (inCriteria) {
      const m = criterion(line);
      if (m && !/^<.*>$/.test(m.text)) criteria.push({ text: m.text, ticked: m.mark !== ' ' });
    }
  }
  return { title, criteria };
}

const cell = (text) => String(text).replace(/\|/g, '\\|');

export function draftReport(id, spec) {
  const rows = spec.criteria.length ? spec.criteria.map((c) => `| ${cell(c.text)} | ? | ? | ${c.ticked ? 'pass?' : '?'} |`) : ['| ? | ? | ? | ? |'];
  return [
    spec.title.startsWith(`${id}:`) ? `# ${spec.title}` : `# ${id}: ${spec.title || '?'}`,
    '## Delivered',
    '| Requirement | Where | Checked by | Result |',
    '|---|---|---|---|',
    ...rows,
    '## Not delivered',
    '- none, or <requirement> - <why, and what it needs>',
    '## Risks and follow-ups',
    '- <risk> - <who or what it affects>',
    '## How to try it',
    '<two or three steps a person can follow>',
    ''
  ].join('\n');
}

function changed(root, base) {
  const git = (args) => {
    const r = runSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
    if (r.error || r.status !== 0) throw new Error(`git ${args[0]} failed: ${String(r.stderr || r.error?.message || '').trim().split('\n')[0]}`);
    return String(r.stdout).split('\n').filter(Boolean);
  };
  const files = new Set();
  if (base) for (const f of git(['diff', '--name-only', ...revArgs([`${base}...HEAD`]), '--'])) files.add(f);
  const hasHead = runSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: root, stdio: 'ignore' }).status === 0;
  if (hasHead) for (const f of git(['diff', '--name-only', 'HEAD', '--'])) files.add(f);
  for (const f of git(['ls-files', '--others', '--exclude-standard'])) files.add(f);
  return [...files].sort();
}

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--write' || a === '--force') opts[a.slice(2)] = true;
    else if (a.startsWith('--')) opts[a.slice(2)] = argv[++i];
    else opts._.push(a);
  }
  return opts;
}

export function main(argv, { cwd = process.cwd() } = {}) {
  const [command, ...rest] = argv;
  const opts = parseArgs(rest);
  const id = opts._[0];
  if (command !== 'draft' || !id) {
    console.error('usage: report.mjs draft <task-id> [--base <ref>] [--write [--force]] [--project <dir>]');
    return 2;
  }
  try {
    if (!TASK_ID.test(id)) throw new Error(`"${id}" is not a task id (letters, digits, . - _)`);
    const root = path.resolve(cwd, opts.project ?? '.');
    const { dir, rel } = taskFolder(root, id);
    const source = ['SPEC.md', 'TASK.md'].map((f) => path.join(dir, f)).find((f) => existsSync(f));
    const spec = source ? readSpec(readFileSync(source, 'utf8')) : { title: '', criteria: [] };
    const report = draftReport(id, spec);
    let files = [];
    try {
      files = changed(root, opts.base);
    } catch (error) {
      console.error(`note: ${error.message}; no changed files listed`);
    }
    const tail = `${source ? `from ${rel}/${path.basename(source)}: ${spec.criteria.length} criteria` : `no ${rel}/SPEC.md or TASK.md: fill the requirements from the issue`}\nchanged (${files.length}): ${files.slice(0, 40).join(', ')}${files.length > 40 ? ', ...' : ''}`;
    if (opts.write) {
      const target = path.join(dir, 'REPORT.md');
      if (existsSync(target) && !opts.force) throw new Error(`${rel}/REPORT.md exists; add --force to replace it`);
      if (!existsSync(dir)) throw new Error(`${rel}/ does not exist`);
      writeFileSync(target, report);
      console.log(`wrote ${rel}/REPORT.md\n${tail}`);
    } else console.log(`${report}\n${tail}`);
    return 0;
  } catch (error) {
    console.error(error.message);
    return 1;
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
