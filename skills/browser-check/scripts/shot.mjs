#!/usr/bin/env node
/*
 * Element screenshots in headless Chromium (desktop 1440x900 and mobile 390x844) plus console errors.
 * Usage: node shot.mjs <url> [--selector "<css>"] [--out dir] [--only desktop|mobile] [--wait ms]
 *                      [--click "<css>"]... [--storage auth.json] [--full] [--name base]
 * Exit codes: 0 ok, 1 element not found or page error, 2 usage, 3 Playwright unavailable.
 */

import { runSync } from './launch.mjs';
import { mkdirSync, realpathSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const VIEWPORTS = {
  desktop: { width: 1440, height: 900, isMobile: false },
  mobile: { width: 390, height: 844, isMobile: true }
};

async function loadChromium() {
  const bases = [path.join(process.cwd(), 'package.json'), fileURLToPath(import.meta.url)];
  const global = runSync('npm', ['root', '-g'], { encoding: 'utf8', timeout: 15_000 });
  if (!global.error && global.status === 0 && global.stdout.trim()) bases.push(path.join(global.stdout.trim(), 'noop.js'));
  for (const base of bases) {
    const req = createRequire(base);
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

export function parseArgs(argv) {
  const opts = { url: '', selector: '', out: '', only: '', wait: 300, clicks: [], storage: '', full: false, name: '' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--selector') opts.selector = argv[++i];
    else if (a === '--out') opts.out = argv[++i];
    else if (a === '--only') opts.only = argv[++i];
    else if (a === '--wait') opts.wait = Number(argv[++i]) || 0;
    else if (a === '--click') opts.clicks.push(argv[++i]);
    else if (a === '--storage') opts.storage = argv[++i];
    else if (a === '--full') opts.full = true;
    else if (a === '--name') opts.name = argv[++i];
    else if (!a.startsWith('--')) opts.url = a;
  }
  return opts;
}

export const slug = (url) => {
  try {
    const u = new URL(url);
    return (`${u.hostname}${u.pathname}`.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '') || 'page').slice(0, 60);
  } catch {
    return 'page';
  }
};

async function main(argv) {
  const opts = parseArgs(argv);
  if (!opts.url) {
    console.error('usage: node shot.mjs <url> [--selector "<css>"] [--out dir] [--only desktop|mobile] [--wait ms] [--click "<css>"] [--storage auth.json] [--full]');
    process.exit(2);
  }
  const chromium = await loadChromium();
  if (!chromium) {
    console.log(`shot: Playwright not found from ${process.cwd()} or global npm. Opt-in: npm i -D playwright && npx playwright install chromium`);
    process.exit(3);
  }
  const outDir = path.resolve(opts.out || path.join(os.tmpdir(), 'agent-skills-shots'));
  mkdirSync(outDir, { recursive: true });
  let browser;
  try {
    browser = await chromium.launch({ headless: true });
  } catch (error) {
    console.log(`shot: Chromium failed to start (${error.message.split('\n')[0]}). Try: npx playwright install chromium`);
    process.exit(3);
  }
  const views = opts.only ? [opts.only] : ['desktop', 'mobile'];
  let failed = false;
  try {
    for (const view of views) {
      const vp = VIEWPORTS[view];
      if (!vp) throw new Error(`unknown view "${view}" (desktop|mobile)`);
      const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.isMobile, hasTouch: vp.isMobile, deviceScaleFactor: 1, ...(opts.storage ? { storageState: opts.storage } : {}) });
      const page = await context.newPage();
      const consoleErrors = [];
      const badResponses = [];
      page.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(msg.text().slice(0, 200)); });
      page.on('pageerror', (error) => consoleErrors.push(`pageerror: ${error.message.slice(0, 200)}`));
      page.on('response', (res) => { if (res.status() >= 400) badResponses.push(`${res.status()} ${res.url().slice(0, 120)}`); });
      const response = await page.goto(opts.url, { waitUntil: 'networkidle', timeout: 45_000 }).catch(() => page.goto(opts.url, { waitUntil: 'load', timeout: 45_000 }));
      for (const click of opts.clicks) await page.click(click, { timeout: 10_000 });
      if (opts.wait) await page.waitForTimeout(opts.wait);
      const file = path.join(outDir, `${opts.name || slug(opts.url)}-${view}.png`);
      let what = 'viewport';
      if (opts.selector) {
        const locator = page.locator(opts.selector).first();
        if (await locator.count()) {
          await locator.scrollIntoViewIfNeeded();
          const box = await locator.boundingBox();
          await locator.screenshot({ path: file, animations: 'disabled' });
          what = `element ${Math.round(box?.width || 0)}x${Math.round(box?.height || 0)}`;
        } else {
          failed = true;
          const similar = await page.evaluate((sel) => {
            const token = sel.replace(/[^a-z0-9_-]+/gi, ' ').trim().split(' ').pop() || '';
            return [...document.querySelectorAll(`[class*="${token}"], [id*="${token}"]`)].slice(0, 5).map((el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : ''}`);
          }, opts.selector).catch(() => []);
          console.log(`${view}: selector not found: ${opts.selector}${similar.length ? ` (similar: ${similar.join(', ')})` : ''}`);
          await context.close();
          continue;
        }
      } else {
        await page.screenshot({ path: file, fullPage: opts.full, animations: 'disabled' });
        what = opts.full ? 'full page' : 'viewport';
      }
      console.log(`${view} ${vp.width}x${vp.height}: ${file} (${what}; HTTP ${response?.status() ?? '?'})`);
      if (consoleErrors.length) console.log(`  console errors (${consoleErrors.length}): ${[...new Set(consoleErrors)].slice(0, 5).join(' | ')}`);
      if (badResponses.length) console.log(`  failed requests (${badResponses.length}): ${[...new Set(badResponses)].slice(0, 5).join(' | ')}`);
      await context.close();
    }
  } catch (error) {
    failed = true;
    console.log(`shot: ${error.message.split('\n')[0]}`);
  } finally {
    await browser.close();
  }
  process.exitCode = failed ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
