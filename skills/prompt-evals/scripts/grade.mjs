#!/usr/bin/env node
/*
 * Grades the answers of a prompt, a model or an agent against a set of cases, without calling any model, and says
 * whether a difference between two versions is more than luck. Cases are JSON Lines: {"id", "input", "tags": [],
 * "expect": [checks]}; answers are JSON Lines: {"id", "output"} with one line per run, so the same id may come several
 * times. Checks: equals, contains, not_contains, one_of, regex (a string or [pattern, flags]), json (the answer
 * parses), json_path ({"path": "a.b[0]", "equals" | "contains" | "type": ...}), max_chars, number ({"value",
 * "tolerance"}). A case passes when every check of every run passes; a case that passes in some runs only is called
 * unstable. The pass rate comes with its 95 percent Wilson interval. --against compares two answer files case by case:
 * only the cases that flipped count, with the exact two-sided sign test. Checks for tone or quality are not here:
 * they need a judge, see reference/graders.md.
 * Patterns run in a thread of their own that is stopped after a second; the check then fails and says so.
 * Usage: node grade.mjs <cases.jsonl> <answers.jsonl> [--against <old answers.jsonl>] [--json]
 *        node grade.mjs check <cases.jsonl>
 *        exit 0 every case passed (or no case got worse), 1 otherwise, 2 usage or an unreadable file
 */
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

const Z = 1.959964;
const MAX_OUTPUT = 100000;
const CHECKS = ['equals', 'contains', 'not_contains', 'one_of', 'regex', 'json', 'json_path', 'max_chars', 'number'];
const REGEX_MS = 1000;
const START_MS = 15000;
const WORKER = `
const { parentPort, workerData } = require('node:worker_threads');
const state = new Int32Array(workerData);
const say = (n) => { Atomics.store(state, 0, n); Atomics.notify(state, 0); };
parentPort.on('message', ({ pattern, flags, text }) => {
  try { say(new RegExp(pattern, flags).test(text) ? 2 : 3); } catch { say(4); }
});
say(1);
`;
let helper = null;

export function readLines(text, name) {
  return text.split(/\r?\n/).flatMap((line, i) => {
    if (!line.trim()) return [];
    try { return [JSON.parse(line)]; } catch { throw new Error(`${name} line ${i + 1} is not JSON`); }
  });
}

export function caseProblems(cases) {
  const problems = [];
  const ids = new Set();
  const inputs = new Map();
  cases.forEach((c, i) => {
    const where = c?.id === undefined ? `case ${i + 1}` : `case ${c.id}`;
    if (c?.id === undefined) problems.push(`${where}: no id`);
    else if (ids.has(String(c.id))) problems.push(`${where}: the id is used twice`);
    ids.add(String(c?.id));
    if (c?.input === undefined) problems.push(`${where}: no input`);
    const key = JSON.stringify(c?.input);
    if (inputs.has(key)) problems.push(`${where}: the same input as case ${inputs.get(key)}`); else inputs.set(key, c?.id ?? i + 1);
    if (!Array.isArray(c?.expect) || !c.expect.length) return problems.push(`${where}: expect must be a list with at least one check`);
    for (const check of c.expect) {
      const kinds = Object.keys(check || {});
      if (kinds.length !== 1 || !CHECKS.includes(kinds[0])) problems.push(`${where}: a check has exactly one of ${CHECKS.join(', ')} (got ${kinds.join(', ') || 'nothing'})`);
      else if (kinds[0] === 'json_path') {
        const keys = Object.keys(check.json_path || {}).filter((k) => k !== 'path');
        if (typeof check.json_path?.path !== 'string' || keys.length > 1 || keys.some((k) => !['equals', 'contains', 'type'].includes(k))) problems.push(`${where}: json_path takes a path and at most one of equals, contains, type`);
      } else if (kinds[0] === 'regex') {
        const [pattern, flags] = [check.regex].flat();
        try { new RegExp(pattern, flags); } catch { problems.push(`${where}: the pattern ${JSON.stringify(pattern)} does not compile`); }
      }
    }
  });
  return problems;
}

const parseJson = (output) => JSON.parse(output.trim().replace(/^```(?:json)?\s?\n?/, '').replace(/\n?```$/, ''));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function pathOf(value, route) {
  let at = value;
  for (const key of route.match(/[^.[\]]+/g) || []) {
    if (at === null || typeof at !== 'object' || !Object.hasOwn(at, key)) return undefined;
    at = at[key];
  }
  return at;
}

function stopHelper() {
  helper?.worker.terminate();
  helper = null;
}

