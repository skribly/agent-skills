#!/usr/bin/env node
/*
 * Condenses load test results: k6 (--summary-export or handleSummary JSON) and autocannon (-j) output.
 * Usage: node load-summary.mjs <summary.json> [--json]
 */

import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ms = (v) => (v === undefined || v === null ? '-' : v >= 1000 ? `${(v / 1000).toFixed(2)}s` : `${Math.round(v)}ms`);
const pct = (v) => (v === undefined || v === null ? '-' : `${(v * 100).toFixed(2)}%`);

function k6Metric(m) {
  if (!m) return null;
  return m.values ? { ...m.values, thresholds: m.thresholds } : m;
}

export function fromK6(data) {
  const metrics = data.metrics || {};
  const dur = k6Metric(metrics.http_req_duration) || {};
  const failed = k6Metric(metrics.http_req_failed) || {};
  const reqs = k6Metric(metrics.http_reqs) || {};
  const checks = k6Metric(metrics.checks) || {};
  const vus = k6Metric(metrics.vus_max) || k6Metric(metrics.vus) || {};
  const iterations = k6Metric(metrics.iterations) || {};
  const thresholds = [];
  for (const [name, raw] of Object.entries(metrics)) {
    const t = raw.thresholds || {};
    for (const [expr, result] of Object.entries(t)) {
      const ok = typeof result === 'boolean' ? !result : result.ok;
      thresholds.push({ metric: name, expr, ok: Boolean(ok) });
    }
  }
  const failedChecks = [];
  const walk = (group) => {
    if (!group) return;
    for (const c of Object.values(group.checks || {})) if (c.fails) failedChecks.push(`${c.name}: ${c.fails} failed / ${c.passes} passed`);
    for (const g of Object.values(group.groups || {})) walk(g);
  };
  walk(data.root_group);
  return {
    tool: 'k6',
    requests: reqs.count,
    rps: reqs.rate,
    errorRate: failed.rate ?? failed.value,
    latency: { avg: dur.avg, p50: dur.med, p90: dur['p(90)'], p95: dur['p(95)'], p99: dur['p(99)'], max: dur.max },
    checks: checks.rate ?? checks.value,
    vus: vus.max ?? vus.value,
    iterations: iterations.count,
    thresholds,
    failedChecks: failedChecks.slice(0, 8)
  };
}

export function fromAutocannon(data) {
  const l = data.latency || {};
  const total = data.requests?.total ?? 0;
  const bad = (data.errors || 0) + (data.timeouts || 0) + (data.non2xx || 0);
  return {
    tool: 'autocannon',
    requests: total,
    rps: data.requests?.average,
    errorRate: total ? bad / total : 0,
    latency: { avg: l.average, p50: l.p50, p90: l.p90, p95: l.p95, p97_5: l.p97_5, p99: l.p99, max: l.max },
    checks: null,
    vus: data.connections,
    iterations: null,
    thresholds: [],
    failedChecks: [data.non2xx ? `${data.non2xx} non-2xx responses` : '', data.errors ? `${data.errors} errors` : '', data.timeouts ? `${data.timeouts} timeouts` : ''].filter(Boolean)
  };
}

export function summarise(data) {
  if (data.metrics) return fromK6(data);
  if (data.latency && data.requests) return fromAutocannon(data);
  throw new Error('unknown format: expected k6 --summary-export / handleSummary JSON or autocannon -j output');
}

export function format(r) {
  const l = r.latency;
  const out = [
    `${r.tool}: ${r.requests ?? '?'} requests${r.rps ? ` (${r.rps.toFixed(1)}/s)` : ''}${r.vus ? ` · ${r.vus} VUs/connections` : ''}${r.iterations ? ` · ${r.iterations} iterations` : ''}`,
    `latency: avg ${ms(l.avg)} · p50 ${ms(l.p50)} · p90 ${ms(l.p90)} · p95 ${ms(l.p95 ?? l.p97_5)}${l.p97_5 !== undefined ? ' (p97.5)' : ''} · p99 ${ms(l.p99)} · max ${ms(l.max)}`,
    `errors: ${pct(r.errorRate)}${r.checks !== null && r.checks !== undefined ? ` · checks passed ${pct(r.checks)}` : ''}`
  ];
  if (r.thresholds.length) {
    const failed = r.thresholds.filter((t) => !t.ok);
    out.push(`thresholds: ${failed.length ? `${failed.length} FAILED` : 'all passed'} (${r.thresholds.map((t) => `${t.metric} ${t.expr} ${t.ok ? 'ok' : 'FAIL'}`).join('; ')})`);
  }
  for (const c of r.failedChecks) out.push(`  - ${c}`);
  return out.join('\n');
}

function main(argv) {
  const file = argv.find((a) => !a.startsWith('--'));
  if (!file) {
    console.error('usage: node load-summary.mjs <summary.json> [--json]');
    process.exit(2);
  }
  try {
    const result = summarise(JSON.parse(readFileSync(file, 'utf8')));
    console.log(argv.includes('--json') ? JSON.stringify(result, null, 2) : format(result));
    process.exitCode = result.thresholds.some((t) => !t.ok) ? 1 : 0;
  } catch (error) {
    console.error(`load-summary: ${error.message}`);
    process.exitCode = 2;
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
