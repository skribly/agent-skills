#!/usr/bin/env node
/*
 * Static review of GitHub Actions workflows and .gitlab-ci.yml: permissions, script injection,
 * pull_request_target misuse, unpinned actions, missing timeouts, caching and concurrency.
 * Runs actionlint too when it is installed. Usage: node ci-lint.mjs [files...] [--json]
 */

import { runFile, runSync } from './launch.mjs';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseYaml } from './yaml-lite.mjs';

const UNTRUSTED = /\$\{\{\s*(github\.event\.(issue|pull_request|comment|review|review_comment|discussion|head_commit|commits|pages)\b[^}]*|github\.head_ref|github\.event\.workflow_run\.head_branch)[^}]*\}\}/;
const SETUP_CACHE = { 'actions/setup-node': 'cache', 'actions/setup-python': 'cache', 'actions/setup-java': 'cache', 'actions/setup-go': 'cache' };

export function lintGithub(file, text) {
  const f = [];
  const lines = text.split('\n');
  const lineOf = (needle, from = 0) => {
    const i = lines.findIndex((l, n) => n >= from && l.includes(needle));
    return i >= 0 ? i + 1 : 0;
  };
  const add = (line, severity, rule, message) => f.push({ file, line, severity, rule, message });
  let wf;
  try {
    wf = parseYaml(text) || {};
  } catch (error) {
    add(0, 'high', 'parse', `cannot parse: ${error.message}`);
    return f;
  }
  const on = wf.on ?? wf.true ?? {};
  const events = typeof on === 'string' ? [on] : Array.isArray(on) ? on : Object.keys(on || {});
  const prTarget = events.includes('pull_request_target');
  if (!wf.permissions && !Object.values(wf.jobs || {}).every((j) => j?.permissions)) add(1, 'medium', 'permissions', 'no top-level permissions: GITHUB_TOKEN gets the repository default (often write); add "permissions: contents: read" and widen per job');
  if (!wf.concurrency && events.some((e) => e === 'pull_request' || e === 'push')) add(1, 'low', 'concurrency', 'no concurrency group: superseded runs keep going (concurrency: { group: ${{ github.workflow }}-${{ github.ref }}, cancel-in-progress: true })');
  for (const [jobName, job] of Object.entries(wf.jobs || {})) {
    if (!job || typeof job !== 'object') continue;
    const jobLine = lineOf(`${jobName}:`);
    if (!job['timeout-minutes'] && !job.uses) add(jobLine, 'low', 'timeout', `job ${jobName}: no timeout-minutes (default is 6 hours)`);
    const steps = Array.isArray(job.steps) ? job.steps : [];
    for (const step of steps) {
      if (!step || typeof step !== 'object') continue;
      const uses = String(step.uses || '');
      const stepLine = uses ? lineOf(uses, jobLine) : lineOf(String(step.run || '').split('\n')[0], jobLine);
      if (uses && !uses.startsWith('./') && !uses.startsWith('docker://')) {
        const [action, ref = ''] = uses.split('@');
        if (!ref || /^(main|master|latest|dev)$/.test(ref)) add(stepLine, 'high', 'unpinned-action', `${uses}: pin to a release tag or, for third-party actions, a commit SHA`);
        else if (!/^(actions|github|docker|aws-actions|azure|google-github-actions)\//.test(action) && !/^[0-9a-f]{40}$/.test(ref)) add(stepLine, 'low', 'third-party-tag', `${uses}: third-party action pinned to a mutable tag; consider a commit SHA`);
        if (SETUP_CACHE[action] && !step.with?.cache && !step.with?.['cache-dependency-path'] && !(action === 'actions/setup-go')) add(stepLine, 'low', 'cache', `${action} without "cache:": dependencies download on every run`);
        if (prTarget && action === 'actions/checkout' && /head\.(sha|ref)|github\.head_ref/.test(JSON.stringify(step.with || {}))) add(stepLine, 'high', 'pr-target-checkout', 'pull_request_target + checkout of the PR head runs untrusted code with secrets: use pull_request, or never build the checked-out code');
      }
      if (step.run && UNTRUSTED.test(String(step.run))) add(stepLine, 'high', 'script-injection', `run: interpolates ${String(step.run).match(UNTRUSTED)[0]} directly: pass it through env: and use "$VAR" instead`);
      if (step.run && /\b(echo|printf)\b[^\n]*\$\{\{\s*secrets\./.test(String(step.run))) add(stepLine, 'medium', 'secret-echo', 'secret echoed in a run step');
      if (step.run && /curl[^|\n]*\|\s*(ba)?sh/.test(String(step.run))) add(stepLine, 'medium', 'curl-pipe-sh', 'curl | sh in CI: pin and verify the script');
    }
  }
  return f;
}

export function lintGitlab(file, text) {
  const f = [];
  const add = (severity, rule, message) => f.push({ file, line: 0, severity, rule, message });
  let ci;
  try {
    ci = parseYaml(text) || {};
  } catch (error) {
    add('high', 'parse', `cannot parse: ${error.message}`);
    return f;
  }
  const reserved = new Set(['stages', 'variables', 'default', 'include', 'workflow', 'image', 'services', 'cache', 'before_script', 'after_script']);
  const jobs = Object.entries(ci).filter(([k, v]) => !reserved.has(k) && !k.startsWith('.') && v && typeof v === 'object');
  if (!ci.workflow?.rules) add('low', 'workflow-rules', 'no workflow:rules: pipelines may run twice (branch + merge request)');
  const image = String(ci.image || ci.default?.image || '');
  if (image && (!image.includes(':') || image.endsWith(':latest'))) add('medium', 'unpinned-image', `default image ${image} is not pinned`);
  for (const [name, job] of jobs) {
    const img = String(job.image || '');
    if (img && (!img.includes(':') || img.endsWith(':latest'))) add('medium', 'unpinned-image', `${name}: image ${img} is not pinned`);
    if (!job.cache && !ci.cache && !ci.default?.cache && /(npm|pnpm|yarn|pip|poetry|composer|gradle|mvn)\b/.test(JSON.stringify(job.script || ''))) add('low', 'cache', `${name}: installs dependencies without cache:`);
    if (!job.timeout && !ci.default?.timeout) add('low', 'timeout', `${name}: no timeout`);
    if (/\$\{?CI_MERGE_REQUEST_(TITLE|DESCRIPTION)/.test(JSON.stringify(job.script || ''))) add('high', 'script-injection', `${name}: merge request text interpolated into a script`);
  }
  return f;
}

function main(argv) {
  let root = process.cwd();
  try { root = runFile('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch {}
  let files = argv.filter((a) => !a.startsWith('--')).map((f) => path.resolve(f));
  if (!files.length) {
    let list = [];
    try { list = runFile('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n'); } catch {}
    files = list.filter((f) => /^\.github\/workflows\/[^/]+\.ya?ml$|^\.gitlab-ci\.yml$/.test(f)).map((f) => path.join(root, f));
  }
  const findings = [];
  for (const full of files.filter((f) => existsSync(f))) {
    const rel = path.relative(root, full).replace(/\\/g, '/');
    const text = readFileSync(full, 'utf8');
    findings.push(...(/gitlab-ci/.test(rel) ? lintGitlab(rel, text) : lintGithub(rel, text)));
  }
  const actionlint = runSync('actionlint', ['-format', '{{range $err := .}}{{$err.Filepath}}:{{$err.Line}}\t{{$err.Message}}\n{{end}}'], { cwd: root, encoding: 'utf8' });
  const usedActionlint = !actionlint.error && files.some((f) => f.includes('.github'));
  if (usedActionlint) {
    for (const line of actionlint.stdout.split('\n').filter(Boolean)) {
      const [loc, message] = line.split('\t');
      const [file, ln] = loc.split(':');
      findings.push({ file, line: Number(ln), severity: 'medium', rule: 'actionlint', message });
    }
  }
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ files: files.length, findings }, null, 2));
  } else {
    console.log(`ci-lint: ${files.length} pipeline file(s), ${findings.length} finding(s)${usedActionlint ? ' (incl. actionlint)' : ''}${files.length ? '' : ' (no CI config found)'}`);
    const order = { high: 0, medium: 1, low: 2 };
    for (const f of findings.sort((a, b) => order[a.severity] - order[b.severity])) console.log(`${f.severity.padEnd(6)} ${f.file}${f.line ? `:${f.line}` : ''}  ${f.rule}  ${f.message}`);
  }
  process.exitCode = findings.some((f) => f.severity === 'high') ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
