#!/usr/bin/env node
/*
 * Mechanical half of the run-step skill. It reads the step protocol live from section 23.3 of the plan's agents.md,
 * lists the tasks of a steps/<id>.md with their state, names the next open task, builds and validates the short
 * branch name (<type>/<slug>, lowercase) and guards the branch rule: work starts from develop, never on main, and
 * main only receives develop after the audit. It never edits a step file, never commits and never merges; the agent
 * does that with git. No protocol text is stored here; the plan is the source of truth. `tidy` is the check before a
 * step is reported as done: it prints the rule "Finished work leaves the TODO" live from rules.md, then lists every
 * hand-written TODO, plan or roadmap file that is not in .docs/archive/, every untracked file and every scratch,
 * backup or notes file, and reminds the agent to bring the docs and CHANGELOG.md up to date. It changes nothing.
 * Usage: node run-step.mjs protocol | tasks <file> | next <file> | branch <type> <slug> | guard [--repo <dir>]
 *        | finish <type> <slug> | tidy [--repo <dir>] [--date YYYY-MM-DD]
 *        options: --plan <dir> (default: .docs/plan or skriblyCore/.docs/plan)
 */
import { runSync } from './launch.mjs';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TYPES = ['feat', 'fix', 'docs', 'chore', 'refactor', 'test', 'style'];
const TASK_RE = /^- \[([ x])\] ([FW]\d+(?:-[AB])?-T\d{2,3}) \[(\w+)\] (.*)$/;

export function findPlan(explicit, cwd = process.cwd()) {
  const candidates = explicit ? [explicit] : [path.join(cwd, '.docs/plan'), path.join(cwd, 'skriblyCore/.docs/plan'), path.join(cwd, '../skriblyCore/.docs/plan')];
  const hit = candidates.map((c) => path.resolve(c)).find((c) => existsSync(path.join(c, 'agents.md')));
  if (!hit) throw new Error('no plan folder with agents.md found; pass --plan <dir>');
  return hit;
}

