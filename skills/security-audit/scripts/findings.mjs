#!/usr/bin/env node
/*
 * The findings file: one JSON file of fixed shape per skill run, `.skribly/findings/<skill>.json`, so a person, CI or
 * Skribly Agent (next to the diff) reads the same findings the agent printed, without parsing chat. `write` reads the
 * report from stdin and keeps the lines it knows: the review form `[high] src/a.ts:12  what is wrong  -> the fix`, the
 * audit table row `| high | src/a.ts:12 | issue | evidence | fix |`, and `Verdict: ...`; anything else is ignored.
 * Severities are critical, high, medium (med), low and info. A location must be a relative path inside the project
 * (no absolute path, no `..`), with an optional line. Shape, version 1: { version, skill, createdAt, base, verdict,
 * findings: [{ severity, file, line, message, fix }] } (line and fix may be null; schema/findings.schema.json).
 * Text that looks like a secret is replaced by `[redacted]`. `check` validates a file and prints one line. The folder
 * belongs to the person's working tree, never to a commit. A cloned project is not trusted: `write` refuses a
 * symbolic link (or junction, dangling ones too) anywhere on `.skribly/findings/<skill>.json`, checks that the real
 * folder stays inside the project, and writes a temporary file with the `wx` flag that it then renames into place. Shared by several skills; edit shared/scripts/findings.mjs,
 * never a copy.
 * Usage: node findings.mjs write --skill <name> [--base <ref>] [--project <dir>] < report.txt
 *        node findings.mjs check <file>
 */
import { lstatSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const FINDINGS_DIR = '.skribly/findings';
export const SEVERITIES = ['critical', 'high', 'medium', 'low', 'info'];
const ALIASES = { crit: 'critical', med: 'medium', moderate: 'medium', warn: 'low', warning: 'low' };
const SKILL = /^[a-z0-9][a-z0-9-]{0,63}$/;
const LIST_LINE = /^\s*\[([a-z]+)\]\s+(\S+)\s+(\S[\s\S]*)$/i;
const VERDICT = /^\s*verdict:\s*(\S[\s\S]*|\s)$/i;
const SECRET = /-----BEGIN [A-Z ]*PRIVATE KEY|\b(?:AKIA|ASIA)[A-Z0-9]{16}\b|\b(?:ghp|gho|ghu|ghs|ghr|github_pat)_[A-Za-z0-9_]{20,}|\bglpat-[A-Za-z0-9_-]{20,}|\bxox[abprs]-[A-Za-z0-9-]{10,}|\bsk-[A-Za-z0-9_-]{20,}|\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.\S*/g;
const MAX = { findings: 500, text: 500 };

function splitArrows(text) {
  const parts = [];
  let from = 0;
  let at = text.indexOf('->');
  while (at >= 0) {
    const before = text.slice(from, at);
    if (before.trimEnd().length < before.length && before.trimEnd().length > 0 && /^\s/.test(text.slice(at + 2, at + 3))) {
      parts.push(before.trimEnd());
      from = at + 2;
      while (from < text.length && /\s/.test(text[from])) from += 1;
      at = text.indexOf('->', from);
    } else {
      at = text.indexOf('->', at + 2);
    }
  }
  parts.push(text.slice(from));
  return parts;
}

function tableLine(raw) {
  const line = raw.trimEnd();
  const start = line.trimStart();
  if (!start.startsWith('|') || start.length < 2) return null;
  const cells = start.slice(1, -1).split('|');
  if (!start.endsWith('|') || (cells.length !== 4 && cells.length !== 5)) return null;
  const cell = cells.map((c) => c.trim());
  if (!/^[a-z]+$/i.test(cell[0]) || !cells[1] || !cells[2]) return null;
  return cells.length === 5 ? [raw, cell[0], cell[1], cell[2], cell[3], cell[4]] : [raw, cell[0], cell[1], cell[2], undefined, cell[3]];
}

const clean = (text) => String(text).replace(SECRET, '[redacted]').replace(/\s+/g, ' ').trim().slice(0, MAX.text);

export function severityOf(word) {
  const w = String(word).toLowerCase();
  const s = ALIASES[w] ?? w;
  return SEVERITIES.includes(s) ? s : null;
}

export function locationOf(text) {
  const m = /^`?([^`\s]+?)(?::(\d+))?(?::\d+)?`?$/.exec(String(text).trim());
  if (!m) return null;
  const file = m[1].replace(/\\/g, '/');
  if (path.isAbsolute(file) || /^[a-z]:\//i.test(file) || file.split('/').includes('..')) return null;
  return { file, line: m[2] ? Number(m[2]) : null };
}

export function parseReport(text) {
  const findings = [];
  let verdict = null;
  for (const raw of String(text).split(/\r?\n/)) {
    const v = VERDICT.exec(raw);
    if (v) {
      verdict = clean(v[1].trimEnd());
      continue;
    }
    const list = LIST_LINE.exec(raw);
    const table = list ? null : tableLine(raw);
    const severity = severityOf((list ?? table)?.[1] ?? '');
    if (!severity) continue;
    const where = locationOf(list ? list[2] : table[2]);
    if (!where) continue;
    let message;
    let fix = null;
    if (list) {
      const [what, ...rest] = splitArrows(list[3].trimEnd());
      message = what;
      if (rest.length) fix = rest.join(' -> ');
    } else {
      message = table[4] ? `${table[3]} (${table[4]})` : table[3];
      fix = table[5] || null;
    }
    if (!clean(message)) continue;
    findings.push({ severity, ...where, message: clean(message), fix: fix && clean(fix) ? clean(fix) : null });
    if (findings.length >= MAX.findings) break;
  }
  return { verdict, findings };
}

export function findingsFile({ skill, base = null, report, now = new Date() }) {
  if (!SKILL.test(String(skill ?? ''))) throw new Error('--skill needs a skill name such as review');
  const { verdict, findings } = parseReport(report);
  const rank = (f) => SEVERITIES.indexOf(f.severity);
  findings.sort((a, b) => rank(a) - rank(b));
  return { version: 1, skill, createdAt: now.toISOString(), base: base ? clean(base) : null, verdict, findings };
}

export function findingsProblems(data) {
  const out = [];
  if (!data || typeof data !== 'object' || Array.isArray(data)) return ['not a JSON object'];
  if (data.version !== 1) out.push('version must be 1');
  if (!SKILL.test(String(data.skill ?? ''))) out.push('skill must be a skill name');
  if (Number.isNaN(Date.parse(data.createdAt))) out.push('createdAt must be a date');
  for (const key of ['base', 'verdict']) if (data[key] !== null && typeof data[key] !== 'string') out.push(`${key} must be a string or null`);
  if (!Array.isArray(data.findings)) return [...out, 'findings must be a list'];
  data.findings.forEach((f, i) => {
    if (!SEVERITIES.includes(f?.severity)) out.push(`findings[${i}].severity must be one of ${SEVERITIES.join(', ')}`);
    if (!locationOf(f?.file ?? '')) out.push(`findings[${i}].file must be a relative path inside the project`);
    if (f?.line !== null && !(Number.isInteger(f?.line) && f.line > 0)) out.push(`findings[${i}].line must be a positive number or null`);
    if (typeof f?.message !== 'string' || !f.message) out.push(`findings[${i}].message must be text`);
    if (f?.fix !== null && typeof f?.fix !== 'string') out.push(`findings[${i}].fix must be text or null`);
  });
  return out;
}

export function summary(data) {
  const counts = SEVERITIES.map((s) => [s, data.findings.filter((f) => f.severity === s).length]).filter(([, n]) => n);
  const by = counts.map(([s, n]) => `${n} ${s}`).join(', ');
  return `${data.findings.length} finding(s)${by ? ` (${by})` : ''}${data.verdict ? `; verdict: ${data.verdict}` : ''}`;
}

const within = (root, target) => {
  const rel = path.relative(root, target);
  return rel !== '' && rel.split(path.sep)[0] !== '..' && !path.isAbsolute(rel);
};

function refuseLinks(base, rel) {
  let at = base;
  for (const part of rel.split('/')) {
    at = path.join(at, part);
    let stat = null;
    try {
      stat = lstatSync(at);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    if (stat?.isSymbolicLink()) throw new Error(`${path.relative(base, at).split(path.sep).join('/')} is a symbolic link; refused, nothing was written`);
  }
}

export function writeInside(root, rel, text) {
  const base = realpathSync(root);
  const file = path.join(base, rel);
  if (!within(base, file)) throw new Error(`${rel} is outside the project`);
  refuseLinks(base, rel);
  const dir = path.dirname(file);
  mkdirSync(dir, { recursive: true });
  refuseLinks(base, rel);
  if (!within(base, realpathSync(dir))) throw new Error(`${rel} does not stay inside the project; refused, nothing was written`);
  const temp = path.join(dir, `.${path.basename(file)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
  writeFileSync(temp, text, { flag: 'wx' });
  try {
    renameSync(temp, file);
  } catch (error) {
    rmSync(temp, { force: true });
    throw error;
  }
}

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) opts[a.slice(2)] = argv[i + 1] !== undefined && !argv[i + 1].startsWith('--') ? argv[++i] : true;
    else opts._.push(a);
  }
  return opts;
}

export function main(argv, { stdin = () => readFileSync(0, 'utf8'), cwd = process.cwd() } = {}) {
  const [command, ...rest] = argv;
  const opts = parseArgs(rest);
  try {
    if (command === 'write') {
      const data = findingsFile({ skill: opts.skill, base: typeof opts.base === 'string' ? opts.base : null, report: stdin() });
      const root = path.resolve(cwd, typeof opts.project === 'string' ? opts.project : '.');
      const rel = `${FINDINGS_DIR}/${data.skill}.json`;
      writeInside(root, rel, `${JSON.stringify(data, null, 2)}\n`);
      console.log(`wrote ${rel}: ${summary(data)}`);
      return 0;
    }
    if (command === 'check') {
      const file = opts._[0];
      if (!file) throw new Error('check needs a findings file');
      const data = JSON.parse(readFileSync(path.resolve(cwd, file), 'utf8'));
      const problems = findingsProblems(data);
      if (problems.length) {
        console.error(`${file}: ${problems.join('; ')}`);
        return 1;
      }
      console.log(`${file}: ok, ${summary(data)}`);
      return 0;
    }
  } catch (error) {
    console.error(error.message);
    return 1;
  }
  console.error('usage: findings.mjs write --skill <name> [--base <ref>] [--project <dir>] < report | check <file>');
  return 2;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
