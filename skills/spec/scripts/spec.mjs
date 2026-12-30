#!/usr/bin/env node
/*
 * Creates, checks and lists the specs of .tasks/specs/ (SPEC-<slug>.md, cut by the spec skill). new writes a spec from
 * templates/SPEC.md and the folder README when it is missing, and never overwrites a file. check reports a wrong
 * Status, a missing section, a phase without a Check line, and placeholders left in an approved spec; it also prints
 * hints that never fail it: a check nobody can run or see, a path under Touches that does not exist and is not marked
 * (?) or (new), a phase of more than eight steps, more than seven phases, nothing out of scope. list prints
 * each spec with its status and the phases whose steps are all ticked. status sets the Status line.
 * Usage: node spec.mjs new <slug> [--title <text>] [--plan <ref>] [--source <ref>] [--project <dir>]
 *        node spec.mjs check <file|slug> [--project <dir>]
 *        node spec.mjs list [--project <dir>]
 *        node spec.mjs status <slug> draft|approved|done|archived [--project <dir>]
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const SPECS_DIR = '.tasks/specs';
export const STATUSES = ['draft', 'approved', 'done', 'archived'];
export const SECTIONS = ['Goal', 'Scope', 'Touches', 'Contracts', 'Phases', 'Done when', 'Risks', 'Questions'];
const REQUIRED = ['Goal', 'Scope', 'Phases', 'Done when'];
const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_SLUG = 80;
const tooLong = (slug) => typeof slug === 'string' && slug.length > MAX_SLUG;
const longSlug = () => new Error(`the slug is longer than ${MAX_SLUG} characters`);
const VAGUE = /^(?:it |everything |all )?(?:works?|is ok|ok|is correct|looks good|tests? pass|done|tested|manual(?:ly)?|verified)(?: correctly| properly| as expected| fine)?\.?$/i;
const PLACEHOLDER = /<[a-z][^<>\n]*>/i;

export const specPath = (root, slug) => path.join(root, SPECS_DIR, `SPEC-${slug}.md`);

export function parseSpec(markdown) {
  const lines = markdown.split('\n');
  const field = (name) => (lines.find((l) => l.startsWith(`${name}:`)) || '').slice(name.length + 1).trim();
  const sections = lines.filter((l) => /^## /.test(l)).map((l) => l.slice(3).trim());
  const phases = [];
  let current = null;
  let inPhases = false;
  for (const line of lines) {
    if (/^## /.test(line)) { inPhases = line.slice(3).trim() === 'Phases'; current = null; continue; }
    if (!inPhases) continue;
    const head = line.match(/^### (.+)$/);
    if (head) { current = { name: head[1].trim(), steps: 0, done: 0, check: '' }; phases.push(current); continue; }
    if (!current) continue;
    const step = line.match(/^\s*- \[( |x|X)\] /);
    if (step) { current.steps++; if (step[1] !== ' ') current.done++; }
    if (line.startsWith('Check:')) current.check = line.slice(6).trim();
  }
  return { title: (lines.find((l) => l.startsWith('# ')) || '').slice(2).trim(), status: field('Status'), plan: field('Plan'), source: field('Source'), sections, phases };
}

export function checkSpec(markdown) {
  const spec = parseSpec(markdown);
  const problems = [];
  if (!STATUSES.includes(spec.status)) problems.push(`Status must be one of ${STATUSES.join(', ')} (found ${JSON.stringify(spec.status)})`);
  for (const name of REQUIRED) if (!spec.sections.includes(name)) problems.push(`missing section: ## ${name}`);
  if (spec.sections.includes('Phases') && !spec.phases.length) problems.push('## Phases has no ### Phase heading');
  for (const phase of spec.phases) {
    if (!phase.check) problems.push(`${phase.name}: no Check: line`);
    else if (PLACEHOLDER.test(phase.check)) problems.push(`${phase.name}: the Check: line is still a placeholder`);
    if (!phase.steps) problems.push(`${phase.name}: no step (- [ ] ...)`);
  }
  if (spec.status !== 'draft') {
    const left = markdown.split('\n').map((l, i) => [i + 1, l]).filter(([, l]) => PLACEHOLDER.test(l.replace(/`[^`]*`/g, '')));
    for (const [n, l] of left.slice(0, 5)) problems.push(`line ${n}: placeholder left in a ${spec.status} spec: ${l.trim().slice(0, 80)}`);
  }
  return { spec, problems };
}

const sectionLines = (markdown, name) => {
  const lines = markdown.split('\n');
  const from = lines.findIndex((l) => l.trim() === `## ${name}`);
  if (from < 0) return [];
  const to = lines.findIndex((l, i) => i > from && l.startsWith('## '));
  return lines.slice(from + 1, to < 0 ? undefined : to);
};

export function hintsOf(markdown, root) {
  const { phases } = parseSpec(markdown);
  const hints = [];
  for (const phase of phases) {
    if (VAGUE.test(phase.check.replace(/`/g, '').trim())) hints.push(`${phase.name}: ${JSON.stringify(phase.check)} names no command and nothing a person can see`);
    if (phase.steps > 8) hints.push(`${phase.name}: ${phase.steps} steps; two phases would each be checked sooner`);
  }
  if (phases.length > 7) hints.push(`${phases.length} phases: this is a plan (the plan skill), or some phases belong together`);
  const scope = sectionLines(markdown, 'Scope');
  if (scope.length && !scope.some((l) => /^- Out: *[^ <]/.test(l))) hints.push('Scope: nothing is out; name the nearest thing somebody would expect and will not get');
  for (const line of sectionLines(markdown, 'Touches')) {
    const file = line.slice(0, 1000).match(/^- `([^`<>*{}$ ]+)`/)?.[1];
    if (file && file.includes('/') && !/\((?:\?|new)\)/.test(line) && !existsSync(path.resolve(root, file))) hints.push(`Touches: ${file} does not exist; mark a new file (new) and a guess (?)`);
  }
  return hints;
}

export function newSpec(root, slug, { title, plan, source } = {}) {
  if (tooLong(slug)) throw longSlug();
  if (!SLUG.test(slug || '')) throw new Error('the slug is short English kebab-case, such as cart-discounts');
  const file = specPath(root, slug);
  if (existsSync(file)) throw new Error(`${path.relative(root, file)} exists; edit it instead`);
  mkdirSync(path.dirname(file), { recursive: true });
  const readme = path.join(root, SPECS_DIR, 'README.md');
  if (!existsSync(readme)) writeFileSync(readme, readFileSync(path.join(HERE, '..', 'templates', 'specs-README.md'), 'utf8'));
  let text = readFileSync(path.join(HERE, '..', 'templates', 'SPEC.md'), 'utf8').replace('# <title>', `# ${title || slug}`);
  if (plan) text = text.replace(/^Plan: .*$/m, `Plan: ${plan}`);
  if (source) text = text.replace(/^Source: .*$/m, `Source: ${source}`);
  writeFileSync(file, text);
  return file;
}

export function setStatus(root, slug, status) {
  if (tooLong(slug)) throw longSlug();
  if (!STATUSES.includes(status)) throw new Error(`status must be one of ${STATUSES.join(', ')}`);
  const file = specPath(root, slug);
  if (!existsSync(file)) throw new Error(`no ${path.relative(root, file)}`);
  const text = readFileSync(file, 'utf8');
  if (status === 'approved' || status === 'done') {
    const { problems } = checkSpec(text.replace(/^Status: .*$/m, `Status: ${status}`));
    if (problems.length) throw new Error(`not ${status}: ${problems.join('; ')}`);
  }
  writeFileSync(file, /^Status: .*$/m.test(text) ? text.replace(/^Status: .*$/m, `Status: ${status}`) : text.replace(/^(# .*\n)/, `$1\nStatus: ${status}\n`));
  return file;
}

export function listSpecs(root) {
  const dir = path.join(root, SPECS_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter((f) => /^SPEC-.+\.md$/.test(f)).sort().map((f) => {
    const spec = parseSpec(readFileSync(path.join(dir, f), 'utf8'));
    const done = spec.phases.filter((p) => p.steps && p.done === p.steps).length;
    return { file: f, title: spec.title, status: spec.status || '?', phases: spec.phases.length, done };
  });
}

function main(argv) {
  const [command, ...rest] = argv;
  const opts = { _: [] };
  for (let i = 0; i < rest.length; i++) {
    if (['--project', '--title', '--plan', '--source'].includes(rest[i])) opts[rest[i].slice(2)] = rest[++i];
    else opts._.push(rest[i]);
  }
  const root = path.resolve(opts.project || '.');
  try {
    if (command === 'new' && opts._.length === 1) {
      console.log(`wrote ${path.relative(root, newSpec(root, opts._[0], opts))}: fill it, then run check`);
      return 0;
    }
    if (command === 'check' && opts._.length === 1) {
      const arg = opts._[0];
      if (tooLong(arg)) throw longSlug();
      const file = SLUG.test(arg) ? specPath(root, arg) : path.resolve(root, arg);
      const text = readFileSync(file, 'utf8');
      const { spec, problems } = checkSpec(text);
      const hints = hintsOf(text, root).slice(0, 10);
      if (hints.length) console.log(hints.map((h) => `hint: ${h}`).join('\n'));
      if (problems.length) {
        console.log(`${problems.map((p) => `problem: ${p}`).join('\n')}\n${problems.length} problem(s) in ${path.relative(root, file)}`);
        return 1;
      }
      console.log(`ok: ${path.relative(root, file)} (${spec.status}, ${spec.phases.length} phase(s), each with a check)`);
      return 0;
    }
    if (command === 'list') {
      const specs = listSpecs(root);
      console.log(specs.length ? specs.map((s) => `${s.status.padEnd(8)} ${s.done}/${s.phases} phases  ${s.file}  ${s.title}`).join('\n') : `no specs in ${SPECS_DIR}`);
      return 0;
    }
    if (command === 'status' && opts._.length === 2) {
      console.log(`${path.relative(root, setStatus(root, opts._[0], opts._[1]))}: Status ${opts._[1]}`);
      return 0;
    }
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  console.error('usage: spec.mjs new <slug> [--title <text>] [--plan <ref>] [--source <ref>] | check <file|slug> | list | status <slug> <status> [--project <dir>]');
  return 2;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
