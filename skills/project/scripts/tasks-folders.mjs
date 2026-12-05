#!/usr/bin/env node
/*
 * Writes the conventions of the local work folders, .tasks/plans/README.md and .tasks/specs/README.md (naming,
 * contents, how a plan links its specs, the life cycle), from this skill's templates. A README that exists is
 * kept as it is, so a team's own wording wins. .tasks/ stays out of git; the script says so when .gitignore misses it.
 * Usage: node tasks-folders.mjs [--project <dir>] [--dry-run]
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const FOLDERS = [
  ['.tasks/plans/README.md', 'plans-README.md'],
  ['.tasks/specs/README.md', 'specs-README.md']
];

const ignored = (root) => {
  const file = path.join(root, '.gitignore');
  return existsSync(file) && readFileSync(file, 'utf8').split('\n').some((l) => /^\/?\.tasks\/?(\*\*?)?$/.test(l.trim()));
};

export function writeTaskFolders(root, { dryRun = false } = {}) {
  const result = FOLDERS.map(([target, template]) => {
    const file = path.join(root, target);
    if (existsSync(file)) return { target, action: 'kept' };
    if (!dryRun) {
      mkdirSync(path.dirname(file), { recursive: true });
      writeFileSync(file, readFileSync(path.join(HERE, '..', 'templates', template), 'utf8'));
    }
    return { target, action: dryRun ? 'would write' : 'wrote' };
  });
  return { result, ignored: ignored(root) };
}

function main(argv) {
  const at = argv.indexOf('--project');
  const root = path.resolve(at >= 0 ? argv[at + 1] || '.' : '.');
  const { result, ignored: isIgnored } = writeTaskFolders(root, { dryRun: argv.includes('--dry-run') });
  for (const r of result) console.log(`${r.action.padEnd(11)} ${r.target}`);
  if (!isIgnored) console.log('note: .gitignore has no .tasks/ line; add it so plans and specs stay local');
  return 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
