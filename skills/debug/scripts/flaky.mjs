#!/usr/bin/env node
/*
 * Measures a failure that comes and goes: runs one command N times, one after another, groups the failures by what
 * they print (the fingerprint of repro-loop.mjs: exit code and last lines with digits masked) and says how many green
 * runs in a row are needed before a fix may be believed. The sums: with a failure rate p, n green runs happen by luck
 * with probability (1 - p)^n, so 95 percent confidence needs n = ln(0.05) / ln(1 - p) runs; and n green runs with no
 * failure still allow a rate of up to 1 - 0.05^(1/n), about 3/n. The command is started without a shell, as in
 * repro-loop.mjs. --until-fail stops at the first failure, to catch its output.
 * Usage: node flaky.mjs [--runs 20] [--timeout <s>] [--until-fail] [--json] -- <command> [args]
 *        exit 0 every run passed, 1 at least one failed, 2 usage
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { repoRoot } from './diff-lines.mjs';
import { runOnce } from './repro-loop.mjs';

const DOUBT = 0.05;
const MAX_RUNS = 500;

export const runsNeeded = (rate) => (rate >= 1 ? 1 : rate <= 0 ? Infinity : Math.ceil(Math.log(DOUBT) / Math.log(1 - rate)));
export const highestRate = (greens) => (greens > 0 ? 1 - DOUBT ** (1 / greens) : 1);

export function summarise(results) {
  const failed = results.filter((r) => r.code !== 0);
  const groups = new Map();
  for (const r of failed) {
    const group = groups.get(r.fingerprint) || { fingerprint: r.fingerprint, count: 0, code: r.code, first: r.n, tail: r.tail };
    group.count += 1;
    groups.set(r.fingerprint, group);
  }
  const rate = results.length ? failed.length / results.length : 0;
  return { runs: results.length, failed: failed.length, rate, needed: failed.length ? runsNeeded(rate) : null, highest: failed.length ? null : highestRate(results.length), groups: [...groups.values()].sort((a, b) => b.count - a.count) };
}

const percent = (value) => `${Math.round(value * 1000) / 10}%`;

export function format(s) {
  const lines = [`flaky: ${s.failed} of ${s.runs} run(s) failed (${percent(s.rate)})`];
  if (!s.failed) lines.push(`no failure seen, which still allows a failure rate of up to ${percent(s.highest)} (95% confidence); more runs narrow it`);
  else if (s.failed === s.runs) lines.push('it fails every time: not flaky, use repro-loop.mjs');
  else lines.push(`to believe a fix: ${s.needed} green runs in a row (95% confidence at this rate)`);
  s.groups.slice(0, 5).forEach((g, i) => {
    lines.push(`failure ${i + 1}: ${g.count} time(s), exit ${g.code}, first in run ${g.first}`);
    lines.push(...g.tail.split('\n').slice(-6).map((l) => `  ${l.slice(0, 200)}`));
  });
  if (s.groups.length > 1) lines.push(`${s.groups.length} different failures: look for more than one cause`);
  return lines.join('\n');
}

export function main(argv, { cwd = process.cwd(), print = console.log } = {}) {
  const at = argv.indexOf('--');
  const head = at >= 0 ? argv.slice(0, at) : argv;
  const command = at >= 0 ? argv.slice(at + 1) : [];
  const value = (name, fallback) => (head.includes(name) ? Number(head[head.indexOf(name) + 1]) : fallback);
  const runs = value('--runs', 20);
  const timeout = value('--timeout', undefined);
  if (!command.length || !Number.isInteger(runs) || runs < 1 || runs > MAX_RUNS || (timeout !== undefined && !(timeout > 0))) {
    console.error(`usage: flaky.mjs [--runs 1-${MAX_RUNS}] [--timeout <s>] [--until-fail] [--json] -- <command> [args]`);
    return 2;
  }
  const root = repoRoot(cwd) || cwd;
  const results = [];
  for (let n = 1; n <= runs; n++) {
    let result;
    try { result = runOnce(root, command, { timeout }); } catch (error) { console.error(`flaky: ${error.message}`); return 2; }
    results.push({ n, ...result });
    if (result.code !== 0 && head.includes('--until-fail')) break;
  }
  const summary = summarise(results);
  print(head.includes('--json') ? JSON.stringify(summary, null, 2) : format(summary));
  return summary.failed ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
