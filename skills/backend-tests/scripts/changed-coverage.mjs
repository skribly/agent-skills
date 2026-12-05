#!/usr/bin/env node
/*
 * Coverage of the lines you changed, not of the whole project. Reads Cobertura XML or LCOV
 * (pytest-cov, coverage.py, PHPUnit, Jest/Vitest, Go via gocover-cobertura, JaCoCo via converters)
 * and the git diff, then lists changed lines that no test executed.
 * Usage: node changed-coverage.mjs <coverage.xml|lcov.info> [--base origin/main] [--json]
 */

import { revArgs, runFile } from './launch.mjs';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const norm = (p) => p.replace(/\\/g, '/').replace(/^\.\//, '');

export function parseCobertura(xml) {
  const files = new Map();
  const sources = [...xml.matchAll(/<source>([^<]*)<\/source>/g)].map((m) => norm(m[1].trim()));
  for (const cls of xml.matchAll(/<class\b[^>]*\bfilename="([^"]+)"[^>]*>([\s\S]*?)<\/class>/g)) {
    const name = norm(cls[1]);
    const lines = files.get(name) || new Map();
    for (const line of cls[2].matchAll(/<line\b[^>]*\bnumber="(\d+)"[^>]*\bhits="(\d+)"/g)) {
      lines.set(Number(line[1]), Math.max(lines.get(Number(line[1])) || 0, Number(line[2])));
    }
    files.set(name, lines);
  }
  return { files, sources };
}

export function parseLcov(text) {
  const files = new Map();
  let current = null;
  for (const raw of text.split(/\r?\n/)) {
    if (raw.startsWith('SF:')) {
      current = new Map();
      files.set(norm(raw.slice(3).trim()), current);
    } else if (raw.startsWith('DA:') && current) {
      const [line, hits] = raw.slice(3).split(',');
      current.set(Number(line), Math.max(current.get(Number(line)) || 0, Number(hits)));
    } else if (raw === 'end_of_record') {
      current = null;
    }
  }
  return { files, sources: [] };
}

export function changedLines(diff) {
  const out = new Map();
  let file = null;
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('+++ ')) {
      file = raw.slice(4) === '/dev/null' ? null : norm(raw.slice(4).replace(/^b\//, ''));
      if (file && !out.has(file)) out.set(file, []);
      continue;
    }
    const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/);
    if (hunk && file) {
      const start = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      for (let n = start; n < start + count; n++) out.get(file).push(n);
    }
  }
  return out;
}

const ranges = (nums) => {
  const out = [];
  for (const n of nums) {
    const last = out[out.length - 1];
    if (last && n === last[1] + 1) last[1] = n;
    else out.push([n, n]);
  }
  return out.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)).join(', ');
};

export function report(coverage, changed, root = '') {
  const keys = [...coverage.files.keys()];
  const find = (file) => {
    if (coverage.files.has(file)) return coverage.files.get(file);
    const rel = root ? norm(path.relative(root, file)) : file;
    const hit = keys.find((k) => file.endsWith(`/${k}`) || k.endsWith(`/${file}`) || k === rel || coverage.sources.some((s) => norm(path.join(s, k)).endsWith(file)));
    return hit ? coverage.files.get(hit) : null;
  };
  const rows = [];
  let total = 0;
  let covered = 0;
  for (const [file, lines] of changed) {
    const cov = find(file);
    if (!cov) {
      rows.push({ file, measured: 0, uncovered: [], note: 'not in coverage report' });
      continue;
    }
    const executable = lines.filter((n) => cov.has(n));
    const uncovered = executable.filter((n) => cov.get(n) === 0);
    total += executable.length;
    covered += executable.length - uncovered.length;
    rows.push({ file, measured: executable.length, uncovered });
  }
  return { percent: total ? Math.round((covered / total) * 100) : null, total, covered, rows };
}

export function format(r) {
  const out = [`changed executable lines: ${r.total}, covered ${r.covered}${r.percent === null ? '' : ` (${r.percent}%)`}`];
  for (const row of r.rows) {
    if (row.note) out.push(`  ? ${row.file}: ${row.note}`);
    else if (row.uncovered.length) out.push(`  - ${row.file}: uncovered ${ranges(row.uncovered)} (${row.uncovered.length}/${row.measured})`);
  }
  if (r.rows.every((row) => !row.note && !row.uncovered.length)) out.push('  every changed executable line is covered');
  return out.join('\n');
}

const revs = (list, command) => {
  try { return revArgs(list, { command }); } catch (error) { console.error(`changed-coverage: ${error.message}`); process.exit(2); }
};

function main(argv) {
  const file = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--base');
  if (!file || !existsSync(file)) {
    console.error('usage: node changed-coverage.mjs <coverage.xml|lcov.info> [--base origin/main] [--json]');
    process.exit(2);
  }
  const text = readFileSync(file, 'utf8');
  const coverage = /<coverage\b/.test(text) ? parseCobertura(text) : parseLcov(text);
  const git = (args) => runFile('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 128 * 1024 * 1024 });
  const root = git(['rev-parse', '--show-toplevel']).trim();
  const baseIndex = argv.indexOf('--base');
  let base = baseIndex >= 0 ? argv[baseIndex + 1] : '';
  if (!base) for (const b of ['origin/main', 'origin/master', 'origin/develop', 'main', 'master']) {
    try { git(['rev-parse', '--verify', '--quiet', b]); base = b; break; } catch {}
  }
  let diff = git(['diff', '-U0', '--no-color', 'HEAD']);
  if (base) {
    const range = revs([`${base}...HEAD`]);
    try { diff = `${git(['diff', '-U0', '--no-color', ...range, '--'])}\n${diff}`; } catch {}
  }
  const changed = changedLines(diff);
  for (const [f, lines] of changed) changed.set(f, [...new Set(lines)].sort((a, b) => a - b));
  const result = report(coverage, changed, root);
  console.log(argv.includes('--json') ? JSON.stringify(result, null, 2) : format(result));
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
