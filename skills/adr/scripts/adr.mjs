#!/usr/bin/env node
/*
 * Mechanical half of the adr skill: numbers and writes an ADR in MADR 4.0.0 with the four Skribly fields
 * (Confidence, Reopen when, Exit plan, Confirmation), keeps the index of the ADR folder, refuses to edit an
 * accepted ADR and supersedes it with a link instead.
 * The folder (default .docs/adr in the current repository) is the source of truth: template.md and README.md
 * there win; the built-in template below is used only when the folder has none. Nothing is copied from elsewhere.
 * Usage: node adr.mjs new "<title>" | supersede <number> "<title>" | guard <file> | check [file...] | index
 *        options: --dir <folder> (default .docs/adr), --date YYYY-MM-DD, --json
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIELDS = ['Confidence', 'Reopen when', 'Exit plan', 'Confirmation'];
export const STATUSES = ['proposed', 'accepted', 'rejected', 'deprecated', 'superseded'];
export const LOCKED = ['accepted', 'superseded', 'deprecated', 'rejected'];
const MARK_START = '<!-- adr-index:start -->';
const MARK_END = '<!-- adr-index:end -->';
const FILE_RE = /^(\d{4})-([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/;

export const BUILTIN_TEMPLATE = `---
status: proposed
date: {{date}}
decision-makers: TODO
---

# {{title}}

## Context and Problem Statement

TODO: the situation and the question, in two or three sentences.

## Considered Options

* TODO: option one
* TODO: option two

## Decision Outcome

Chosen option: "TODO", because TODO.

### Consequences

* Good, because TODO
* Bad, because TODO

### Confidence

TODO: high, medium or low, and why in one sentence.

### Reopen when

TODO: the observable trigger that would make us look at this again.

### Exit plan

TODO: the steps to replace this choice, and what stays untouched.

### Confirmation

TODO: the fitness function (a named check, test or CI job) that confirms the decision is still true.

## More Information

TODO: links, sources, related ADRs.
`;

export const slugify = (title) => title.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/ł/g, 'l').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

export function listAdrs(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).map((f) => ({ f, m: f.match(FILE_RE) })).filter((x) => x.m)
    .map(({ f, m }) => ({ file: f, number: Number(m[1]), slug: m[2], path: path.join(dir, f) }))
    .sort((a, b) => a.number - b.number);
}

export function adrHeading(line) {
  if (/[\r\u2028\u2029]/.test(line)) return null;
  const at = line.startsWith('### ') ? 4 : line.startsWith('## ') ? 3 : -1;
  if (at < 0 || at >= line.length) return null;
  let end = line.length;
  while (end > at && /\s/.test(line[end - 1])) end -= 1;
  return end > at ? line.slice(at, end) : line[at];
}

export function parseAdr(raw) {
  const text = raw.replace(/\r\n?/g, '\n');
  const fm = text.match(/^---\n([\s\S]*?)\n---\n/);
  const meta = {};
  if (fm) for (const line of fm[1].split('\n')) { const k = line.match(/^([\w-]+):\s*(.*)$/); if (k) meta[k[1]] = k[2].trim(); }
  const body = fm ? text.slice(fm[0].length) : text;
  const title = (body.match(/^# (.+)$/m) || [])[1] || '';
  const sections = {};
  let current = null;
  for (const line of body.split('\n')) {
    const heading = adrHeading(line);
    if (heading !== null) { current = heading; sections[current] = []; } else if (current) sections[current].push(line);
  }
  for (const k of Object.keys(sections)) sections[k] = sections[k].join('\n').trim();
  return { meta, title, sections };
}

export const statusOf = (text) => (parseAdr(text).meta.status || '').replace(/^["']/, '').toLowerCase().split(/[\s(]/)[0];

export function problems(text) {
  const { meta, title, sections } = parseAdr(text);
  const out = [];
  if (!title) out.push('no "# Title" heading');
  if (!meta.status) out.push('front matter has no status');
  else if (!STATUSES.includes(statusOf(text))) out.push(`status "${meta.status}" is not one of ${STATUSES.join(', ')}`);
  for (const h of ['Context and Problem Statement', 'Considered Options', 'Decision Outcome']) if (!(h in sections)) out.push(`missing section "${h}"`);
  for (const f of FIELDS) if (!(f in sections)) out.push(`missing section "${f}"`);
  const final = LOCKED.includes(statusOf(text));
  if (final) {
    for (const f of FIELDS) if (f in sections && (!sections[f] || /\bTODO\b/.test(sections[f]))) out.push(`section "${f}" is empty or still TODO`);
    if (/\bTODO\b/.test(text)) out.push('TODO left in a decided ADR');
  }
  if ('Confidence' in sections && sections.Confidence && !/\bTODO\b/.test(sections.Confidence) && !/^(high|medium|low)\b/i.test(sections.Confidence)) out.push('Confidence must start with high, medium or low');
  if ('Confirmation' in sections && sections.Confirmation && !/\bTODO\b/.test(sections.Confirmation) && !/\bfitness\b|\btest\b|\bcheck\b|\bCI\b/i.test(sections.Confirmation)) out.push('Confirmation must name its fitness function (a check, test or CI job)');
  return out;
}

const template = (dir) => (existsSync(path.join(dir, 'template.md')) ? readFileSync(path.join(dir, 'template.md'), 'utf8') : BUILTIN_TEMPLATE);
const today = () => {
  const d = new Date();
  const pad2 = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
};
const pad = (n) => String(n).padStart(4, '0');
const esc = (s) => s.replace(/\|/g, '\\|');

function withoutFinalNewlines(text) {
  let end = text.length;
  while (end > 0 && text[end - 1] === '\n') end -= 1;
  return text.slice(0, end);
}

export function reindex(dir) {
  const rows = listAdrs(dir).map((a) => {
    const p = parseAdr(readFileSync(a.path, 'utf8'));
    return `| [${pad(a.number)}](${a.file}) | ${esc(p.title)} | ${esc(p.meta.status || '')} | ${p.meta.date || ''} |`;
  });
  const table = [MARK_START, '| Number | Title | Status | Date |', '| --- | --- | --- | --- |', ...rows, MARK_END].join('\n');
  const file = path.join(dir, 'README.md');
  let text = existsSync(file) ? readFileSync(file, 'utf8') : '# Architecture decision records\n\nMADR 4.0.0. An accepted ADR is never edited; it is superseded with a link.\n\n';
  if (text.includes(MARK_START) && text.includes(MARK_END)) text = text.replace(new RegExp(`${MARK_START}[\\s\\S]*?${MARK_END}`), () => table);
  else if (/^\|.*\|\s*\n\|\s*:?-{3,}/m.test(text)) throw new Error(`${file} already has an index table without the markers; add ${MARK_START} before it and ${MARK_END} after it, then run again`);
  else text = `${withoutFinalNewlines(text)}\n\n${table}\n`;
  writeFileSync(file, text);
  return file;
}

export function create(dir, title, { date = today(), extra = '' } = {}) {
  const slug = slugify(title);
  if (!slug) throw new Error('title gives an empty slug');
  const all = listAdrs(dir);
  if (all.some((a) => a.slug === slug)) throw new Error(`an ADR with the slug "${slug}" exists: ${all.find((a) => a.slug === slug).file}`);
  const number = (all.at(-1)?.number ?? 0) + 1;
  let text = template(dir).replace(/\{\{date\}\}/g, date).replace(/\{\{title\}\}/g, title);
  text = text.replace(/^status:.*$/m, 'status: proposed').replace(/^date:.*$/m, `date: ${date}`);
  if (extra) text = /## More Information\n\n/.test(text) ? text.replace(/(## More Information\n\n)[\s\S]*$/, (_, h) => `${h}${extra}\n`) : `${withoutFinalNewlines(text)}\n\n## More Information\n\n${extra}\n`;
  mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${pad(number)}-${slug}.md`);
  writeFileSync(file, text);
  reindex(dir);
  return file;
}

export function supersede(dir, number, title, opts = {}) {
  const old = listAdrs(dir).find((a) => a.number === Number(number));
  if (!old) throw new Error(`no ADR number ${number} in ${dir}`);
  const oldText = readFileSync(old.path, 'utf8');
  if (statusOf(oldText) !== 'accepted') throw new Error(`ADR ${pad(old.number)} is "${statusOf(oldText)}", only an accepted one is superseded (a proposed one is edited)`);
  const file = create(dir, title, { ...opts, extra: `Supersedes [ADR-${pad(old.number)}](${old.file}).` });
  const created = path.basename(file);
  const n = created.slice(0, 4);
  writeFileSync(old.path, oldText.replace(/^status:.*$/m, `status: superseded by [ADR-${n}](${created})`));
  reindex(dir);
  return { file, old: old.path };
}

export function linkProblems(dir) {
  const all = listAdrs(dir);
  const out = {};
  for (const a of all) {
    const m = (parseAdr(readFileSync(a.path, 'utf8')).meta.status || '').match(/superseded by \[ADR-(\d+)\]/i);
    if (!m) continue;
    const target = all.find((x) => x.number === Number(m[1]));
    const msg = !target ? `status points to ADR-${m[1]}, which does not exist`
      : !new RegExp(`Supersedes \\[ADR-${pad(a.number)}\\]`).test(readFileSync(target.path, 'utf8')) ? `ADR-${pad(a.number)} is superseded by this ADR but it has no "Supersedes [ADR-${pad(a.number)}]" link` : '';
    if (msg) (out[(target || a).file] ||= []).push(msg);
  }
  return out;
}

export function guard(file) {
  const status = statusOf(readFileSync(file, 'utf8'));
  return LOCKED.includes(status) ? `${file} is ${status}: do not edit it, run "supersede" to write a new ADR that links to it` : '';
}

function main(argv) {
  const opt = {};
  const args = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--json') opt.json = true;
    else if (argv[i] === '--dir' || argv[i] === '--date') opt[argv[i].slice(2)] = argv[++i];
    else args.push(argv[i]);
  }
  const dir = path.resolve(opt.dir || '.docs/adr');
  const [cmd, ...rest] = args;
  const say = (s) => console.log(s);
  const rel = (p) => path.relative(process.cwd(), p).split(path.sep).join('/');
  try {
    if (cmd === 'new' && rest[0]) say(rel(create(dir, rest.join(' '), { date: opt.date })));
    else if (cmd === 'supersede' && rest.length >= 2) {
      const r = supersede(dir, rest[0], rest.slice(1).join(' '), { date: opt.date });
      say(`${rel(r.file)} (status of ${rel(r.old)} set to superseded)`);
    } else if (cmd === 'guard' && rest[0]) {
      const msg = guard(rest[0]);
      if (msg) { console.error(msg); process.exit(1); }
      say('ok: editable');
    } else if (cmd === 'check') {
      const files = rest.length ? rest : listAdrs(dir).map((a) => a.path);
      let bad = 0;
      const links = linkProblems(dir);
      for (const f of files) for (const p of [...problems(readFileSync(f, 'utf8')), ...(links[path.basename(f)] || [])]) { bad++; console.error(`${rel(f)}: ${p}`); }
      if (bad) process.exit(1);
      say(`ok: ${files.length} ADR(s) valid`);
    } else if (cmd === 'index') say(rel(reindex(dir)));
    else { console.error('usage: adr.mjs new "<title>" | supersede <number> "<title>" | guard <file> | check [file...] | index  [--dir <folder>] [--date YYYY-MM-DD]'); process.exit(2); }
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exit(1);
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