export function testPattern(pattern, flags, text, limit = REGEX_MS) {
  if (!helper) {
    const state = new Int32Array(new SharedArrayBuffer(4));
    const worker = new Worker(WORKER, { eval: true, workerData: state.buffer, resourceLimits: { maxOldGenerationSizeMb: 128 } });
    worker.on('error', () => {});
    worker.unref();
    helper = { worker, state };
    if (Atomics.wait(state, 0, 0, START_MS) === 'timed-out') { stopHelper(); throw new Error('the thread that runs patterns did not start'); }
  }
  const { worker, state } = helper;
  Atomics.store(state, 0, 0);
  worker.postMessage({ pattern, flags, text });
  if (Atomics.wait(state, 0, 0, limit) === 'timed-out') { stopHelper(); return 'timeout'; }
  return { 2: 'match', 3: 'no match' }[Atomics.load(state, 0)] || 'error';
}

export function runCheck(check, output) {
  const [[kind, want]] = Object.entries(check);
  const text = output.slice(0, MAX_OUTPUT);
  const low = text.toLowerCase();
  const failed = (reason) => ({ pass: false, kind, reason });
  const pass = { pass: true, kind };
  if (kind === 'equals') return text.trim() === String(want).trim() ? pass : failed(`is not ${JSON.stringify(want)}`);
  if (kind === 'one_of') return want.map((w) => String(w).trim()).includes(text.trim()) ? pass : failed(`is none of ${want.join(', ')}`);
  if (kind === 'contains') { const lost = [want].flat().filter((w) => !low.includes(String(w).toLowerCase())); return lost.length ? failed(`does not contain ${lost.map((w) => JSON.stringify(w)).join(', ')}`) : pass; }
  if (kind === 'not_contains') { const got = [want].flat().filter((w) => low.includes(String(w).toLowerCase())); return got.length ? failed(`contains ${got.map((w) => JSON.stringify(w)).join(', ')}`) : pass; }
  if (kind === 'regex') {
    const [pattern, flags] = [want].flat();
    const got = testPattern(String(pattern), flags, text);
    if (got === 'match') return pass;
    return failed(got === 'timeout' ? `the pattern ${pattern} was stopped after ${REGEX_MS / 1000} s: it backtracks without end, rewrite it` : got === 'error' ? `the pattern ${pattern} could not run` : `does not match ${pattern}`);
  }
  if (kind === 'max_chars') return output.length <= want ? pass : failed(`${output.length} characters, at most ${want}`);
  if (kind === 'number') {
    const got = Number(text.replace(/(\d)[ ,](?=\d{3}(?!\d))/g, '$1').match(/-?\d+(?:\.\d+)?/g)?.at(-1));
    return Number.isFinite(got) && Math.abs(got - want.value) <= (want.tolerance ?? 0) ? pass : failed(`the last number is ${Number.isFinite(got) ? got : 'missing'}, expected ${want.value}${want.tolerance ? ` ± ${want.tolerance}` : ''}`);
  }
  let value;
  try { value = parseJson(text); } catch { return failed('is not JSON'); }
  if (kind === 'json') return pass;
  const got = pathOf(value, want.path);
  if ('equals' in want) return same(got, want.equals) ? pass : failed(`${want.path} is ${JSON.stringify(got)}, expected ${JSON.stringify(want.equals)}`);
  if ('contains' in want) return (Array.isArray(got) ? got.some((g) => same(g, want.contains)) : String(got ?? '').includes(String(want.contains))) ? pass : failed(`${want.path} does not contain ${JSON.stringify(want.contains)}`);
  if ('type' in want) { const type = Array.isArray(got) ? 'array' : got === null ? 'null' : typeof got; return type === want.type ? pass : failed(`${want.path} is ${type}, expected ${want.type}`); }
  return got === undefined ? failed(`${want.path} is missing`) : pass;
}

export function wilson(passed, total) {
  if (!total) return [0, 1];
  const p = passed / total;
  const base = 1 + Z ** 2 / total;
  const middle = p + Z ** 2 / (2 * total);
  const half = Z * Math.sqrt((p * (1 - p)) / total + Z ** 2 / (4 * total ** 2));
  return [Math.max(0, (middle - half) / base), Math.min(1, (middle + half) / base)];
}

export function signTest(better, worse) {
  const n = better + worse;
  if (!n) return 1;
  let term = 0.5 ** n;
  let sum = 0;
  for (let k = 0; k <= Math.min(better, worse); k++) { sum += term; term = (term * (n - k)) / (k + 1); }
  return Math.min(1, 2 * sum);
}

