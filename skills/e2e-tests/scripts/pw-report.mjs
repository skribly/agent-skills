#!/usr/bin/env node
/*
 * Condenses a Playwright JSON report: counts, failed and flaky tests with location, first error lines, trace paths.
 * Create the report: npx playwright test --reporter=json > pw-report.json
 *   (or PLAYWRIGHT_JSON_OUTPUT_NAME=pw-report.json npx playwright test --reporter=json,line)
 * Usage: node pw-report.mjs [pw-report.json] [--max 10] [--json]     (reads stdin when no file is given)
 */

import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ANSI = /\x1b\[[0-9;]*m/g;

function* specs(suites, parents = []) {
  for (const suite of suites || []) {
    const titles = suite.title && !/\.(spec|test)\.[cm]?[jt]sx?$/.test(suite.title) ? [...parents, suite.title] : parents;
    for (const spec of suite.specs || []) yield { spec, titles };
    yield* specs(suite.suites, titles);
  }
}

const LINE_TERMINATOR = /[\n\r\u2028\u2029]/;

function isSeparator(ch) {
  return ch === '/' || ch === '\\';
}

function lastTwoSegments(file) {
  let last = file.length - 1;
  while (last >= 0 && !isSeparator(file[last])) last -= 1;
  if (last <= 0 || last === file.length - 1) return file;
  let start = last;
  while (start > 0 && !isSeparator(file[start - 1])) start -= 1;
  if (start === last) return file;
  for (let at = 0; at < start; at += 1) {
    if (LINE_TERMINATOR.test(file[at])) return file;
  }
  return file.slice(start);
}

export function condense(report, { max = 10, cwd = '' } = {}) {
  const failed = [];
  const flaky = [];
  for (const { spec, titles } of specs(report.suites)) {
    for (const test of spec.tests || []) {
      if (test.status !== 'unexpected' && test.status !== 'flaky') continue;
      const results = test.results || [];
      const bad = results.find((r) => r.status !== 'passed' && r.status !== 'skipped') || results[0] || {};
      const error = (bad.error?.message || bad.errors?.[0]?.message || '').replace(ANSI, '').split('\n').map((l) => l.trimEnd()).filter(Boolean);
      const loc = bad.error?.location || bad.errorLocation;
      const attachments = results.flatMap((r) => r.attachments || []).filter((a) => a.path && ['trace', 'screenshot', 'video'].includes(a.name));
      const entry = {
        title: [...titles, spec.title].join(' › '),
        project: test.projectName || test.projectId || '',
        file: `${String(spec.file || '').replace(cwd, '')}:${spec.line}`,
        failedAt: loc ? `${lastTwoSegments(String(loc.file).replace(cwd, ''))}:${loc.line}` : '',
        error: error.slice(0, 4),
        retries: results.length - 1,
        attachments: attachments.map((a) => `${a.name}: ${a.path.replace(cwd, '')}`).slice(0, 3)
      };
      (test.status === 'flaky' ? flaky : failed).push(entry);
    }
  }
  const s = report.stats || {};
  return {
    stats: { passed: s.expected ?? 0, failed: s.unexpected ?? failed.length, flaky: s.flaky ?? flaky.length, skipped: s.skipped ?? 0, durationS: s.duration ? Math.round(s.duration / 1000) : null },
    failed: failed.slice(0, max),
    flaky: flaky.slice(0, max),
    moreFailed: Math.max(0, failed.length - max)
  };
}

export function format(r) {
  const s = r.stats;
  const out = [`playwright: ${s.passed} passed, ${s.failed} failed, ${s.flaky} flaky, ${s.skipped} skipped${s.durationS !== null ? ` in ${s.durationS}s` : ''}`];
  for (const [label, list] of [['FAILED', r.failed], ['FLAKY (passed on retry)', r.flaky]]) {
    if (!list.length) continue;
    out.push(`${label}:`);
    for (const t of list) {
      out.push(`- [${t.project}] ${t.title}  (${t.file}${t.failedAt ? `, failed at ${t.failedAt}` : ''}${t.retries ? `, ${t.retries} retr${t.retries === 1 ? 'y' : 'ies'}` : ''})`);
      for (const line of t.error) out.push(`    ${line.slice(0, 200)}`);
      for (const a of t.attachments) out.push(`    ${a}`);
    }
  }
  if (r.moreFailed) out.push(`… ${r.moreFailed} more failed (use --json)`);
  if (r.failed.length || r.flaky.length) out.push('open a trace: npx playwright show-trace <trace.zip>');
  return out.join('\n');
}

async function main(argv) {
  const file = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--max');
  const max = argv.includes('--max') ? Number(argv[argv.indexOf('--max') + 1]) || 10 : 10;
  let text = '';
  if (file) {
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      console.error(`pw-report: cannot read ${file} (${error.code || error.message})`);
      process.exit(2);
    }
  } else for await (const chunk of process.stdin) text += chunk;
  const start = text.indexOf('{');
  let report;
  try {
    report = JSON.parse(text.slice(start));
  } catch {
    console.error('pw-report: input is not a Playwright JSON report (use --reporter=json)');
    process.exit(2);
  }
  const result = condense(report, { max, cwd: `${process.cwd()}/` });
  console.log(argv.includes('--json') ? JSON.stringify(result, null, 2) : format(result));
  process.exitCode = result.stats.failed ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
