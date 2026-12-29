#!/usr/bin/env node
/*
 * Mechanical half of the plan-step skill. It reads the work package template live from section 23.6 of the plan's
 * agents.md (headings and their order), scaffolds a steps/<id>.md in that exact shape, appends tasks with stable ids
 * (the next free number, never a renumbering) and checks a step file for the headings in order and well-formed tasks.
 * No template text is stored here; the plan is the source of truth. The plan's own linter stays authoritative:
 * run node .tools/plan-check.mjs in the plan's repository after writing.
 * Usage: node plan-step.mjs template <id> "<name>" [--out <file>] | add-task <file> <plan|build|review|mech> "<title>"
 *        | check <file> | ids <file>      options: --plan <dir> (default: .docs/plan or skriblyCore/.docs/plan)
 */
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MODELS = ['plan', 'build', 'review', 'mech'];
export const FILL = '[[fill]]';
const ID_RE = /^([FW]\d+(?:-[AB])?)$/;
const TASK_RE = /^- \[[ x]\] ([FW]\d+(?:-[AB])?)-T(\d{2,3}) \[(\w+)\] (.*)$/;

export function findPlan(explicit, cwd = process.cwd()) {
  const candidates = explicit ? [explicit] : [path.join(cwd, '.docs/plan'), path.join(cwd, 'skriblyCore/.docs/plan'), path.join(cwd, '../skriblyCore/.docs/plan')];
  const hit = candidates.map((c) => path.resolve(c)).find((c) => existsSync(path.join(c, 'agents.md')));
  if (!hit) throw new Error('no plan folder with agents.md found; pass --plan <dir>');
  return hit;
}

