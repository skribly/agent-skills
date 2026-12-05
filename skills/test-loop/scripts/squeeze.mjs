#!/usr/bin/env node
/*
 * Condenses test/lint/build output into counts + failing blocks + file:line locations.
 * Usage:
 *   node squeeze.mjs [--context 8] [--max 12] -- <command ...>   run the command, keep its exit code
 *   <command> 2>&1 | node squeeze.mjs [--context 8] [--max 12]   summarise existing output
 */

import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { shellCommand } from './launch.mjs';
import { fileURLToPath } from 'node:url';

const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07/g;
const MAX_BYTES = 32 * 1024 * 1024;
const LINE_CAP = 300;

const SUMMARY = [
  /^\s*Tests?:\s+.*\b(passed|failed|total)\b/i,
  /^\s*Test Suites:\s+/i,
  /^\s*Test Files\s+\d+/i,
  /^\s*Tests\s+\d+\s+(passed|failed)/i,
  /^\s*(#|ℹ)\s*(tests|pass|fail|cancelled|skipped|todo)\s+\d+\s*$/i,
  /^\s*\d+\s+(passing|failing|pending)\b/i,
  /^=+ .*\b(passed|failed|errors?)\b.* in [\d.]+s/i,
  /^(OK \(\d+ tests?|Tests: \d+, Assertions:|FAILURES!|ERRORS!)/,
  /^(ok|FAIL)\s+\S+\s+[\d.]+s$/,
  /^Found \d+ errors?\b/,
  /^\s*[✖x]\s*\d+ problems?\b/i, // eslint
  /^test result: /, // cargo
  /^\s*\d+ (errors?|warnings?) (found|generated)/i
];

const FAILURE = [
  /^\s*●\s+\S/,
  /^\s*(FAIL|×|✗|✕|✖)\s+\S/,
  /^\s*not ok \d+/,
  /^--- FAIL:/,
  /^(FAILED|ERROR)\s+\S/,
  /^E\s{2,}\S/,
  /error TS\d+:/,
  /^\s*\d+:\d+\s+error\s+/, // eslint stylish
  /^\S.*:\d+:\d+:\s*(error|fatal error)\b/i,
  /Traceback \(most recent call last\)/,
  /^panic:/,
  /^\s*\d+\)\s+\S/,
  /\b(AssertionError|TypeError|ReferenceError|SyntaxError)\b/,
  /^\s*Error:\s+\S/,
  /npm ERR!|ERR_PNPM_|error Command failed/
];

const NOISE = /node_modules[\\/]|\(?node:[a-z_]+|internal\/|^\s*at (process\.|Module\.|new Promise|async Promise)/;
const LOCATION = /((?:(?<![A-Za-z])[A-Za-z]:)?[\w./\\@-]+\.(?:[cm]?[jt]sx?|vue|svelte|py|php|go|rb|rs|java|kt|cs|css|scss|html|twig))[:(](\d+)(?::(\d+))?/g;

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function squeeze(text, { context = 8, max = 12, exitCode = null, cwd = process.cwd() } = {}) {
  const here = cwd ? new RegExp(`(file:///?)?${cwd.split(/[\\/]/).map(escapeRe).join('[\\\\/]')}[\\\\/]`, 'gi') : null;
  let clean = text.replace(ANSI, '').replace(/\r\n?/g, '\n');
  if (here) clean = clean.replace(here, '');
  const lines = clean.split('\n').map((l) => (l.length > LINE_CAP ? `${l.slice(0, LINE_CAP)}…` : l));
  const summary = [...new Set(lines.filter((l) => SUMMARY.some((re) => re.test(l))).map((l) => l.trim()))];

  const anchors = [];
  lines.forEach((line, i) => {
    if (FAILURE.some((re) => re.test(line)) && !NOISE.test(line)) anchors.push(i);
  });

  const blocks = [];
  let lastEnd = -1;
  for (const start of anchors) {
    if (start <= lastEnd) continue;
    const block = [];
    // eslint/stylish: show the file header that owns this error line once.
    if (/^\s*\d+:\d+\s+(error|warning)\s+/.test(lines[start])) {
      for (let j = start - 1; j >= 0; j--) {
        if (lines[j] && !/^\s/.test(lines[j])) {
          if (!blocks.some((b) => b[0] === lines[j])) block.push(lines[j]);
          break;
        }
      }
    }
    let end = start;
    for (let j = start; j < lines.length && j < start + context; j++) {
      if (j > start && !lines[j].trim() && block.length >= 3) break;
      if (j > start && FAILURE.slice(0, 4).some((re) => re.test(lines[j]))) break;
      if (!NOISE.test(lines[j])) block.push(lines[j]);
      end = j;
    }
    lastEnd = end;
    blocks.push(block.filter((l, k) => l.trim() || k === 0));
  }

  const shown = blocks.slice(0, max);
  const locations = new Set();
  for (const line of shown.flat()) {
    for (const m of line.matchAll(LOCATION)) if (!/node_modules/.test(m[1])) locations.add(`${m[1]}:${m[2]}`);
  }

  const out = [];
  if (summary.length) out.push(`summary: ${summary.slice(-6).join(' | ')}`);
  if (shown.length) {
    out.push(`failures: ${shown.length}${blocks.length > shown.length ? ` shown of ${blocks.length}` : ''}`);
    for (const block of shown) out.push('---', ...block.map((l) => l.trimEnd()));
    out.push('---');
    if (locations.size) out.push(`locations: ${[...locations].slice(0, 15).join(', ')}`);
  } else if (exitCode && exitCode !== 0) {
    const tail = lines.filter((l) => l.trim()).slice(-15);
    out.push('no recognised failure markers; last lines:', ...tail);
  } else if (!summary.length) {
    out.push(`ok (${lines.filter((l) => l.trim()).length} lines of output, no failures detected)`);
  }
  if (exitCode !== null) out.push(`exit: ${exitCode}`);
  return out.join('\n');
}

function parseArgs(argv) {
  const opts = { context: 8, max: 12, command: null };
  const dash = argv.indexOf('--');
  const own = dash >= 0 ? argv.slice(0, dash) : argv;
  if (dash >= 0) opts.command = argv.slice(dash + 1);
  for (let i = 0; i < own.length; i++) {
    if (own[i] === '--context') opts.context = Number(own[++i]) || opts.context;
    else if (own[i] === '--max') opts.max = Number(own[++i]) || opts.max;
    else if (own[i] === '-h' || own[i] === '--help') opts.help = true;
  }
  return opts;
}

const quote = (arg) => {
  if (/^[\w./:=@%+\\-]+$/.test(arg)) return arg;
  if (process.platform === 'win32') return `"${arg.replace(/"/g, '\\"')}"`;
  return `'${arg.replace(/'/g, "'\\''")}'`;
};

async function main(argv) {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log('usage: node squeeze.mjs [--context N] [--max N] -- <command>   |   <command> 2>&1 | node squeeze.mjs');
    return;
  }
  if (opts.command?.length) {
    const commandLine = opts.command.length === 1 ? opts.command[0] : opts.command.map(quote).join(' ');
    const prepared = shellCommand(commandLine, { env: { ...process.env, FORCE_COLOR: '0', CI: process.env.CI || '1' } });
    if (prepared.error) {
      console.log(squeeze(`Error: ${prepared.error.message}`, { ...opts, exitCode: 127 }));
      process.exitCode = 127;
      return;
    }
    const child = spawn(prepared.line, { shell: prepared.shell, stdio: ['ignore', 'pipe', 'pipe'], env: prepared.env });
    let buffer = '';
    const collect = (chunk) => { if (buffer.length < MAX_BYTES) buffer += chunk; };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const code = await new Promise((resolve) => {
      child.on('error', (error) => { buffer += `\nError: ${error.message}`; resolve(127); });
      child.on('close', (c) => resolve(c ?? 1));
    });
    console.log(squeeze(buffer, { ...opts, exitCode: code }));
    process.exitCode = code;
    return;
  }
  if (process.stdin.isTTY) {
    console.error('squeeze: pipe output in, or pass a command after --');
    process.exitCode = 2;
    return;
  }
  let input = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) if (input.length < MAX_BYTES) input += chunk;
  console.log(squeeze(input, opts));
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
