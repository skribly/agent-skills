#!/usr/bin/env node
/*
 * Scans for leaked secrets and prints masked findings (never the full value).
 * Usage:
 *   node secrets.mjs                 uncommitted changes (added lines) + untracked files
 *   node secrets.mjs --diff <base>   added lines on this branch since <base>, plus uncommitted
 *   node secrets.mjs --all           every tracked file
 *   node secrets.mjs <paths...>      given files
 *   --json                           machine-readable output
 * Exit code 1 when a critical/high finding exists. Silence a reviewed line with "agent-skills: allow-secret".
 */

import { revArgs, runFile } from './launch.mjs';
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const RULES = [
  { id: 'private-key', severity: 'critical', re: /-----BEGIN (?:(?:RSA|DSA|EC|OPENSSH|PGP|ENCRYPTED) )?PRIVATE KEY(?: BLOCK)?-----/ },
  { id: 'aws-access-key', severity: 'critical', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/ },
  { id: 'github-token', severity: 'critical', re: /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{50,})\b/ },
  { id: 'gitlab-token', severity: 'critical', re: /\bglpat-[A-Za-z0-9_-]{20,}\b/ },
  { id: 'slack-token', severity: 'high', re: /\bxox[abposr]-[A-Za-z0-9-]{10,}\b/ },
  { id: 'slack-webhook', severity: 'high', re: /https:\/\/hooks\.slack\.com\/services\/[A-Za-z0-9/_-]{20,}/ },
  { id: 'stripe-live-key', severity: 'critical', re: /\b(?:sk|rk)_live_[A-Za-z0-9]{20,}\b/ },
  { id: 'google-api-key', severity: 'high', re: /\bAIza[0-9A-Za-z_-]{35}\b/ },
  { id: 'anthropic-key', severity: 'critical', re: /\bsk-ant-[A-Za-z0-9_-]{20,}/ },
  { id: 'openai-key', severity: 'critical', re: /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{32,}/ },
  { id: 'npm-token', severity: 'high', re: /\bnpm_[A-Za-z0-9]{36}\b/ },
  { id: 'sendgrid-key', severity: 'high', re: /\bSG\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{43}\b/ },
  { id: 'jwt', severity: 'medium', re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/ },
  { id: 'url-credentials', severity: 'high', re: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|amqps?|ftp|smtp):\/\/[^:\s/@]+:([^@\s/]{3,})@/, group: 1 },
  {
    id: 'generic-secret',
    severity: 'medium',
    re: /\b[A-Za-z0-9_.-]*(?:api[_-]?key|secret|token|passw(?:or)?d|pwd|credential|private[_-]?key)[A-Za-z0-9_.-]*["']?\s*[:=]>?\s*["']([^"'\s]{8,})["']/i,
    group: 1,
    entropy: 3.3
  }
];

const PLACEHOLDER = /^(?:x+|\*+|\.+|-+|changeme|change_me|password|secret|token|example|sample|dummy|test|testing|placeholder|null|none|undefined|todo|redacted|your[_-].*|<.*>|\$\{.*\}|\{\{.*\}\}|%\(.*\)s|process\.env.*|env\(.*\)|getenv\(.*\))$/i;
const SKIP_FILE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|composer\.lock|poetry\.lock|Pipfile\.lock|Cargo\.lock|go\.sum|Gemfile\.lock)$|\.(min\.js|map|png|jpe?g|gif|webp|ico|pdf|zip|gz|woff2?|ttf|eot|mp4|mov|lock)$/i;
const ALLOW = /agent-skills:\s*allow-secret|gitleaks:allow|nosecret/i;
const ENV_FILE = /(^|\/)\.env(\.(?!example|sample|dist|template|defaults)[\w-]+)?$/;

export function entropy(value) {
  const counts = {};
  for (const ch of value) counts[ch] = (counts[ch] || 0) + 1;
  return Object.values(counts).reduce((sum, n) => sum - (n / value.length) * Math.log2(n / value.length), 0);
}

export const mask = (value) => `${value.slice(0, 4)}…(${value.length} chars)`;

export function scanLines(file, lines) {
  const findings = [];
  for (const { line, text } of lines) {
    if (!text || text.length > 5000 || ALLOW.test(text)) continue;
    for (const rule of RULES) {
      const match = text.match(rule.re);
      if (!match) continue;
      const value = match[rule.group ?? 0];
      if (!value || PLACEHOLDER.test(value)) continue;
      if (rule.entropy && entropy(value) < rule.entropy) continue;
      findings.push({ file, line, rule: rule.id, severity: rule.severity, value: mask(value) });
      break;
    }
  }
  return findings;
}