export function readTemplate(plan) {
  const text = readFileSync(path.join(plan, 'agents.md'), 'utf8');
  const start = text.search(/^#{2,4} 23\.6\b/m);
  if (start < 0) throw new Error('agents.md has no section 23.6');
  const block = text.slice(start).match(/```[^\n]*\n([\s\S]*?)\n```/);
  if (!block) throw new Error('section 23.6 has no template block');
  const lines = block[1].split('\n');
  const headings = lines.filter((l) => /^## /.test(l)).map((l) => l.replace(/^## /, '').replace(/\s{2,}.*$/, '').trim());
  const hint = (h) => (lines.find((l) => l.startsWith(`## ${h}`)) || '').replace(/^## .*?\s{2,}/, '').trim();
  const header = (lines.find((l) => /^Status, /.test(l)) || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!headings.length) throw new Error('section 23.6 template has no ## headings');
  return { headings, hint, header };
}

export function scaffold(plan, id, name) {
  if (!ID_RE.test(id)) throw new Error(`id "${id}" must look like F6, W3-A`);
  const { headings, header } = readTemplate(plan);
  const fields = header.map((h) => `${h}: ${FILL}`).join('. ');
  const body = headings.map((h) => `## ${h}\n\n${h === 'Tasks' ? `- [ ] ${id}-T01 [build] **${FILL}.**\n  Files: ${FILL}.\n  Do: ${FILL}.\n  Check: ${FILL} command and expected result.` : h === 'Owner actions' ? 'None.' : FILL}\n`);
  return `# ${id}: ${name}\n\n${fields}.\n\n${body.join('\n')}`;
}

export function parseTasks(text) {
  const out = [];
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    const m = line.match(TASK_RE);
    if (!m) return;
    let j = i + 1;
    const block = [];
    while (j < lines.length && (/^\s+\S/.test(lines[j]) || lines[j] === '') && !TASK_RE.test(lines[j]) && !/^## /.test(lines[j])) block.push(lines[j++]);
    out.push({ id: `${m[1]}-T${m[2]}`, step: m[1], number: Number(m[2]), model: m[3], title: m[4], line: i + 1, block: block.join('\n') });
  });
  return out;
}

export function stepHeadings(text) {
  const found = [];
  for (const line of text.split(/[\n\r\u2028\u2029]/)) {
    if (!line.startsWith('## ') || /[\r\u2028\u2029]/.test(line)) continue;
    const at = 3;
    if (at >= line.length) continue;
    let end = line.length;
    while (end > at && /\s/.test(line[end - 1])) end -= 1;
    found.push(end > at ? line.slice(at, end) : line[at]);
  }
  return found;
}

export function hasHeaderLine(text) {
  const order = ['Track: ', 'Needs: ', 'Repositories: ', 'Decisions used: '];
  for (const line of text.split(/[\n\r\u2028\u2029]/)) {
    if (!line.startsWith('Status: ')) continue;
    let at = 'Status: '.length;
    let ok = true;
    for (const label of order) {
      const found = line.indexOf(label, at);
      if (found < 0) { ok = false; break; }
      at = found + label.length;
    }
    if (ok) return true;
  }
  return false;
}

export function check(text, plan, fileId) {
  const errors = [];
  const { headings } = readTemplate(plan);
  const found = stepHeadings(text);
  let at = -1;
  for (const h of headings) {
    const idx = found.indexOf(h);
    if (idx < 0) errors.push(`missing heading "## ${h}"`);
    else if (idx < at) errors.push(`heading "## ${h}" is out of order`);
    else at = idx;
  }
  const title = text.match(/^# ([FW]\d+(?:-[AB])?): .+$/m);
  if (!title) errors.push('first heading must be "# <id>: <name>"');
  else if (fileId && title[1] !== fileId) errors.push(`heading id ${title[1]} differs from the file name ${fileId}`);
  if (!hasHeaderLine(text)) errors.push('missing the header line (Status, Track, Needs, Repositories, Decisions used)');
  if (text.includes(FILL)) errors.push(`placeholder ${FILL} left in the file`);
  const tasks = parseTasks(text);
  const seen = new Set();
  for (const t of tasks) {
    if (title && t.step !== title[1]) errors.push(`${t.id} (line ${t.line}): task id prefix is not ${title[1]}`);
    if (seen.has(t.id)) errors.push(`${t.id} (line ${t.line}): duplicate id`);
    seen.add(t.id);
    if (!MODELS.includes(t.model)) errors.push(`${t.id}: model [${t.model}] is not one of ${MODELS.join(', ')}`);
    if (!/(^|\n)\s*Check:/.test(`\n${t.title}\n${t.block}`)) errors.push(`${t.id}: no "Check:" line (a check is a command with a clear pass or fail)`);
    if (t.model !== 'mech' && !/Do:|\*\*.+\*\*\s+\S/.test(`${t.title}\n${t.block}`)) errors.push(`${t.id}: no "Do:" line`);
  }
  if (!tasks.length) errors.push('no tasks');
  return errors;
}

export function addTask(text, model, title) {
  if (!MODELS.includes(model)) throw new Error(`model must be one of ${MODELS.join(', ')}`);
  const tasks = parseTasks(text);
  if (!tasks.length) throw new Error('file has no task to take the id prefix from');
  const step = tasks[0].step;
  const next = Math.max(...tasks.map((t) => t.number)) + 1;
  const id = `${step}-T${String(next).padStart(2, '0')}`;
  const entry = `- [ ] ${id} [${model}] **${title.replace(/\.$/, '')}.**\n  Files: ${FILL}.\n  Do: ${FILL}.\n  Check: ${FILL} command and expected result.\n`;
  const at = text.search(/^## Owner actions/m);
  if (at < 0) throw new Error('file has no "## Owner actions" heading to insert before');
  return { id, text: `${text.slice(0, at).replace(/\n*$/, '\n')}${entry}\n${text.slice(at)}` };
}

function main(argv) {
  const opt = {};
  const args = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--plan' || argv[i] === '--out') opt[argv[i].slice(2)] = argv[++i];
    else args.push(argv[i]);
  }
  const [cmd, ...rest] = args;
  try {
    const plan = findPlan(opt.plan);
    if (cmd === 'template' && rest.length >= 2) {
      const text = scaffold(plan, rest[0], rest.slice(1).join(' '));
      if (opt.out) {
        if (existsSync(opt.out)) throw new Error(`${opt.out} exists; a step file is never overwritten (edit it, or add-task)`);
        writeFileSync(opt.out, text);
        console.log(opt.out);
      } else process.stdout.write(text);
    } else if (cmd === 'add-task' && rest.length >= 3) {
      const r = addTask(readFileSync(rest[0], 'utf8'), rest[1], rest.slice(2).join(' '));
      writeFileSync(rest[0], r.text);
      console.log(r.id);
    } else if (cmd === 'check' && rest[0]) {
      const errors = check(readFileSync(rest[0], 'utf8'), plan, path.basename(rest[0], '.md'));
      for (const e of errors) console.error(`${rest[0]}: ${e}`);
      if (errors.length) process.exit(1);
      console.log(`ok: ${rest[0]} has the 23.6 shape (now run node .tools/plan-check.mjs)`);
    } else if (cmd === 'ids' && rest[0]) {
      for (const t of parseTasks(readFileSync(rest[0], 'utf8'))) console.log(`${t.id} [${t.model}] ${t.title.replace(/\*\*/g, '')}`);
    } else {
      console.error('usage: plan-step.mjs template <id> "<name>" [--out <file>] | add-task <file> <model> "<title>" | check <file> | ids <file>  [--plan <dir>]');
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