export function grade(cases, answers) {
  const byId = new Map();
  for (const a of answers) byId.set(String(a.id), [...(byId.get(String(a.id)) || []), typeof a.output === 'string' ? a.output : JSON.stringify(a.output ?? '')]);
  const rows = cases.map((c) => {
    const runs = (byId.get(String(c.id)) || []).map((output) => c.expect.map((check) => runCheck(check, output)));
    const good = runs.filter((r) => r.every((x) => x.pass)).length;
    return { id: c.id, tags: c.tags || [], runs: runs.length, good, pass: runs.length > 0 && good === runs.length, unstable: good > 0 && good < runs.length, reasons: runs.length ? [...new Set(runs.flat().filter((x) => !x.pass).map((x) => `${x.kind}: ${x.reason}`))] : ['no answer'] };
  });
  const known = new Set(cases.map((c) => String(c.id)));
  const tags = [...new Set(rows.flatMap((r) => r.tags))].sort().map((tag) => ({ tag, total: rows.filter((r) => r.tags.includes(tag)).length, passed: rows.filter((r) => r.pass && r.tags.includes(tag)).length }));
  const passed = rows.filter((r) => r.pass).length;
  return { total: rows.length, passed, interval: wilson(passed, rows.length), rows, tags, unknown: [...byId.keys()].filter((id) => !known.has(id)) };
}

export function compare(before, after) {
  const old = new Map(before.rows.map((r) => [String(r.id), r.pass]));
  const better = after.rows.filter((r) => r.pass && !old.get(String(r.id))).map((r) => r.id);
  const worse = after.rows.filter((r) => !r.pass && old.get(String(r.id))).map((r) => r.id);
  return { before: before.passed, after: after.passed, better, worse, p: signTest(better.length, worse.length) };
}

const percent = (n) => `${(n * 100).toFixed(1)}%`;

export function format(g, change) {
  const lines = [`grade: ${g.passed} of ${g.total} case(s) pass (${percent(g.total ? g.passed / g.total : 0)}, 95% interval ${percent(g.interval[0])} to ${percent(g.interval[1])})`];
  if (g.tags.length) lines.push(`by tag: ${g.tags.map((t) => `${t.tag} ${t.passed}/${t.total}`).join(', ')}`);
  const unstable = g.rows.filter((r) => r.unstable);
  if (unstable.length) lines.push(`unstable: ${unstable.map((r) => `${r.id} (${r.good}/${r.runs})`).join(', ')}`);
  for (const r of g.rows.filter((x) => !x.pass).slice(0, 20)) lines.push(`fail  ${r.id}  ${r.reasons.slice(0, 3).join('; ').slice(0, 300)}`);
  if (g.unknown.length) lines.push(`answers without a case: ${g.unknown.slice(0, 10).join(', ')}`);
  if (change) {
    lines.push(`against the old answers: ${change.before} -> ${change.after} passed; better ${change.better.join(', ') || 'none'}; worse ${change.worse.join(', ') || 'none'}`);
    lines.push(change.p < 0.05 ? `the difference is unlikely to be luck (sign test p = ${change.p.toFixed(3)})` : `not enough to tell a change from luck (sign test p = ${change.p.toFixed(3)}): add cases or runs before claiming one is better`);
  }
  return lines.join('\n');
}

function main(argv) {
  const at = argv.indexOf('--against');
  const files = argv.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
  const checking = files[0] === 'check';
  if (files.length !== 2 || (at >= 0 && !argv[at + 1])) { console.error('usage: grade.mjs <cases.jsonl> <answers.jsonl> [--against <old answers.jsonl>] [--json] | check <cases.jsonl>'); return 2; }
  try {
    const read = (file) => readLines(readFileSync(file, 'utf8'), file);
    const cases = read(files[checking ? 1 : 0]);
    const problems = caseProblems(cases);
    if (problems.length || !cases.length) { console.error((problems.length ? problems : ['no case in the file']).slice(0, 20).join('\n')); return checking ? 1 : 2; }
    if (checking) { console.log(`ok: ${cases.length} case(s)${cases.length < 20 ? '; under 20 a single flipped case moves the rate by more than 5 points' : ''}`); return 0; }
    const result = grade(cases, read(files[1]));
    const change = at >= 0 ? compare(grade(cases, read(argv[at + 1])), result) : null;
    console.log(argv.includes('--json') ? JSON.stringify({ ...result, change }, null, 2) : format(result, change));
    return change ? Number(change.worse.length > 0) : Number(result.passed < result.total);
  } catch (error) { console.error(`grade: ${error.message}`); return 2; }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