const git = (args, cwd) => runFile('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 });

export function addedLines(diff) {
  const files = new Map();
  let current = null;
  let lineNo = 0;
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('+++ ')) {
      const name = raw.slice(4).replace(/^b\//, '');
      current = name === '/dev/null' ? null : name;
      if (current && !files.has(current)) files.set(current, []);
      continue;
    }
    const hunk = raw.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      lineNo = Number(hunk[1]);
      continue;
    }
    if (!current) continue;
    if (raw.startsWith('+')) {
      files.get(current).push({ line: lineNo, text: raw.slice(1) });
      lineNo++;
    } else if (!raw.startsWith('-') && !raw.startsWith('\\')) {
      lineNo++;
    }
  }
  return files;
}

const readable = (full) => {
  try {
    const stat = statSync(full);
    if (!stat.isFile() || stat.size > 2 * 1024 * 1024) return null;
    const buffer = readFileSync(full);
    if (buffer.subarray(0, 8000).includes(0)) return null;
    return buffer.toString('utf8');
  } catch {
    return null;
  }
};

const wholeFile = (root, file) => {
  const text = readable(path.join(root, file));
  return text === null ? null : text.split(/\r?\n/).map((t, i) => ({ line: i + 1, text: t }));
};

export function collect(root, { mode, base, paths }) {
  const targets = new Map();
  const add = (file, lines) => {
    if (SKIP_FILE.test(file) || !lines) return;
    targets.set(file, [...(targets.get(file) || []), ...lines]);
  };
  if (mode === 'paths') {
    for (const p of paths) add(path.relative(root, path.resolve(p)).replace(/\\/g, '/'), wholeFile(root, path.relative(root, path.resolve(p))));
    return targets;
  }
  if (mode === 'all') {
    for (const file of git(['ls-files'], root).split('\n').filter(Boolean)) add(file, wholeFile(root, file));
    return targets;
  }
  if (mode === 'diff' && base) {
    for (const [file, lines] of addedLines(git(['diff', '-U0', '--no-color', '--no-ext-diff', ...revArgs([`${base}...HEAD`]), '--'], root))) add(file, lines);
  }
  let head = true;
  try { git(['rev-parse', '--verify', 'HEAD'], root); } catch { head = false; }
  const working = head ? git(['diff', '-U0', '--no-color', '--no-ext-diff', 'HEAD'], root) : git(['diff', '-U0', '--no-color', '--no-ext-diff', '--cached'], root);
  for (const [file, lines] of addedLines(working)) add(file, lines);
  for (const file of git(['ls-files', '--others', '--exclude-standard'], root).split('\n').filter(Boolean)) add(file, wholeFile(root, file));
  return targets;
}

function main(argv) {
  const json = argv.includes('--json');
  const diffIndex = argv.indexOf('--diff');
  const positional = argv.filter((a, i) => !a.startsWith('--') && argv[i - 1] !== '--diff');
  const mode = argv.includes('--all') ? 'all' : diffIndex >= 0 ? 'diff' : positional.length ? 'paths' : 'changes';
  let root = process.cwd();
  try {
    root = git(['rev-parse', '--show-toplevel'], root).trim();
  } catch {
    if (mode !== 'paths') {
      console.error('secrets: not a git repository; pass file paths instead.');
      process.exit(2);
    }
  }
  let targets;
  try {
    targets = collect(root, { mode, base: argv[diffIndex + 1], paths: positional });
  } catch (error) {
    if (error.code !== 'EUNSAFEARG' && mode !== 'diff') throw error;
    console.error(`secrets: ${error.code === 'EUNSAFEARG' ? error.message : `cannot diff against ${argv[diffIndex + 1]} (unknown revision?)`}`);
    process.exit(2);
  }
  const findings = [];
  for (const [file, lines] of targets) findings.push(...scanLines(file, lines));
  if (mode !== 'paths') {
    for (const file of targets.keys()) {
      if (ENV_FILE.test(file) && existsSync(path.join(root, file))) findings.push({ file, line: 1, rule: 'env-file', severity: 'high', value: 'env file is tracked or about to be committed' });
    }
  }
  const order = { critical: 0, high: 1, medium: 2, low: 3 };
  findings.sort((a, b) => order[a.severity] - order[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
  if (json) {
    console.log(JSON.stringify({ mode, scannedFiles: targets.size, findings }, null, 2));
  } else {
    console.log(`secrets: scanned ${targets.size} file(s) [${mode}${mode === 'diff' ? ` ${argv[diffIndex + 1]}` : ''}]: ${findings.length} finding(s)`);
    for (const f of findings) console.log(`${f.severity.padEnd(8)} ${f.file}:${f.line}  ${f.rule}  ${f.value}`);
  }
  process.exitCode = findings.some((f) => f.severity === 'critical' || f.severity === 'high') ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
