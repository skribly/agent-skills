#!/usr/bin/env node
/*
 * One dependency-update preset for every repository: writes .github/dependabot.yml from the detected stack, with one
 * entry per ecosystem and folder (npm, bun, composer, pip, uv, bundler, gomod, cargo, maven, gradle, nuget, docker,
 * docker-compose, terraform, github-actions), checked weekly on one day and time, the minor and patch versions of an
 * ecosystem grouped into one pull request, majors one by one, and security updates grouped apart so they come at once
 * (Dependabot opens those as soon as an advisory appears, when the repository's security updates are on).
 * The file carries no comment (the YAML rule of the repository standard). Without --write it prints the file; with
 * --write it writes it only when none exists or the existing one is the same, unless --force.
 * Usage: node dependabot.mjs [dir] [--day monday] [--time 05:00] [--timezone Europe/Warsaw] [--limit 5] [--write]
 *   [--force]
 */

import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { detectStack, listFiles } from './stack.mjs';

export const FILE = '.github/dependabot.yml';
const DAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const MANIFESTS = [
  [/(^|\/)package\.json$/, (files, dir) => (files.includes(path.posix.join(dir, 'bun.lock')) || files.includes(path.posix.join(dir, 'bun.lockb')) ? 'bun' : 'npm')],
  [/(^|\/)composer\.json$/, () => 'composer'],
  [/(^|\/)(pyproject\.toml|requirements[^/]*\.txt|Pipfile|setup\.py)$/, (files, dir) => (files.includes(path.posix.join(dir, 'uv.lock')) ? 'uv' : 'pip')],
  [/(^|\/)Gemfile$/, () => 'bundler'],
  [/(^|\/)go\.mod$/, () => 'gomod'],
  [/(^|\/)Cargo\.toml$/, () => 'cargo'],
  [/(^|\/)pom\.xml$/, () => 'maven'],
  [/(^|\/)build\.gradle(\.kts)?$/, () => 'gradle'],
  [/(^|\/)[^/]+\.(csproj|fsproj)$/, () => 'nuget'],
  [/(^|\/)(Dockerfile[^/]*|Containerfile)$/, () => 'docker'],
  [/(^|\/)(docker-)?compose[^/]*\.ya?ml$/, () => 'docker-compose'],
  [/(^|\/)[^/]+\.tf$/, () => 'terraform']
];
const SKIP = /(^|\/)(test|tests|fixtures|examples?|vendor|node_modules|templates?)\//;

export function ecosystems(root, files = listFiles(root)) {
  const seen = new Map();
  for (const f of files) {
    if (SKIP.test(f) || f.split('/').length > 3) continue;
    for (const [re, eco] of MANIFESTS) {
      if (!re.test(f)) continue;
      const dir = path.posix.dirname(f);
      const ecosystem = eco(files, dir);
      seen.set(`${ecosystem} ${dir}`, { ecosystem, directory: dir === '.' ? '/' : `/${dir}` });
    }
  }
  if (detectStack(root, files).ci.some((f) => f.startsWith('.github/workflows/'))) seen.set('github-actions /', { ecosystem: 'github-actions', directory: '/' });
  return [...seen.values()].sort((a, b) => a.ecosystem.localeCompare(b.ecosystem) || a.directory.localeCompare(b.directory));
}

export function render(entries, { day = 'monday', time = '05:00', timezone = 'Europe/Warsaw', limit = 5 } = {}) {
  if (!DAYS.includes(day)) throw new Error(`--day must be one of ${DAYS.join(', ')}`);
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw new Error('--time must be HH:MM');
  if (!/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(timezone)) throw new Error('--timezone must be an IANA name such as Europe/Warsaw');
  const out = ['version: 2', 'updates:'];
  for (const e of entries) {
    out.push(
      `  - package-ecosystem: "${e.ecosystem}"`,
      `    directory: "${e.directory}"`,
      '    schedule:',
      '      interval: "weekly"',
      `      day: "${day}"`,
      `      time: "${time}"`,
      `      timezone: "${timezone}"`,
      `    open-pull-requests-limit: ${limit}`,
      '    groups:',
      '      security:',
      '        applies-to: security-updates',
      '        patterns:',
      '          - "*"',
      '      minor-and-patch:',
      '        applies-to: version-updates',
      '        patterns:',
      '          - "*"',
      '        update-types:',
      '          - "minor"',
      '          - "patch"'
    );
  }
  return `${out.join('\n')}\n`;
}

function main(argv) {
  const opt = (name, fallback) => {
    const at = argv.indexOf(`--${name}`);
    return at === -1 ? fallback : argv[at + 1];
  };
  const valued = new Set(['day', 'time', 'timezone', 'limit']);
  const dir = path.resolve(argv.find((a, i) => !a.startsWith('--') && !valued.has(argv[i - 1]?.slice(2))) || '.');
  const entries = ecosystems(dir);
  if (!entries.length) {
    console.log('no package manager, container or workflow found; nothing for Dependabot to watch');
    return 0;
  }
  const limit = Number(opt('limit', 5));
  const text = render(entries, { day: opt('day', 'monday'), time: opt('time', '05:00'), timezone: opt('timezone', 'Europe/Warsaw'), limit: Number.isInteger(limit) && limit > 0 ? limit : 5 });
  if (!argv.includes('--write')) {
    process.stdout.write(text);
    return 0;
  }
  const file = path.join(dir, ...FILE.split('/'));
  const current = existsSync(file) ? readFileSync(file, 'utf8') : null;
  if (current === text) {
    console.log(`${FILE} is up to date`);
    return 0;
  }
  if (current !== null && !argv.includes('--force')) {
    console.log(`${FILE} exists and differs; nothing written (compare with the printed preset, or pass --force)`);
    return 1;
  }
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, text);
  console.log(`wrote ${FILE}: ${entries.map((e) => `${e.ecosystem} ${e.directory}`).join(', ')}`);
  return 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
