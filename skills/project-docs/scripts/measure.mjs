#!/usr/bin/env node
/*
 * The with-and-without measurement of AGENTS.md rules drafted from the code (reference/measure.md). It never runs a
 * model and never starts an agent: `tasks` prints the fixed tasks of evals/measure.json and the variants each one
 * runs in; `score <results.json>` reads the runs a person or an agent recorded, one object per run
 * ({ "task", "variant", "tokens", "seconds", "pass" }), and prints per variant the runs, the pass count and the median
 * tokens and seconds, then each other variant against "without" in percent, and every task that lacks a variant.
 * A run of an unknown task or variant, or with a missing or negative number, is refused with its position.
 * Usage: node measure.mjs tasks [--json] | node measure.mjs score <results.json> [--json]
 * Exit codes: 0 scored, 1 a run was refused or the file is unreadable, 2 usage error. Zero dependencies, Node 20+.
 */

import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TASKS_FILE = path.join(HERE, '..', 'evals', 'measure.json');

export function loadTasks(file = TASKS_FILE) {
  return JSON.parse(readFileSync(file, 'utf8'));
}

const median = (values) => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export function checkRuns(runs, spec) {
  if (!Array.isArray(runs)) return ['the results file is not a list of runs'];
  const ids = new Set(spec.tasks.map((t) => t.id));
  const problems = [];
  runs.forEach((run, i) => {
    const at = `run ${i + 1}`;
    if (!run || typeof run !== 'object') return problems.push(`${at}: not an object`);
    if (!ids.has(run.task)) problems.push(`${at}: unknown task ${JSON.stringify(run.task)}`);
    if (!Object.hasOwn(spec.variants, run.variant)) problems.push(`${at}: unknown variant ${JSON.stringify(run.variant)}`);
    for (const key of ['tokens', 'seconds'])
      if (typeof run[key] !== 'number' || !Number.isFinite(run[key]) || run[key] < 0)
        problems.push(`${at}: ${key} must be a number of zero or more`);
    if (typeof run.pass !== 'boolean') problems.push(`${at}: pass must be true or false`);
  });
  return problems;
}

export function score(runs, spec) {
  const variants = Object.keys(spec.variants).filter((v) => runs.some((r) => r.variant === v));
  const rows = variants.map((variant) => {
    const own = runs.filter((r) => r.variant === variant);
    return {
      variant,
      runs: own.length,
      passed: own.filter((r) => r.pass).length,
      tokens: median(own.map((r) => r.tokens)),
      seconds: median(own.map((r) => r.seconds)),
    };
  });
  const base = rows.find((r) => r.variant === 'without');
  const change = (a, b) => (b ? Math.round(((a - b) / b) * 100) : null);
  const against = base
    ? rows
        .filter((r) => r !== base)
        .map((r) => ({
          variant: r.variant,
          tokens: change(r.tokens, base.tokens),
          seconds: change(r.seconds, base.seconds),
          passRate: Math.round((r.passed / r.runs - base.passed / base.runs) * 100),
        }))
    : [];
  const missing = [];
  for (const task of spec.tasks)
    for (const variant of ['without', 'with'])
      if (!runs.some((r) => r.task === task.id && r.variant === variant)) missing.push(`${task.id} ${variant}`);
  return { rows, against, missing };
}

const signed = (n) => (n === null ? 'n/a' : `${n > 0 ? '+' : ''}${n}%`);

export function formatScore({ rows, against, missing }) {
  const lines = ['variant   runs  passed  median tokens  median seconds'];
  for (const r of rows)
    lines.push(
      `${r.variant.padEnd(9)} ${String(r.runs).padStart(4)}  ${`${r.passed}/${r.runs}`.padStart(6)}  ${String(r.tokens).padStart(13)}  ${String(r.seconds).padStart(14)}`,
    );
  for (const a of against)
    lines.push(`${a.variant} against without: tokens ${signed(a.tokens)}, time ${signed(a.seconds)}, pass rate ${signed(a.passRate)} points`);
  if (!rows.some((r) => r.variant === 'without')) lines.push('No "without" runs: nothing to compare against.');
  lines.push(missing.length ? `Missing runs (${missing.length}): ${missing.join(', ')}` : 'Every task has a with and a without run.');
  return lines.join('\n');
}

function main(argv) {
  const [command, file] = argv.filter((a) => !a.startsWith('--'));
  const json = argv.includes('--json');
  const spec = loadTasks();
  if (command === 'tasks') {
    if (json) return console.log(JSON.stringify(spec, null, 2)), 0;
    for (const [name, about] of Object.entries(spec.variants)) console.log(`variant ${name}: ${about}`);
    for (const t of spec.tasks) console.log(`${t.id} (${t.fixture}, ${t.rule}): ${t.prompt}\n  pass: ${t.pass}`);
    return 0;
  }
  if (command !== 'score' || !file) {
    console.error('usage: node measure.mjs tasks [--json] | node measure.mjs score <results.json> [--json]');
    return 2;
  }
  let runs;
  try {
    runs = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    console.error(`measure: cannot read ${file}: ${error.message}`);
    return 1;
  }
  const problems = checkRuns(runs, spec);
  if (problems.length) {
    for (const p of problems) console.error(`measure: ${p}`);
    return 1;
  }
  const result = score(runs, spec);
  console.log(json ? JSON.stringify(result, null, 2) : formatScore(result));
  return 0;
}

function isEntry() {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) process.exitCode = main(process.argv.slice(2));
