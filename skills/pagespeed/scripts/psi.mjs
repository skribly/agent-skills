#!/usr/bin/env node
/*
 * Core Web Vitals in a few lines instead of a 1 MB Lighthouse JSON.
 * Public URL: PageSpeed Insights API (PSI_API_KEY optional; keyless works with a low quota).
 * localhost / private URL or --local: `npx lighthouse` (needs Chrome; downloads Lighthouse on first use).
 * npx runs with an argument array and never through a shell; on Windows it is npm's npx-cli.js started with node, so
 * a URL with & or other shell characters stays one argument.
 * condense turns a Lighthouse result (lhr) or a PSI response into a short report object.
 * Usage: node psi.mjs <url> [--strategy mobile|desktop|both] [--local] [--file report.json] [--top 8] [--json]
 */

import { runSync } from './launch.mjs';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PSI = 'https://www.googleapis.com/pagespeedonline/v5/runPagespeed';
const METRICS = [
  ['largest-contentful-paint', 'LCP'],
  ['cumulative-layout-shift', 'CLS'],
  ['total-blocking-time', 'TBT'],
  ['first-contentful-paint', 'FCP'],
  ['speed-index', 'SI'],
  ['interaction-to-next-paint', 'INP']
];
const FIELD = [
  ['LARGEST_CONTENTFUL_PAINT_MS', 'LCP', (v) => `${(v / 1000).toFixed(1)} s`],
  ['INTERACTION_TO_NEXT_PAINT', 'INP', (v) => `${v} ms`],
  ['CUMULATIVE_LAYOUT_SHIFT_SCORE', 'CLS', (v) => (v / 100).toFixed(2)],
  ['FIRST_CONTENTFUL_PAINT_MS', 'FCP', (v) => `${(v / 1000).toFixed(1)} s`],
  ['EXPERIMENTAL_TIME_TO_FIRST_BYTE', 'TTFB', (v) => `${v} ms`]
];
const METRIC_IDS = new Set(METRICS.map(([id]) => id));

export const isLocal = (url) => {
  try {
    const { hostname } = new URL(url);
    return /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[?::1\]?$|0\.0\.0\.0)/.test(hostname) || hostname.endsWith('.local') || hostname.endsWith('.test');
  } catch {
    return false;
  }
};

const short = (url) => {
  if (!url || typeof url !== 'string') return '';
  try {
    const u = new URL(url);
    return `${u.host === 'localhost' ? '' : u.host}${u.pathname}`.slice(-70);
  } catch {
    return url.slice(-70);
  }
};
const kb = (b) => (b >= 1024 ? `${Math.round(b / 1024)} KB` : `${Math.round(b)} B`);

function savings(audit) {
  const d = audit.details || {};
  const ms = d.overallSavingsMs ?? Math.max(0, ...Object.values(audit.metricSavings || {}).filter((v) => typeof v === 'number' && v > 1));
  const bytes = d.overallSavingsBytes ?? 0;
  return { ms: ms || 0, bytes, score: (ms || 0) + bytes / 2000 };
}

function itemLine(item) {
  const label = short(item.url) || item.node?.selector || item.node?.snippet?.slice(0, 70) || item.label || item.entity?.text || item.entity || item.source?.url || '';
  const bits = [];
  if (item.wastedMs) bits.push(`${Math.round(item.wastedMs)} ms`);
  if (item.wastedBytes) bits.push(`-${kb(item.wastedBytes)}`);
  else if (item.totalBytes) bits.push(kb(item.totalBytes));
  if (item.duration && !item.wastedMs) bits.push(`${Math.round(item.duration)} ms`);
  if (typeof item.score === 'number' && item.score < 1 && !bits.length) bits.push(`shift ${item.score.toFixed(3)}`);
  return label ? `${label}${bits.length ? ` (${bits.join(', ')})` : ''}` : '';
}

