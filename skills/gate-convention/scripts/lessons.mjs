#!/usr/bin/env node
/*
 * Reads and appends confirmed project lessons in .skribly/lessons.md: one line each with the date, the skill that
 * learned it, the kind (command, convention or pitfall) and the text, grouped under scope headings: `## [All]` for
 * every change, `## [CI]` for pipeline files, `## [<folder, path or glob>]` for one module. Lines above the first
 * heading count as All. A heading that is not a valid scope (odd characters, more than 8 wildcards) is matched as a
 * literal path; globs are matched segment by segment without backtracking blow-up, never through a RegExp. for-diff
 * prints only the lessons whose scope matches the changed files (from git, or the files given). Refuses anything that looks like a secret, duplicates and multi-line text. Shared by several skills;
 * edit shared/scripts/lessons.mjs, never a copy.
 * Usage: node lessons.mjs list [--scope <scope>] [--project <dir>]
 *        node lessons.mjs add --source <skill> --kind command|convention|pitfall [--scope <scope>] "<lesson>" [--project <dir>]
 *        node lessons.mjs for-diff [--base <ref>] [file...] [--project <dir>]
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { revArgs, runSync } from './launch.mjs';

export const LESSONS_PATH = '.skribly/lessons.md';
export const KINDS = ['command', 'convention', 'pitfall'];
export const DEFAULT_SCOPE = 'All';
const MAX_WILDCARDS = 8;
const HEADER = '# Project lessons\n\nConfirmed lessons about this project, grouped by scope: `## [All]` for every change, `## [CI]` for pipeline files, `## [<folder or glob>]` for one module. Skills read the lessons for the files they change and add a line only after the user agrees. Never put secrets here.\n\n';
const LINE = /^- (\d{4}-\d{2}-\d{2}) · ([a-z0-9-]+) · (command|convention|pitfall) · (.+)$/;
const SCOPE_HEAD = /^##\s+\[([^\]\n]+)\]\s*$/;
const CI_FILES = [
  /^\.github\/workflows\//, /^\.gitlab-ci\.ya?ml$/, /^\.gitlab\/ci\//, /(^|\/)Jenkinsfile$/, /^\.circleci\//,
  /^azure-pipelines\.ya?ml$/, /^\.azure-pipelines\//, /^bitbucket-pipelines\.ya?ml$/, /^\.buildkite\//,
  /^\.woodpecker(\.ya?ml$|\/)/, /^\.drone\.ya?ml$/, /^\.forgejo\/workflows\//, /^\.gitea\/workflows\//, /^\.travis\.ya?ml$/
];

const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY/,
  /\b(AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\b(ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}/,
  /\bglpat-[A-Za-z0-9_-]{20,}/,
  /\bxox[abprs]-[A-Za-z0-9-]{10,}/,
  /\bsk-[A-Za-z0-9_-]{20,}/,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./,
  /\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key)\s*[:=]\s*\S+/i,
  /:\/\/[^/\s:@]+:[^/\s@]+@/
];

const randomLooking = (text) => (text.match(/[A-Za-z0-9+_=-]{32,}/g) || []).some((w) => /\d/.test(w) && /[a-z]/.test(w) && /[A-Z]/.test(w));

export function rejectReason(text) {
  if (!text || !text.trim()) return 'the lesson is empty';
  if (/[\r\n]/.test(text)) return 'a lesson is one line';
  if (text.length > 300) return 'a lesson is at most 300 characters';
  if (SECRETS.some((re) => re.test(text)) || randomLooking(text)) return 'it looks like it contains a secret (token, key, password or credentials in a URL); describe where the value lives instead';
  return null;
}

export function normaliseScope(scope) {
  const s = String(scope ?? '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  let end = s.length;
  while (end > 0 && s[end - 1] === '/') end -= 1;
  const result = s.slice(0, end);
  if (!result || result.toLowerCase() === 'all') return DEFAULT_SCOPE;
  if (result.toLowerCase() === 'ci') return 'CI';
  return result;
}

export function scopeProblem(scope) {
  const s = normaliseScope(scope);
  if (s.length > 80) return 'a scope is at most 80 characters';
  if (!/^[A-Za-z0-9._/*?-]+$/.test(s)) return 'a scope is All, CI, or a folder, path or glob made of letters, digits and . _ / * ? -';
  if (s.startsWith('/') || s.split('/').includes('..')) return 'a scope is a path inside the project';
  if (collapse(s).join('/').replace(/[^*?]/g, '').length > MAX_WILDCARDS) return `a scope has at most ${MAX_WILDCARDS} wildcards`;
  return null;
}

export function parseLessons(markdown) {
  let scope = DEFAULT_SCOPE;
  const out = [];
  for (const line of markdown.split('\n')) {
    const head = line.match(SCOPE_HEAD);
    if (head) { scope = normaliseScope(head[1]); continue; }
    const m = line.match(LINE);
    if (m) out.push({ date: m[1], source: m[2], kind: m[3], text: m[4], scope, ...(scopeProblem(scope) ? { literal: true } : {}) });
  }
  return out;
}

const collapse = (glob) => glob.split('/').filter((seg, i, all) => !(seg === '**' && all[i - 1] === '**')).map((seg) => (seg === '**' ? seg : seg.replace(/\*+/g, '*')));

function segmentMatch(pattern, text) {
  let p = 0;
  let t = 0;
  let star = -1;
  let mark = 0;
  while (t < text.length) {
    if (p < pattern.length && (pattern[p] === '?' || pattern[p] === text[t])) { p++; t++; }
    else if (p < pattern.length && pattern[p] === '*') { star = p++; mark = t; }
    else if (star >= 0) { p = star + 1; t = ++mark; }
    else return false;
  }
  while (pattern[p] === '*') p++;
  return p === pattern.length;
}

export function globMatch(glob, file) {
  const parts = file.split('/');
  let reach = parts.map(() => false).concat(false);
  reach[0] = true;
  for (const seg of collapse(glob)) {
    const next = reach.map(() => false);
    if (seg === '**') {
      let any = false;
      for (let j = 0; j <= parts.length; j++) next[j] = any = any || reach[j];
    } else {
      for (let j = 0; j < parts.length; j++) if (reach[j] && segmentMatch(seg, parts[j])) next[j + 1] = true;
    }
    reach = next;
  }
  return reach[parts.length];
}

export function scopeMatches(scope, file) {
  const s = normaliseScope(scope);
  const f = String(file).replace(/\\/g, '/').replace(/^\.\//, '');
  if (s === DEFAULT_SCOPE) return true;
  if (s === 'CI') return CI_FILES.some((re) => re.test(f));
  if (scopeProblem(s)) return f === s || f.startsWith(`${s}/`);
  if (/[*?]/.test(s)) return globMatch(s, s.includes('/') ? f : f.split('/').pop());
  if (s.includes('/')) return f === s || f.startsWith(`${s}/`);
  return f === s || f.split('/').slice(0, -1).includes(s);
}

export function lessonsForFiles(lessons, files) {
  if (!files.length) return [];
  return lessons.filter((l) => files.some((f) => scopeMatches(l.scope, f)));
}

const normalise = (s) => s.toLowerCase().replace(/[`*_.\s]+/g, ' ').trim();

function insertAt(lines, index, entry) {
  let at = index;
  while (at > 0 && lines[at - 1].trim() === '') at--;
  const before = at > 0 ? lines[at - 1] : '';
  const block = before && !LINE.test(before) && !SCOPE_HEAD.test(before) ? ['', entry] : [entry];
  lines.splice(at, 0, ...block);
}

function localDay(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function addLesson(root, { source, kind, text, scope = DEFAULT_SCOPE, date = localDay() }) {
  if (!/^[a-z0-9-]+$/.test(source || '')) throw new Error('--source must be the skill name, such as test-loop');
  if (!KINDS.includes(kind)) throw new Error(`--kind must be one of ${KINDS.join(', ')}`);
  const scopeReason = scopeProblem(scope);
  if (scopeReason) throw new Error(`--scope: ${scopeReason}`);
  const reason = rejectReason(text);
  if (reason) throw new Error(`not saved: ${reason}`);
  const target = normaliseScope(scope);
  const file = path.join(root, LESSONS_PATH);
  const current = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (parseLessons(current).some((l) => normalise(l.text) === normalise(text))) return { file, added: false };
  const lines = (current || HEADER).replace(/\n$/, '').split('\n');
  const entry = `- ${date} · ${source} · ${kind} · ${text.trim()}`;
  const heads = lines.map((line, i) => ({ i, m: line.match(SCOPE_HEAD) })).filter((h) => h.m);
  const own = heads.findIndex((h) => normaliseScope(h.m[1]) === target);
  if (own >= 0) insertAt(lines, own + 1 < heads.length ? heads[own + 1].i : lines.length, entry);
  else if (target === DEFAULT_SCOPE && heads.length) insertAt(lines, heads[0].i, entry);
  else if (target === DEFAULT_SCOPE) lines.push(entry);
  else {
    if (lines[lines.length - 1].trim() !== '') lines.push('');
    lines.push(`## [${target}]`, '', entry);
  }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${lines.join('\n')}\n`);
  return { file, added: true };
}

export function changedFiles(root, base) {
  const git = (args) => {
    const r = runSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
    if (r.error || r.status !== 0) throw new Error(`git ${args[0]} failed: ${String(r.stderr || r.error?.message || '').trim().split('\n')[0]}`);
    return String(r.stdout).split('\n').filter(Boolean);
  };
  const files = new Set();
  if (base) for (const f of git(['diff', '--name-only', ...revArgs([`${base}...HEAD`]), '--'])) files.add(f);
  for (const f of git(['diff', '--name-only', 'HEAD', '--'])) files.add(f);
  for (const f of git(['ls-files', '--others', '--exclude-standard'])) files.add(f);
  return [...files];
}

const show = (l) => `[${l.scope}] ${l.kind}: ${l.text} (${l.source}, ${l.date})`;

function main(argv) {
  const [command = 'list', ...rest] = argv;
  const opts = { _: [] };
  for (let i = 0; i < rest.length; i++) {
    if (['--project', '--source', '--kind', '--scope', '--base'].includes(rest[i])) opts[rest[i].slice(2)] = rest[++i];
    else opts._.push(rest[i]);
  }
  const root = path.resolve(opts.project || '.');
  const file = path.join(root, LESSONS_PATH);
  const all = () => (existsSync(file) ? parseLessons(readFileSync(file, 'utf8')) : []);
  if (command === 'list') {
    const lessons = all().filter((l) => opts.scope === undefined || l.scope === normaliseScope(opts.scope));
    console.log(lessons.length ? lessons.map(show).join('\n') : `no lessons yet (${LESSONS_PATH}${opts.scope ? `, scope ${normaliseScope(opts.scope)}` : ''})`);
    return 0;
  }
  if (command === 'add') {
    try {
      const r = addLesson(root, { source: opts.source, kind: opts.kind, scope: opts.scope, text: opts._.join(' ') });
      console.log(r.added ? `added to ${LESSONS_PATH} under [${normaliseScope(opts.scope)}]` : `already in ${LESSONS_PATH}`);
      return 0;
    } catch (error) {
      console.error(error.message);
      return 1;
    }
  }
  if (command === 'for-diff') {
    let files;
    try {
      files = opts._.length ? opts._ : changedFiles(root, opts.base);
    } catch (error) {
      console.error(error.message);
      return 1;
    }
    if (!files.length) {
      console.log('no changed files');
      return 0;
    }
    const lessons = lessonsForFiles(all(), files);
    console.log(lessons.length ? `${lessons.length} lesson(s) for ${files.length} changed file(s)\n${lessons.map(show).join('\n')}` : `no lessons for the ${files.length} changed file(s)`);
    return 0;
  }
  console.error('usage: lessons.mjs list [--scope <scope>] | add --source <skill> --kind command|convention|pitfall [--scope <scope>] "<lesson>" | for-diff [--base <ref>] [file...] [--project <dir>]');
  return 2;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
