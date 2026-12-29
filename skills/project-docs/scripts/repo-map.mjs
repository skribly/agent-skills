#!/usr/bin/env node
/*
 * Compact map of a repository for writing docs: tree, manifests, scripts, entry points, env names, CI.
 * Usage: node repo-map.mjs [dir] [--depth 3] [--max-entries 400]
 */

import { runFile } from './launch.mjs';
import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP = new Set(['node_modules', 'vendor', '.git', 'dist', 'build', 'out', 'coverage', '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache', 'target', '__pycache__', '.venv', 'venv', '.idea', '.vscode', '.tasks', 'tmp', 'storage', 'public/build']);

const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
};
const readText = (file, max = 200_000) => {
  try {
    const text = readFileSync(file, 'utf8');
    return text.length > max ? text.slice(0, max) : text;
  } catch {
    return '';
  }
};

function listFiles(root) {
  try {
    const out = runFile('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 });
    return out.split('\n').filter(Boolean);
  } catch {
    const files = [];
    const walk = (dir, rel, depth) => {
      if (depth > 8 || files.length > 20000) return;
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (SKIP.has(entry.name) || entry.name.startsWith('.git')) continue;
        const r = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) walk(path.join(dir, entry.name), r, depth + 1);
        else files.push(r);
      }
    };
    walk(root, '', 0);
    return files;
  }
}

export function tree(files, depth = 3, maxEntries = 400) {
  const root = { dirs: new Map(), files: 0 };
  for (const file of files) {
    const parts = file.split('/');
    if (parts.some((p) => SKIP.has(p))) continue;
    let node = root;
    parts.slice(0, -1).forEach((part) => {
      if (!node.dirs.has(part)) node.dirs.set(part, { dirs: new Map(), files: 0, names: [] });
      node = node.dirs.get(part);
      node.total = (node.total || 0) + 1;
    });
    node.files++;
    (node.names ||= []).push(parts.at(-1));
  }
  const lines = [];
  const render = (node, prefix, level) => {
    const dirs = [...node.dirs.entries()].sort((a, b) => a[0].localeCompare(b[0]));
    for (const [name, child] of dirs) {
      if (lines.length >= maxEntries) return;
      lines.push(`${prefix}${name}/ (${child.total})`);
      if (level < depth) render(child, `${prefix}  `, level + 1);
    }
    if (level <= 1 && node.names) {
      const shown = node.names.slice(0, 25);
      for (const name of shown) lines.push(`${prefix}${name}`);
      if (node.names.length > shown.length) lines.push(`${prefix}… ${node.names.length - shown.length} more files`);
    }
  };
  render(root, '', 1);
  return lines;
}

const ENTRY = /^(src\/)?(index|main|app|server|cli)\.(m?[jt]sx?|py|go|php|rb|rs)$|^(src\/)?main\.rs$|^cmd\/[^/]+\/main\.go$|^public\/index\.php$|^manage\.py$|^artisan$|^bin\/[^/]+$/;
const CI = /^(\.github\/workflows\/[^/]+\.ya?ml|\.gitlab-ci\.yml|Jenkinsfile|bitbucket-pipelines\.yml|\.circleci\/config\.yml|azure-pipelines\.yml)$/;
const CONTAINER = /(^|\/)(Dockerfile[^/]*|docker-compose[^/]*\.ya?ml|compose\.ya?ml|Procfile|fly\.toml|vercel\.json|netlify\.toml|render\.yaml)$/;

const ENV_LINE_END = /[\n\r\u2028\u2029]/;
const ENV_SPACE = /\s/;
const ENV_CHAR = /[A-Z0-9_]/;

function envNames(text) {
  const names = [];
  let at = 0;
  while (at < text.length) {
    while (at < text.length && ENV_SPACE.test(text[at])) at += 1;
    if (at >= text.length) break;
    const start = at;
    if (text[at] >= 'A' && text[at] <= 'Z') {
      at += 1;
      while (at < text.length && ENV_CHAR.test(text[at])) at += 1;
      const end = at;
      let crossedLine = false;
      while (at < text.length && ENV_SPACE.test(text[at])) {
        if (ENV_LINE_END.test(text[at])) crossedLine = true;
        at += 1;
      }
      if (text[at] === '=') {
        names.push(text.slice(start, end));
        at += 1;
      } else if (crossedLine) {
        continue;
      }
    }
    while (at < text.length && !ENV_LINE_END.test(text[at])) at += 1;
    at += 1;
  }
  return names;
}