export function condense(input, { top = 8 } = {}) {
  const lhr = input.lighthouseResult || input;
  if (!lhr?.audits) throw new Error('not a Lighthouse / PageSpeed Insights JSON');
  const audits = lhr.audits;
  const metrics = METRICS.filter(([id]) => audits[id]?.displayValue).map(([id, name]) => ({ name, value: audits[id].displayValue, score: audits[id].score }));
  const field = input.loadingExperience?.metrics
    ? FIELD.filter(([k]) => input.loadingExperience.metrics[k]).map(([k, name, fmt]) => ({ name, value: fmt(input.loadingExperience.metrics[k].percentile), category: input.loadingExperience.metrics[k].category }))
    : [];
  const lcpElement = (audits['largest-contentful-paint-element']?.details?.items || []).flatMap((i) => i.items || [i]).find((i) => i.node)?.node;
  const issues = Object.entries(audits)
    .filter(([id, a]) => !METRIC_IDS.has(id) && typeof a.score === 'number' && a.score < 0.9 && !['manual', 'notApplicable', 'informative'].includes(a.scoreDisplayMode))
    .map(([id, a]) => ({ id, title: a.title, display: a.displayValue || '', ...savings(a), items: (a.details?.items || []).map(itemLine).filter(Boolean).slice(0, 3) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, top);
  return {
    url: lhr.finalDisplayedUrl || lhr.finalUrl || lhr.requestedUrl,
    formFactor: lhr.configSettings?.formFactor || '',
    performance: lhr.categories?.performance ? Math.round(lhr.categories.performance.score * 100) : null,
    metrics,
    field,
    fieldOverall: input.loadingExperience?.overall_category || '',
    lcpElement: lcpElement ? lcpElement.selector || lcpElement.snippet : '',
    issues,
    lighthouse: lhr.lighthouseVersion
  };
}

export function format(r) {
  const out = [`${r.formFactor || 'report'} · ${r.url} · performance ${r.performance ?? '?'}/100${r.lighthouse ? ` (Lighthouse ${r.lighthouse})` : ''}`];
  out.push(`  lab: ${r.metrics.map((m) => `${m.name} ${m.value}`).join(' · ')}`);
  if (r.field.length) out.push(`  field (CrUX p75, ${r.fieldOverall || '?'}): ${r.field.map((m) => `${m.name} ${m.value} ${m.category}`).join(' · ')}`);
  else out.push('  field: no CrUX data (low traffic or local URL); INP needs real users or a manual interaction trace');
  if (r.lcpElement) out.push(`  LCP element: ${r.lcpElement.replace(/\s+/g, ' ').slice(0, 120)}`);
  for (const i of r.issues) {
    const save = [i.ms ? `~${Math.round(i.ms)} ms` : '', i.bytes ? `~${kb(i.bytes)}` : ''].filter(Boolean).join(', ');
    out.push(`  - ${i.title}${i.display ? `: ${i.display}` : ''}${save ? ` [save ${save}]` : ''}`);
    for (const item of i.items) out.push(`      ${item}`);
  }
  return out.join('\n');
}

async function fromPsi(url, strategy) {
  const params = new URLSearchParams({ url, strategy, category: 'performance' });
  if (process.env.PSI_API_KEY) params.set('key', process.env.PSI_API_KEY);
  const res = await fetch(`${PSI}?${params}`, { signal: AbortSignal.timeout(120_000) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`PageSpeed Insights HTTP ${res.status}: ${data.error?.message?.slice(0, 160) || ''}${res.status === 429 ? ' (quota: set PSI_API_KEY)' : ''}`);
  return data;
}

export function npxCommand(platform = process.platform, node = process.execPath, exists = existsSync) {
  if (platform !== 'win32') return { cmd: 'npx', pre: [] };
  const cli = path.win32.join(path.win32.dirname(node), 'node_modules', 'npm', 'bin', 'npx-cli.js');
  return exists(cli) ? { cmd: node, pre: [cli] } : null;
}

function fromLighthouse(url, strategy) {
  const args = ['--yes', 'lighthouse', url, '--output=json', '--output-path=stdout', '--quiet', '--only-categories=performance', '--chrome-flags=--headless=new'];
  if (strategy === 'desktop') args.push('--preset=desktop');
  const npx = npxCommand();
  if (!npx) throw new Error('local Lighthouse on Windows needs npm next to node (node_modules/npm/bin/npx-cli.js); run `npx lighthouse <url> --output=json --output-path=report.json` yourself and pass --file report.json');
  const r = runSync(npx.cmd, [...npx.pre, ...args], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 240_000 });
  if (r.error || r.status !== 0) throw new Error(`lighthouse failed: ${(r.stderr || r.error?.message || '').trim().split('\n').slice(-2).join(' ')}`);
  return JSON.parse(r.stdout);
}

async function main(argv) {
  const opt = (name, def) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : def);
  const top = Number(opt('--top', 8));
  const file = opt('--file');
  const url = argv.find((a, i) => !a.startsWith('--') && !['--strategy', '--top', '--file'].includes(argv[i - 1]));
  const results = [];
  try {
    if (file) {
      results.push(condense(JSON.parse(readFileSync(file, 'utf8')), { top }));
    } else {
      if (!url) throw new Error('usage: node psi.mjs <url> [--strategy mobile|desktop|both] [--local] [--file report.json] [--top 8] [--json]');
      const strategy = opt('--strategy', 'both');
      const local = argv.includes('--local') || isLocal(url);
      for (const s of strategy === 'both' ? ['mobile', 'desktop'] : [strategy]) {
        results.push(condense(local ? fromLighthouse(url, s) : await fromPsi(url, s), { top }));
      }
    }
  } catch (error) {
    console.error(`psi: ${error.message}`);
    process.exitCode = 1;
    return;
  }
  console.log(argv.includes('--json') ? JSON.stringify(results, null, 2) : results.map(format).join('\n\n'));
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
