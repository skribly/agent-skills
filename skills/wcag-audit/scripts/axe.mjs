#!/usr/bin/env node
/*
 * Runs axe-core (WCAG 2.0/2.1/2.2 A and AA rules) and then Skribly's shared WCAG 2.2 rules (../rules: target size,
 * focus order, focus not obscured, focus visible) in headless Chromium via Playwright and prints a compact report.
 * Usage: node axe.mjs <url> [--selector "<css>"] [--mobile] [--storage auth.json] [--wait ms] [--axe-only] [--json]
 * The shared rules walk the keyboard focus over the page, so they come last; --axe-only leaves them out. Both are
 * evaluated in the page, never added as a script tag, so a strict Content-Security-Policy does not stop them.
 * Exit codes: 0 no violations, 1 violations found by either, 2 usage or page error, or the shared rules could not
 * run, 3 Playwright/axe-core unavailable.
 */

import { runSync } from './launch.mjs';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { collectPage, runSkriblyWcagRules } from '../rules/index.mjs';

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22a', 'wcag22aa'];
const IMPACT = ['critical', 'serious', 'moderate', 'minor'];

function requireFrom() {
  const bases = [path.join(process.cwd(), 'package.json'), fileURLToPath(import.meta.url)];
  const global = runSync('npm', ['root', '-g'], { encoding: 'utf8', timeout: 15_000 });
  if (!global.error && global.status === 0 && global.stdout.trim()) bases.push(path.join(global.stdout.trim(), 'noop.js'));
  return bases.map((base) => createRequire(base));
}

export async function loadPlaywright(requires = requireFrom()) {
  for (const req of requires) {
    for (const name of ['playwright', 'playwright-core', '@playwright/test']) {
      try {
        const mod = await import(pathToFileURL(req.resolve(name)).href);
        const chromium = mod.chromium || mod.default?.chromium;
        if (chromium) return chromium;
      } catch {}
    }
  }
  return null;
}

export function loadAxeSource(requires = requireFrom()) {
  for (const req of requires) {
    for (const spec of ['axe-core/axe.min.js', '@axe-core/playwright/node_modules/axe-core/axe.min.js']) {
      try { return readFileSync(req.resolve(spec), 'utf8'); } catch {}
    }
    try {
      const playwrightAxe = path.dirname(req.resolve('@axe-core/playwright/package.json'));
      return readFileSync(createRequire(path.join(playwrightAxe, 'package.json')).resolve('axe-core/axe.min.js'), 'utf8');
    } catch {}
  }
  return null;
}

const criterion = (tags) => tags.map((t) => t.match(/^wcag(\d)(\d)(\d+)$/)).filter(Boolean).map((m) => `${m[1]}.${m[2]}.${m[3]}`).join(', ');