export function readProtocol(plan) {
  const text = readFileSync(path.join(plan, 'agents.md'), 'utf8');
  const start = text.search(/^#{2,4} 23\.3\b/m);
  if (start < 0) throw new Error('agents.md has no section 23.3');
  const rest = text.slice(start).split('\n').slice(1);
  const end = rest.findIndex((l) => /^#{2,4} /.test(l));
  const items = (end < 0 ? rest : rest.slice(0, end)).filter((l) => /^\d+\. /.test(l));
  if (!items.length) throw new Error('section 23.3 has no numbered steps');
  return items;
}

export function parseTasks(text) {
  const out = [];
  text.split('\n').forEach((line, i) => {
    const m = line.match(TASK_RE);
    if (m) out.push({ done: m[1] === 'x', id: m[2], model: m[3], title: m[4].replace(/\*\*/g, ''), line: i + 1 });
  });
  return out;
}

export function nextTask(text) {
  return parseTasks(text).find((t) => !t.done) || null;
}

export function branchName(type, slug) {
  if (!TYPES.includes(type)) throw new Error(`type must be one of ${TYPES.join(', ')}`);
  const clean = String(slug).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (!clean) throw new Error('slug is empty after cleaning');
  if (clean.length > 40) throw new Error(`slug "${clean}" is longer than 40 characters; a branch is short`);
  return `${type}/${clean}`;
}

export function readRule(plan, title = 'Finished work leaves the TODO') {
  const lines = readFileSync(path.join(plan, 'rules.md'), 'utf8').split(/\r?\n/);
  const at = lines.findIndex((l) => l.startsWith(`- **${title}`));
  if (at < 0) return null;
  const body = [lines[at]];
  for (let i = at + 1; i < lines.length && lines[i] && !/^(- |#)/.test(lines[i]); i++) body.push(lines[i]);
  return body.join('\n').replace(/^- /, '');
}

const LIST_EXT = /\.(md|mdx|markdown|txt)$|^[^.]*$/i;
const LIST_NAME = /(^|[^a-z])(todos?|roadmaps?|plans?)([^a-z]|$)/i;
const ALLOWED_LIST = /(^|\/)\.docs\/(TODO\.md$|plan\/|archive\/)/;
const SCRATCH_NAME = /^(scratch|notes?|tmp|temp|draft)([^a-z].*)?$/i;
const SCRATCH_SUFFIX = /\.(bak|orig|rej|tmp|swp|swo)$|\.bak-[\w-]+$|~$/i;

export function staleLists(files) {
  return files.filter((f) => {
    const base = f.split('/').pop();
    if (!LIST_EXT.test(base) || !LIST_NAME.test(base.replace(/\.[^.]*$/, ''))) return false;
    if (ALLOWED_LIST.test(f)) return false;
    const inDocs = f.match(/^(.*\/)?\.docs\/(.*)$/);
    return !inDocs || !inDocs[2].includes('/');
  });
}

export function scratchFiles(files) {
  return files.filter((f) => {
    if (/(^|\/)\.docs\/archive\//.test(f)) return false;
    const base = f.split('/').pop();
    return SCRATCH_SUFFIX.test(base) || (LIST_EXT.test(base) && SCRATCH_NAME.test(base));
  });
}

function gitList(repo, ...args) {
  const r = runSync('git', ['-C', repo, ...args, '-z'], { encoding: 'utf8', project: repo });
  if (r.status !== 0) throw new Error(`${repo} is not a git repository`);
  return (r.stdout || '').split('\0').filter(Boolean);
}

function localDay(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function tidy(repo, date = localDay()) {
  const untracked = gitList(repo, 'ls-files', '--others', '--exclude-standard');
  const all = [...new Set([...gitList(repo, 'ls-files'), ...untracked])].sort();
  const out = [];
  const lists = staleLists(all);
  for (const f of lists) out.push({ name: 'finished list outside the archive', status: 'FAIL', detail: `${f}: if this step made it obsolete, git mv ${f} .docs/archive/${date}-${f.split('/').pop()}` });
  if (!lists.length) out.push({ name: 'finished list outside the archive', status: 'pass', detail: '' });
  const scratch = scratchFiles(all);
  out.push({ name: 'scratch, backup or notes files', status: scratch.length ? 'FAIL' : 'pass', detail: scratch.length ? `${scratch.join(', ')}: remove them, or rename and commit on purpose` : '' });
  const loose = untracked.filter((f) => !scratch.includes(f) && !lists.includes(f));
  out.push({ name: 'untracked files', status: loose.length ? 'FAIL' : 'pass', detail: loose.length ? `${loose.join(', ')}: remove each, or git add it by name and commit on purpose` : '' });
  out.push({ name: 'docs and CHANGELOG.md', status: 'manual', detail: 'run the docs-sync check, and update the docs and CHANGELOG.md for what a user can see in this same merge' });
  return out;
}

function git(repo, ...args) {
  const r = runSync('git', ['-C', repo, ...args], { encoding: 'utf8', project: repo });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}

export function guard(repo) {
  const problems = [];
  const head = git(repo, 'rev-parse', '--abbrev-ref', 'HEAD');
  if (!head.ok) return [`${repo} is not a git repository`];
  if (head.out === 'main' || head.out === 'master') problems.push(`${head.out} is checked out: never commit on it; git checkout develop`);
  if (!git(repo, 'rev-parse', '--verify', '--quiet', 'refs/heads/develop').ok) problems.push('no local develop branch; work starts from develop');
  const status = git(repo, 'status', '--porcelain');
  if (!status.ok) problems.push('git status failed, so the working tree cannot be called clean');
  else if (status.out) problems.push('the working tree is not clean; finish or stash the other work first');
  return problems;
}

export function finishCommands(type, slug) {
  const b = branchName(type, slug);
  const words = b.slice(type.length + 1).replace(/-/g, ' ');
  return [`git checkout develop`, `git merge --no-ff ${b} -m "merge: ${words} into develop"`, `git push origin develop`, `git branch -d ${b}`];
}

function main(argv) {
  const opt = {};
  const args = [];
  for (let i = 0; i < argv.length; i++) {
    if (['--plan', '--repo', '--date'].includes(argv[i])) opt[argv[i].slice(2)] = argv[++i];
    else args.push(argv[i]);
  }
  const [cmd, ...rest] = args;
  try {
    if (cmd === 'protocol') {
      console.log(readProtocol(findPlan(opt.plan)).join('\n'));
    } else if (cmd === 'tasks' && rest[0]) {
      for (const t of parseTasks(readFileSync(rest[0], 'utf8'))) console.log(`${t.done ? '[x]' : '[ ]'} ${t.id} [${t.model}] ${t.title}`);
    } else if (cmd === 'next' && rest[0]) {
      const t = nextTask(readFileSync(rest[0], 'utf8'));
      if (!t) { console.log('none: every task is ticked; run Verification, then the audit'); } else console.log(`${t.id} [${t.model}] ${t.title}`);
    } else if (cmd === 'branch' && rest.length >= 2) {
      console.log(branchName(rest[0], rest.slice(1).join(' ')));
    } else if (cmd === 'guard') {
      const problems = guard(path.resolve(opt.repo || '.'));
      for (const p of problems) console.error(`blocked: ${p}`);
      if (problems.length) process.exit(1);
      console.log('ok: not on main, develop exists, tree clean');
    } else if (cmd === 'tidy') {
      let rule = null;
      try { rule = readRule(findPlan(opt.plan, opt.repo ? path.resolve(opt.repo) : process.cwd())); } catch { rule = null; }
      console.log(rule || 'rule "Finished work leaves the TODO": plan not found or without it; pass --plan <dir>');
      const results = tidy(path.resolve(opt.repo || '.'), opt.date);
      for (const r of results) console.log(`${r.status.padEnd(6)} ${r.name}${r.detail ? `: ${r.detail}` : ''}`);
      if (results.some((r) => r.status === 'FAIL')) process.exit(1);
    } else if (cmd === 'finish' && rest.length >= 2) {
      console.log(finishCommands(rest[0], rest.slice(1).join(' ')).join('\n'));
    } else {
      console.error('usage: run-step.mjs protocol | tasks <file> | next <file> | branch <type> <slug> | guard [--repo <dir>] | finish <type> <slug> | tidy [--repo <dir>] [--date YYYY-MM-DD]  [--plan <dir>]');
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
