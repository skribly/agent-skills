#!/usr/bin/env node
/*
 * Where a refactor pays: code that is both changed often and hard to read. For every tracked code file it counts the
 * commits of the last months that touched it (git log, merges left out), its lines, the deepest indentation and the
 * longest run of lines without a return to the outer level (a stand-in for the longest function), and ranks by
 * commits x complexity, where complexity is the lines plus three times the lines indented four levels or more. Files
 * nobody touches rank low however ugly they are: leave those alone. Tests, generated and minified files are left out.
 * The numbers order the reading, they do not judge the code.
 * Usage: node hotspots.mjs [folder] [--months 12] [--top 10] [--json]
 *        exit 0, or 2 for wrong usage or no git repository
 */
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, hasCommit, json, readArgs, readText, repoRoot, shown, slash, trackedFiles, unquote, unreadNote } from './diff-lines.mjs';

const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|py|php|rb|go|rs|java|kt|cs|swift|dart|scala)$/;
const LEFT_OUT = /(^|\/)(?:tests?|specs?|__tests__|e2e|fixtures?|migrations|generated|__generated__)\/|[._-](?:test|spec|min|generated)\.[a-z]+$|\.d\.ts$|(^|\/)test_[^/]+\.py$|_test\.go$/;

export function shapeOf(text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  const widths = lines.map((l) => (l.match(/^[ \t]*/)[0].replace(/\t/g, '    ')).length).filter((w) => w > 0);
  const unit = widths.length ? Math.max(1, Math.min(...widths.slice(0, 200), 8)) : 2;
  let deepest = 0;
  let deep = 0;
  let longest = 0;
  let run = 0;
  for (const line of lines) {
    const level = Math.round(line.match(/^[ \t]*/)[0].replace(/\t/g, '    ').length / unit);
    deepest = Math.max(deepest, level);
    if (level >= 4) deep += 1;
    run = level >= 1 ? run + 1 : 0;
    longest = Math.max(longest, run);
  }
  return { lines: lines.length, deepest, deep, longest, complexity: lines.length + deep * 3 };
}

export function countCommits(log) {
  const counts = new Map();
  for (const file of log.split('\n').filter(Boolean).map(unquote)) counts.set(file, (counts.get(file) || 0) + 1);
  return counts;
}

export function rank(files, counts, read) {
  return files.filter((f) => CODE.test(f) && !LEFT_OUT.test(f) && counts.has(f)).flatMap((file) => {
    const text = read(file);
    if (text === null) return [];
    const shape = shapeOf(text);
    return [{ file, commits: counts.get(file), ...shape, score: counts.get(file) * shape.complexity }];
  }).sort((a, b) => b.score - a.score || a.file.localeCompare(b.file));
}

export function format(rows, { months, top }) {
  if (!rows.length) return `hotspots: no code file changed in the last ${months} month(s)`;
  const lines = [`hotspots: ${rows.length} code file(s) changed in the last ${months} month(s), the top ${Math.min(top, rows.length)} by commits x complexity`, 'commits  lines  longest block  deepest  file'];
  for (const r of rows.slice(0, top)) lines.push(`${String(r.commits).padStart(7)}  ${String(r.lines).padStart(5)}  ${String(r.longest).padStart(13)}  ${String(r.deepest).padStart(7)}  ${r.file}`);
  return lines.map(shown).join('\n');
}

function main(argv) {
  let opts;
  try {
    opts = readArgs(argv, ['months', 'top']);
    for (const key of ['months', 'top']) if (opts[key] !== undefined && !/^[1-9]\d{0,2}$/.test(opts[key])) throw new Error(`--${key} takes a number from 1 to 999`);
    if (opts._.length > 1 || opts.help) throw new Error('usage: hotspots.mjs [folder] [--months 12] [--top 10] [--json]');
  } catch (error) { console.error(error.message); return 2; }
  const root = repoRoot();
  if (!root) { console.error('hotspots: not a git repository'); return 2; }
  const months = Number(opts.months || 12);
  const folder = opts._[0] ? slash(path.relative(root, path.resolve(opts._[0]))) : '';
  let log = '';
  let tracked;
  try {
    if (hasCommit(root)) log = git(['log', `--since=${months}.months`, '--no-merges', '--name-only', '--format='], root);
    tracked = trackedFiles(root);
  } catch (error) { console.error(`hotspots: git failed: ${error.message.split('\n')[0]}`); return 2; }
  const files = tracked.filter((f) => !folder || f === folder || f.startsWith(`${folder}/`));
  const unread = [];
  const rows = rank(files, countCommits(log), (f) => {
    const text = readText(path.join(root, f));
    if (text === null && existsSync(path.join(root, f))) unread.push(f);
    return text;
  });
  if (unread.length) console.error(unreadNote(unread));
  console.log(opts.json ? json(rows) : format(rows, { months, top: Number(opts.top || 10) }));
  return 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