export function summarise(root, files) {
  const out = [];
  const pkg = readJson(path.join(root, 'package.json'));
  if (pkg) {
    const deps = { ...pkg.dependencies };
    const dev = { ...pkg.devDependencies };
    out.push(`package.json: ${pkg.name || '(no name)'}${pkg.version ? `@${pkg.version}` : ''}${pkg.type ? ` · type ${pkg.type}` : ''}${pkg.engines?.node ? ` · node ${pkg.engines.node}` : ''}${pkg.workspaces ? ' · workspaces' : ''}`);
    if (pkg.scripts) out.push(`  scripts: ${Object.entries(pkg.scripts).map(([k, v]) => `${k}=${String(v).slice(0, 60)}`).join(' | ')}`);
    if (Object.keys(deps).length) out.push(`  deps (${Object.keys(deps).length}): ${Object.entries(deps).slice(0, 40).map(([k, v]) => `${k}@${v}`).join(', ')}`);
    if (Object.keys(dev).length) out.push(`  devDeps (${Object.keys(dev).length}): ${Object.keys(dev).slice(0, 40).join(', ')}`);
  }
  const composer = readJson(path.join(root, 'composer.json'));
  if (composer) {
    out.push(`composer.json: ${composer.name || ''} · php ${composer.require?.php || '?'}`);
    out.push(`  require: ${Object.entries(composer.require || {}).slice(0, 30).map(([k, v]) => `${k}@${v}`).join(', ')}`);
    if (composer.scripts) out.push(`  scripts: ${Object.keys(composer.scripts).join(', ')}`);
  }
  const pyproject = readText(path.join(root, 'pyproject.toml'));
  if (pyproject) {
    const name = pyproject.match(/^name\s*=\s*"([^"]+)"/m)?.[1];
    out.push(`pyproject.toml: ${name || ''}${/\[tool\.poetry\]/.test(pyproject) ? ' · poetry' : ''}${/\[tool\.pytest/.test(pyproject) ? ' · pytest' : ''}${/\[tool\.ruff/.test(pyproject) ? ' · ruff' : ''}`);
  }
  if (existsSync(path.join(root, 'requirements.txt'))) out.push(`requirements.txt: ${readText(path.join(root, 'requirements.txt')).split('\n').filter((l) => l.trim() && !l.startsWith('#')).length} packages`);
  const gomod = readText(path.join(root, 'go.mod'));
  if (gomod) out.push(`go.mod: ${gomod.match(/^module\s+(\S+)/m)?.[1] || ''} · go ${gomod.match(/^go\s+(\S+)/m)?.[1] || '?'}`);
  const cargo = readText(path.join(root, 'Cargo.toml'));
  if (cargo) out.push(`Cargo.toml: ${cargo.match(/^name\s*=\s*"([^"]+)"/m)?.[1] || ''}`);
  const makefile = readText(path.join(root, 'Makefile'));
  if (makefile) out.push(`Makefile targets: ${[...makefile.matchAll(/^([A-Za-z0-9_.-]+):(?!=)/gm)].map((m) => m[1]).filter((t) => !t.startsWith('.')).slice(0, 25).join(', ')}`);

  const entries = files.filter((f) => ENTRY.test(f)).slice(0, 15);
  if (entries.length) out.push(`entry points: ${entries.join(', ')}`);
  const ci = files.filter((f) => CI.test(f));
  if (ci.length) out.push(`ci: ${ci.join(', ')}`);
  const containers = files.filter((f) => CONTAINER.test(f)).slice(0, 10);
  if (containers.length) out.push(`deploy/containers: ${containers.join(', ')}`);
  const docs = files.filter((f) => /^(README|CONTRIBUTING|ARCHITECTURE|AGENTS|CLAUDE|GEMINI)\.md$|^(docs|\.docs)\//i.test(f)).slice(0, 20);
  if (docs.length) out.push(`docs: ${docs.join(', ')}`);

  const envFile = ['.env.example', '.env.sample', '.env.dist', '.env.template'].find((f) => existsSync(path.join(root, f)));
  if (envFile) {
    const names = envNames(readText(path.join(root, envFile)));
    out.push(`env (${envFile}, names only): ${names.slice(0, 60).join(', ')}`);
  }
  const ext = {};
  for (const f of files) {
    const e = path.extname(f).toLowerCase() || '(none)';
    ext[e] = (ext[e] || 0) + 1;
  }
  out.push(`files: ${files.length} · by type: ${Object.entries(ext).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([e, n]) => `${e} ${n}`).join(', ')}`);
  return out;
}

function main(argv) {
  const dir = path.resolve(argv.find((a) => !a.startsWith('--') && !/^\d+$/.test(a)) || '.');
  const depthIndex = argv.indexOf('--depth');
  const depth = depthIndex >= 0 ? Number(argv[depthIndex + 1]) || 3 : 3;
  const maxIndex = argv.indexOf('--max-entries');
  const max = maxIndex >= 0 ? Number(argv[maxIndex + 1]) || 400 : 400;
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    console.error(`repo-map: not a directory: ${dir}`);
    process.exit(1);
  }
  const files = listFiles(dir);
  console.log(`# ${path.basename(dir)}`);
  console.log(summarise(dir, files).join('\n'));
  console.log('\n## tree (dir/ (files below))');
  console.log(tree(files, depth, max).join('\n'));
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
