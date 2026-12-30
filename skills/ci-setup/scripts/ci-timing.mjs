#!/usr/bin/env node
/*
 * Where the minutes of a CI run go. Reads one or more finished runs: the JSON of GitHub (`gh run view <id> --json jobs`)
 * or of GitLab (`glab api projects/:id/pipelines/<id>/jobs`), and prints how long the person waited, the jobs that
 * decided it, the slowest steps, the time spent on setup and installation over all jobs, and jobs that failed once and
 * passed on a retry. With several files it shows the median of each job, because one run is an accident. Advice is
 * printed only where the numbers prove it: setup that costs more than the work, one job far longer than the rest, a
 * long wait for a runner. It starts no program and calls no service.
 * Usage: node ci-timing.mjs [run.json...] [--json]      (reads stdin without a file)
 *        exit 0, or 2 when the input holds no finished job
 */
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SETUP = /^(?:Set up job|Complete job|Post |Initialize containers|Stop containers)|checkout|setup-|\b(?:npm ci|npm install|pnpm install|yarn install|pip install|composer install|bundle install|install dependencies|cache)\b/i;
const seconds = (from, to) => {
  const value = (Date.parse(to) - Date.parse(from)) / 1000;
  return Number.isFinite(value) && value >= 0 ? value : 0;
};
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

export function readRun(data) {
  if (Array.isArray(data)) {
    const done = data.filter((j) => j?.started_at && j?.finished_at);
    return done.map((j) => ({ name: j.name, stage: j.stage || '', start: Date.parse(j.started_at), end: Date.parse(j.finished_at), run: j.duration ?? seconds(j.started_at, j.finished_at), wait: j.queued_duration ?? 0, ok: j.status === 'success', steps: [] }));
  }
  const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
  return jobs.filter((j) => (j.startedAt || j.started_at) && (j.completedAt || j.completed_at)).map((j) => {
    const start = j.startedAt || j.started_at;
    const end = j.completedAt || j.completed_at;
    const steps = (j.steps || []).map((s) => ({ name: s.name, run: seconds(s.startedAt || s.started_at, s.completedAt || s.completed_at) }));
    return { name: j.name, stage: '', start: Date.parse(start), end: Date.parse(end), run: seconds(start, end), wait: j.created_at ? seconds(j.created_at, start) : 0, ok: j.conclusion === 'success', steps };
  }).filter((j) => j.end > j.start);
}

export function summarise(runs) {
  const jobs = new Map();
  for (const run of runs) for (const j of run) {
    const entry = jobs.get(j.name) || { name: j.name, runs: [], waits: [], steps: new Map(), failed: 0, passed: 0 };
    entry.runs.push(j.run);
    entry.waits.push(j.wait);
    if (j.ok) entry.passed += 1; else entry.failed += 1;
    for (const s of j.steps) entry.steps.set(s.name, [...(entry.steps.get(s.name) || []), s.run]);
    jobs.set(j.name, entry);
  }
  const rows = [...jobs.values()].map((j) => {
    const steps = [...j.steps].map(([name, values]) => ({ name, run: median(values) })).sort((a, b) => b.run - a.run);
    return { name: j.name, run: median(j.runs), wait: median(j.waits), failed: j.failed, passed: j.passed, steps, setup: steps.filter((s) => SETUP.test(s.name)).reduce((n, s) => n + s.run, 0) };
  }).sort((a, b) => b.run - a.run);
  const wall = median(runs.map((r) => (Math.max(...r.map((j) => j.end)) - Math.min(...r.map((j) => j.start))) / 1000));
  const machine = rows.reduce((n, r) => n + r.run, 0);
  const advice = [];
  const setup = rows.reduce((n, r) => n + r.setup, 0);
  if (setup > machine * 0.4 && setup > 60) advice.push(`${Math.round((setup / machine) * 100)}% of the machine time is setup and installation: cache by the lock file, or do in one job what several jobs set up again`);
  if (rows.length > 1 && rows[0].run > rows[1].run * 2 && rows[0].run > 120) advice.push(`${rows[0].name} alone decides the wait: split it (test shards), or run only the affected part on a pull request`);
  const waited = Math.max(0, ...rows.map((r) => r.wait));
  if (waited > 60) advice.push(`a job waited ${human(waited)} for a runner: fewer parallel jobs, or cancel superseded runs with a concurrency group`);
  if (wall > 0 && rows.length > 1 && wall > machine * 0.9) advice.push('the jobs run one after another: drop the `needs` (or stages) that nothing depends on');
  for (const r of rows.filter((x) => x.failed && x.passed)) advice.push(`${r.name} both failed and passed: a flaky job, find the test before adding a retry`);
  return { runs: runs.length, wall, machine, jobs: rows, advice };
}

export const human = (s) => (s >= 60 ? `${Math.floor(s / 60)}m ${String(Math.round(s % 60)).padStart(2, '0')}s` : `${Math.round(s)}s`);

export function format(s) {
  const lines = [`ci-timing: ${s.runs} run(s)${s.runs > 1 ? ', medians' : ''}: waited ${human(s.wall)}, machine time ${human(s.machine)} in ${s.jobs.length} job(s)`];
  for (const j of s.jobs.slice(0, 10)) {
    lines.push(`${human(j.run).padStart(8)}  ${j.name}${j.setup ? `  (setup ${human(j.setup)})` : ''}`);
    for (const step of j.steps.slice(0, 3).filter((x) => x.run >= 5)) lines.push(`${''.padStart(10)}${human(step.run).padStart(8)}  ${step.name.slice(0, 80)}`);
  }
  lines.push(...s.advice.map((a) => `advice: ${a}`));
  return lines.join('\n');
}

function main(argv) {
  const files = argv.filter((a) => !a.startsWith('--'));
  if (argv.includes('--help')) { console.error('usage: ci-timing.mjs [run.json...] [--json]'); return 2; }
  let runs;
  try { runs = (files.length ? files : [0]).map((f) => readRun(JSON.parse(readFileSync(f, 'utf8')))).filter((r) => r.length); } catch (error) { console.error(`ci-timing: ${error.message}`); return 2; }
  if (!runs.length) { console.error('ci-timing: no finished job in the input'); return 2; }
  const result = summarise(runs);
  console.log(argv.includes('--json') ? JSON.stringify(result, null, 2) : format(result));
  return 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
