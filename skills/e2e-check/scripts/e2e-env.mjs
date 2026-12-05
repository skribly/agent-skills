#!/usr/bin/env node
/*
 * Tells the e2e-check skill what it can use before it walks a feature: whether the project has Playwright (the
 * package, a config, its baseURL, a webServer that would start a second copy of the app, a headless: false that
 * would open a window) or only Cypress, and which local URL already answers (from --url, the Playwright baseURL, a
 * port in the profile's dev command, then the usual dev ports). It only reads files and opens TCP connections to
 * localhost; it starts nothing.
 * Usage: node e2e-env.mjs [--url <http://localhost:port>] [--project <dir>] [--json]
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEV_PORTS = [3000, 5173, 4321, 8000, 8080, 4200, 5000, 8888];
const CONFIGS = ['playwright.config.ts', 'playwright.config.js', 'playwright.config.mjs', 'playwright.config.cjs', 'playwright.config.mts'];
const CYPRESS = ['cypress.config.ts', 'cypress.config.js', 'cypress.config.mjs', 'cypress.config.cjs', 'cypress.json'];

const readJson = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; } };

export function readConfig(text) {
  const base = text.match(/baseURL\s*:\s*['"`]([^'"`\s]+)['"`]/);
  const webServer = /\bwebServer\s*:/.test(text);
  return {
    baseURL: base ? base[1] : null,
    webServer,
    reuse: webServer ? /reuseExistingServer\s*:\s*(true|!\s*process\.env\.CI)/.test(text) : null,
    headed: /headless\s*:\s*false/.test(text)
  };
}

export function portFromCommand(command) {
  const m = String(command || '').match(/(?:--port[ =]|-p\s+|PORT=)(\d{2,5})\b/);
  return m ? Number(m[1]) : null;
}

export function detect(root) {
  const pkg = readJson(path.join(root, 'package.json')) || {};
  const deps = { ...pkg.dependencies, ...pkg.devDependencies };
  const config = CONFIGS.find((f) => existsSync(path.join(root, f))) || null;
  const settings = config ? readConfig(readFileSync(path.join(root, config), 'utf8')) : { baseURL: null, webServer: false, reuse: null, headed: false };
  const profile = readJson(path.join(root, '.skribly', 'project.json')) || {};
  const devCommand = profile.commands?.dev || pkg.scripts?.dev || '';
  return {
    playwright: Boolean(deps['@playwright/test'] || deps.playwright) || Boolean(config),
    config,
    ...settings,
    cypress: Boolean(deps.cypress) || CYPRESS.some((f) => existsSync(path.join(root, f))),
    devPort: portFromCommand(devCommand),
    scripts: Object.keys(pkg.scripts || {}).filter((s) => /e2e|playwright/.test(s))
  };
}

export function candidates({ url, baseURL, devPort }) {
  const out = [];
  const add = (u) => {
    try {
      const parsed = new URL(u);
      if (!['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)) return;
      const port = Number(parsed.port || (parsed.protocol === 'https:' ? 443 : 80));
      if (!out.some((c) => c.port === port)) out.push({ url: `${parsed.protocol}//${parsed.host}`, port });
    } catch {}
  };
  if (url) add(url);
  if (baseURL) add(baseURL);
  if (devPort) add(`http://localhost:${devPort}`);
  for (const p of DEV_PORTS) add(`http://localhost:${p}`);
  return out;
}

export function answers(port, host = '127.0.0.1', timeout = 400) {
  return new Promise((resolve) => {
    const socket = net.connect({ port, host });
    const done = (ok) => { socket.destroy(); resolve(ok); };
    socket.setTimeout(timeout, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

export async function environment(root, { url } = {}) {
  const found = detect(root);
  const list = candidates({ url, baseURL: found.baseURL, devPort: found.devPort });
  const running = [];
  for (const c of list) if (await answers(c.port)) running.push(c.url);
  const warnings = [];
  if (found.headed) warnings.push(`${found.config} sets headless: false; pass no --headed and override with headless: true for this run`);
  if (found.webServer && !found.reuse && running.length) warnings.push(`${found.config} has a webServer without reuseExistingServer: it would start a second copy; ask before running, or reuse the running app`);
  return { ...found, running, checked: list.map((c) => c.port), warnings };
}

async function main(argv) {
  const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  const root = path.resolve(opt('--project') || '.');
  const env = await environment(root, { url: opt('--url') });
  if (argv.includes('--json')) { console.log(JSON.stringify(env, null, 2)); return 0; }
  const tool = env.playwright ? `playwright${env.config ? ` (${env.config}${env.baseURL ? `, baseURL ${env.baseURL}` : ''})` : ' (no config)'}` : env.cypress ? 'cypress only' : 'none';
  console.log(`browser tests: ${tool}`);
  console.log(env.running.length ? `running: ${env.running.join(', ')} (use it; never start a second copy)` : `running: nothing answers on ${env.checked.join(', ')}`);
  if (env.scripts.length) console.log(`scripts: ${env.scripts.map((s) => `npm run ${s}`).join(', ')}`);
  for (const w of env.warnings) console.log(`warning: ${w}`);
  return 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
