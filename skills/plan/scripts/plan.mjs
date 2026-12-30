#!/usr/bin/env node
/*
 * Creates, checks and orders the plans of .tasks/plans/ (<slug>.md, written by the plan skill). new writes an empty
 * plan in the skill's shape and the folder README when it is missing, and never overwrites a file. check reports a
 * wrong Status, a missing line, a task without a check, a check nobody can run or see ("works correctly"), a task that
 * waits for one that comes later or does not exist, and a plan over 80 lines. order prints the tasks in waves: the
 * tasks of one wave wait for nothing in the same wave, so they may run side by side; next prints the first task that
 * is not done and whose earlier tasks are. A task line is `1. <slug> - <what it delivers> - check: <check>`, followed
 * by optional indented lines `After: 1, 2` (default: nothing), `Spec: <file>` and `Done: <commit or date>`.
 * Usage: node plan.mjs new <slug> [--title <text>] [--project <dir>]
 *        node plan.mjs check|order|next <slug|file> [--project <dir>]
 *        node plan.mjs list [--project <dir>]
 *        exit 0 fine, 1 problems or nothing left, 2 usage
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PLANS_DIR = '.tasks/plans';
export const STATUSES = ['draft', 'approved', 'done', 'archived'];
const FIELDS = ['Why', 'Out of scope', 'Risks', 'Done when'];
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const PLACEHOLDER = /<[a-z][^<>\n]*>/i;
const VAGUE = /^(?:it |everything |all )?(?:works?|is ok|ok|is correct|looks good|tests? pass|done|tested|manual(?:ly)?|verified)(?: correctly| properly| as expected| fine)?\.?$/i;
const MAX_LINES = 80;

export const planPath = (root, slug) => path.join(root, PLANS_DIR, `${slug}.md`);

export function parsePlan(markdown) {
  const lines = markdown.replace(/\n$/, '').split('\n');
  const field = (name) => (lines.find((l) => l.startsWith(`${name}:`)) || '').slice(name.length + 1).trim();
  const tasks = [];
  let inTasks = false;
  for (const line of lines) {
    if (line.startsWith('## ')) { inTasks = line.slice(3).trim() === 'Tasks'; continue; }
    if (!inTasks) continue;
    const head = line.match(/^(\d{1,3})\. (.*)$/);
    if (head) {
      const at = head[2].toLowerCase().lastIndexOf('check:');
      const body = at < 0 ? head[2] : head[2].slice(0, at);
      const dash = body.indexOf(' - ');
      const delivers = dash < 0 ? '' : body.slice(dash + 3).trim();
      tasks.push({ n: Number(head[1]), slug: (dash < 0 ? body : body.slice(0, dash)).trim(), delivers: delivers.endsWith('-') ? delivers.slice(0, -1).trim() : delivers, check: at < 0 ? '' : head[2].slice(at + 6).trim(), after: [], spec: '', done: '' });
      continue;
    }
    const extra = line.match(/^\s+(After|Spec|Done): ?(.*)$/);
    if (!extra || !tasks.length) continue;
    const task = tasks[tasks.length - 1];
    if (extra[1] === 'After') task.after = (extra[2].match(/\d{1,3}/g) || []).map(Number);
    else task[extra[1].toLowerCase()] = extra[2].trim();
  }
  return { title: (lines.find((l) => l.startsWith('# ')) || '').slice(2).trim(), status: field('Status'), fields: Object.fromEntries(FIELDS.map((f) => [f, field(f)])), tasks, lines: lines.length };
}

export function checkPlan(markdown) {
  const plan = parsePlan(markdown);
  const problems = [];
  if (!plan.title || PLACEHOLDER.test(plan.title)) problems.push('the title (# ...) must say the goal');
  if (!STATUSES.includes(plan.status)) problems.push(`Status must be one of ${STATUSES.join(', ')} (found ${JSON.stringify(plan.status)})`);
  for (const [name, value] of Object.entries(plan.fields)) {
    if (!value) problems.push(`missing line: ${name}:`);
    else if (PLACEHOLDER.test(value.replace(/`[^`]*`/g, ''))) problems.push(`${name}: is still a placeholder`);
  }
  if (!plan.tasks.length) problems.push('## Tasks has no numbered task');
  const numbers = plan.tasks.map((t) => t.n);
  plan.tasks.forEach((t, i) => {
    const where = `task ${t.n}`;
    if (t.n !== i + 1) problems.push(`${where}: tasks are numbered 1, 2, 3 in order (expected ${i + 1})`);
    if (!SLUG.test(t.slug)) problems.push(`${where}: starts with a short kebab-case slug (found ${JSON.stringify(t.slug.slice(0, 40))})`);
    if (!t.delivers) problems.push(`${where}: does not say what it delivers`);
    if (!t.check) problems.push(`${where}: no check:`);
    else if (PLACEHOLDER.test(t.check.replace(/`[^`]*`/g, ''))) problems.push(`${where}: the check is still a placeholder`);
    else if (VAGUE.test(t.check)) problems.push(`${where}: the check ${JSON.stringify(t.check)} names no command and nothing a person can see`);
    for (const n of t.after) {
      if (!numbers.includes(n)) problems.push(`${where}: waits for task ${n}, which does not exist`);
      else if (n >= t.n) problems.push(`${where}: waits for task ${n}, which comes later: reorder them`);
    }
  });
  const slugs = plan.tasks.map((t) => t.slug);
  for (const slug of new Set(slugs.filter((s, i) => slugs.indexOf(s) !== i))) problems.push(`two tasks are called ${slug}`);
  if (plan.lines > MAX_LINES) problems.push(`${plan.lines} lines (at most ${MAX_LINES}): move the detail of a task to its spec`);
  if (plan.status === 'done') for (const t of plan.tasks.filter((x) => !x.done)) problems.push(`task ${t.n}: the plan is done but the task has no Done: line`);
  return { plan, problems };
}

export function waves(tasks) {
  const level = new Map();
  for (const t of tasks) level.set(t.n, 1 + Math.max(0, ...t.after.map((n) => level.get(n) || 0)));
  const out = [];
  for (const t of tasks) (out[level.get(t.n) - 1] ||= []).push(t);
  return out;
}

export const nextTask = (tasks) => tasks.find((t) => !t.done && t.after.every((n) => tasks.find((x) => x.n === n)?.done)) || null;

export function newPlan(root, slug, title) {
  if (!SLUG.test(slug || '') || slug.length > 80) throw new Error('the slug is short English kebab-case, such as checkout-redesign');
  const file = planPath(root, slug);
  if (existsSync(file)) throw new Error(`${path.relative(root, file)} exists; edit it instead`);
  mkdirSync(path.dirname(file), { recursive: true });
  const readme = path.join(root, PLANS_DIR, 'README.md');
  if (!existsSync(readme)) writeFileSync(readme, readFileSync(path.join(HERE, '..', 'templates', 'plans-README.md'), 'utf8'));
  writeFileSync(file, `# ${title || '<goal in one line>'}

Status: draft
Why: <the problem it solves>
Out of scope: <what this plan will not do>
Risks: <what could break, with the fallback>

## Tasks

1. <slug> - <what it delivers> - check: <command or observable result>
2. <slug> - <what it delivers> - check: <command or observable result>
   After: 1

Done when: <the outcome a person can see>
`);
  return file;
}

function main(argv) {
  const [command, ...rest] = argv;
  const opts = { _: [] };
  for (let i = 0; i < rest.length; i++) {
    if (['--project', '--title'].includes(rest[i])) opts[rest[i].slice(2)] = rest[++i];
    else opts._.push(rest[i]);
  }
  const root = path.resolve(opts.project || '.');
  const [arg] = opts._;
  try {
    if (command === 'new' && opts._.length === 1) {
      console.log(`wrote ${path.relative(root, newPlan(root, arg, opts.title))}: fill it, then run check`);
      return 0;
    }
    if (command === 'list' && !opts._.length) {
      const dir = path.join(root, PLANS_DIR);
      const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'README.md').sort() : [];
      for (const f of files) {
        const p = parsePlan(readFileSync(path.join(dir, f), 'utf8'));
        console.log(`${(p.status || '?').padEnd(8)} ${p.tasks.filter((t) => t.done).length}/${p.tasks.length} tasks  ${f}  ${p.title}`);
      }
      if (!files.length) console.log(`no plans in ${PLANS_DIR}`);
      return 0;
    }
    if (['check', 'order', 'next'].includes(command) && opts._.length === 1) {
      const file = SLUG.test(arg) ? planPath(root, arg) : path.resolve(root, arg);
      const { plan, problems } = checkPlan(readFileSync(file, 'utf8'));
      const name = path.relative(root, file);
      if (problems.length) {
        console.log(`${problems.map((p) => `problem: ${p}`).join('\n')}\n${problems.length} problem(s) in ${name}`);
        return 1;
      }
      if (command === 'check') console.log(`ok: ${name} (${plan.status}, ${plan.tasks.length} task(s) in ${waves(plan.tasks).length} wave(s), each with a check)`);
      if (command === 'order') waves(plan.tasks).forEach((wave, i) => console.log(`wave ${i + 1}: ${wave.map((t) => `${t.n} ${t.slug}${t.done ? ' (done)' : ''}`).join(', ')}`));
      if (command === 'next') {
        const task = nextTask(plan.tasks);
        console.log(task ? `${task.n}. ${task.slug} - ${task.delivers}\ncheck: ${task.check}${task.spec ? `\nspec: ${task.spec}` : ''}` : `every task of ${name} is done`);
        return task ? 0 : 1;
      }
      return 0;
    }
  } catch (error) {
    console.error(`plan: ${error.message}`);
    return 1;
  }
  console.error('usage: plan.mjs new <slug> [--title <text>] | check|order|next <slug|file> | list [--project <dir>]');
  return 2;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
