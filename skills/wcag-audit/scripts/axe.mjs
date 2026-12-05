#!/usr/bin/env node
/*
 * Runs axe-core (WCAG 2.0/2.1/2.2 A and AA rules) in headless Chromium via Playwright and prints a compact report.
 * Usage: node axe.mjs <url> [--selector "<css>"] [--mobile] [--storage auth.json] [--wait ms] [--json]
 * Exit codes: 0 no violations, 1 violations found, 2 usage or page error, 3 Playwright/axe-core unavailable.
 */

import { runSync } from './launch.mjs';
import { readFileSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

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

function parseArgs(argv) {
  const opts = { url: '', selector: '', mobile: false, storage: '', wait: 500, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--selector') opts.selector = argv[++i];
    else if (a === '--mobile') opts.mobile = true;
    else if (a === '--storage') opts.storage = argv[++i];
    else if (a === '--wait') opts.wait = Number(argv[++i]) || 0;
    else if (a === '--json') opts.json = true;
    else if (!a.startsWith('--')) opts.url = a;
  }
  return opts;
}

async function main(argv) {
  const opts = parseArgs(argv);
  if (!opts.url) {
    console.error('usage: node axe.mjs <url> [--selector "<css>"] [--mobile] [--storage auth.json] [--wait ms] [--json]');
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
    await page.addScriptTag({ content: axeSource });
    const results = await page.evaluate(async ({ selector, tags }) => {
      const context = selector ? { include: [selector] } : document;
      // eslint-disable-next-line no-undef
      return axe.run(context, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations', 'incomplete'] });
    }, { selector: opts.selector, tags: TAGS });
    const meta = { url: opts.url, viewport: `${opts.mobile ? 'mobile' : 'desktop'} ${viewport.width}x${viewport.height}`, selector: opts.selector };
    if (opts.json) console.log(JSON.stringify({ ...meta, violations: results.violations, incomplete: results.incomplete }, null, 2));
    else console.log(formatResults(results, meta));
    process.exitCode = results.violations.length ? 1 : 0;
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