export function formatResults(results, meta) {
  const lines = [`axe-core ${results.testEngine?.version || ''} on ${meta.url} (${meta.viewport}${meta.selector ? `, scope ${meta.selector}` : ''}): ${results.violations.length} violation(s), ${results.passes?.length ?? 0} passed rules, ${results.incomplete?.length ?? 0} to review`];
  const sorted = [...results.violations].sort((a, b) => IMPACT.indexOf(a.impact) - IMPACT.indexOf(b.impact));
  for (const v of sorted) {
    lines.push(`${(v.impact || 'minor').padEnd(8)} ${v.id} [${criterion(v.tags) || 'best practice'}] ${v.help} (${v.nodes.length} node${v.nodes.length === 1 ? '' : 's'})`);
    for (const node of v.nodes.slice(0, 5)) {
      const detail = (node.failureSummary || '').split('\n').filter((l) => l.trim() && !/^Fix (any|all)/.test(l)).slice(0, 1).join(' ').trim();
      lines.push(`    ${node.target.join(' ')}  ${node.html.replace(/\s+/g, ' ').slice(0, 100)}${detail ? `  -> ${detail.slice(0, 140)}` : ''}`);
    }
    if (v.nodes.length > 5) lines.push(`    … ${v.nodes.length - 5} more`);
  }
  const review = (results.incomplete || []).filter((i) => i.nodes.length);
  if (review.length) lines.push(`needs manual review: ${review.map((i) => `${i.id} (${i.nodes.length})`).join(', ')}`);
  return lines.join('\n');
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

export function formatShared(shared) {
  if (shared.error) return `Skribly rules: not run (${shared.error})`;
  const { tabStops, walked } = shared.coverage;
  const count = (list) => list.reduce((sum, f) => sum + f.occurrences.length, 0);
  const lines = [`Skribly rules ${shared.version}: ${plural(count(shared.findings), 'finding')}, ${count(shared.needsReview)} to review, focus walked over ${walked} of ${plural(tabStops, 'tab stop')}`];
  const show = (finding, mark, shown) => {
    const refs = finding.standardRefs.map((ref) => ref.split(':').pop()).join(', ');
    lines.push(`${mark.padEnd(8)} ${finding.ruleId} [${refs}] ${finding.title} (${plural(finding.occurrences.length, 'node')})`);
    for (const o of finding.occurrences.slice(0, shown)) lines.push(`    ${o.selector}  -> ${o.failureSummary}`);
    if (finding.occurrences.length > shown) lines.push(`    … ${finding.occurrences.length - shown} more`);
  };
  for (const finding of [...shared.findings].sort((a, b) => IMPACT.indexOf(a.impact) - IMPACT.indexOf(b.impact))) show(finding, finding.impact, 5);
  for (const finding of shared.needsReview) show(finding, 'review', 3);
  return lines.join('\n');
}

async function runShared(page, selector) {
  try {
    const { version, coverage, findings, needsReview } = runSkriblyWcagRules(await page.evaluate(collectPage, { selector }));
    return { version, coverage, findings, needsReview };
  } catch (error) {
    return { error: error.message.split('\n')[0] };
  }
}

function parseArgs(argv) {
  const opts = { url: '', selector: '', mobile: false, storage: '', wait: 500, axeOnly: false, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--selector') opts.selector = argv[++i];
    else if (a === '--mobile') opts.mobile = true;
    else if (a === '--storage') opts.storage = argv[++i];
    else if (a === '--wait') opts.wait = Number(argv[++i]) || 0;
    else if (a === '--axe-only') opts.axeOnly = true;
    else if (a === '--json') opts.json = true;
    else if (!a.startsWith('--')) opts.url = a;
  }
  return opts;
}

async function main(argv) {
  const opts = parseArgs(argv);
  if (!opts.url) {
    console.error('usage: node axe.mjs <url> [--selector "<css>"] [--mobile] [--storage auth.json] [--wait ms] [--axe-only] [--json]');
    process.exit(2);
  }
  const requires = requireFrom();
  const chromium = await loadPlaywright(requires);
  const axeSource = loadAxeSource(requires);
  if (!chromium || !axeSource) {
    console.log(`axe: unavailable (${!chromium ? 'playwright' : 'axe-core'} not found from ${process.cwd()} or global npm). Opt-in: npm i -D playwright axe-core && npx playwright install chromium`);
    process.exit(3);
  }
  const viewport = opts.mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (error) {
    console.log(`axe: Chromium failed to start (${error.message.split('\n')[0]}). Try: npx playwright install chromium`);
    process.exit(3);
  }
  try {
    const context = await browser.newContext({ viewport, isMobile: opts.mobile, hasTouch: opts.mobile, ...(opts.storage ? { storageState: opts.storage } : {}) });
    const page = await context.newPage();
    const response = await page.goto(opts.url, { waitUntil: 'networkidle', timeout: 45_000 }).catch(async () => page.goto(opts.url, { waitUntil: 'load', timeout: 45_000 }));
    if (response && response.status() >= 400) console.log(`warning: HTTP ${response.status()} for ${opts.url}`);
    if (opts.wait) await page.waitForTimeout(opts.wait);
    await page.evaluate(axeSource);
    const results = await page.evaluate(async ({ selector, tags }) => {
      const context = selector ? { include: [selector] } : document;
      // eslint-disable-next-line no-undef
      return axe.run(context, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations', 'incomplete'] });
    }, { selector: opts.selector, tags: TAGS });
    const meta = { url: opts.url, viewport: `${opts.mobile ? 'mobile' : 'desktop'} ${viewport.width}x${viewport.height}`, selector: opts.selector };
    const shared = opts.axeOnly ? null : await runShared(page, opts.selector);
    if (opts.json) console.log(JSON.stringify({ ...meta, violations: results.violations, incomplete: results.incomplete, ...(shared ? { skribly: shared } : {}) }, null, 2));
    else console.log([formatResults(results, meta), ...(shared ? [formatShared(shared)] : [])].join('\n'));
    process.exitCode = results.violations.length || shared?.findings?.length ? 1 : shared?.error ? 2 : 0;
  } catch (error) {
    console.log(`axe: ${error.message.split('\n')[0]}`);
    process.exitCode = 2;
  } finally {
    await browser.close();
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
