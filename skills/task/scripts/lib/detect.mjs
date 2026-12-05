/*
 * This file detects repository and project facts used by the task workflow.
 * It inspects Git metadata and project files to propose workflow conventions.
 * Cheap git and project facts used to propose .tasks/workflow.md conventions.
 */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { currentBranch, git, originRemote } from './git.mjs';

const CANDIDATES = ['main', 'master', 'develop', 'development', 'dev', 'staging', 'release'];
const SEP = '\u001f';

const readJson = (file) => {
  try { return JSON.parse(readFileSync(file, 'utf8')); } catch { return null; }
};

function resolveBase(root, name) {
  if (git(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${name}`], root) !== null) return `origin/${name}`;
  if (git(['rev-parse', '--verify', '--quiet', `refs/heads/${name}`], root) !== null) return name;
  return '';
}

export function detect(root) {
  const lines = [];
  const branch = currentBranch(root);
  const origin = originRemote(root);
  const trackerGuess = !origin ? '-' : origin.host === 'github.com' ? 'github' : /gitlab/.test(origin.host) ? 'gitlab' : '- (ask: redmine, jira, linear?)';
  lines.push(`branch: ${branch || '(detached)'} · origin: ${origin ? `${origin.host}/${origin.path}` : '-'} · tracker guess: ${trackerGuess}`);
  const head = git(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], root);
  const bases = CANDIDATES.map((name) => ({ name, ref: resolveBase(root, name) })).filter((b) => b.ref);
  lines.push(`default branch: ${head || '-'} · base candidates: ${bases.map((b) => b.name).join(', ') || '-'}`);

  const refs = (git(['for-each-ref', '--sort=-committerdate', '--count=40', '--format=%(refname:short)', 'refs/heads', 'refs/remotes/origin'], root) || '')
    .split('\n').filter(Boolean)
    .map((r) => r.replace(/^origin\//, ''))
    .filter((r, i, all) => r && r !== 'HEAD' && r !== 'origin' && !CANDIDATES.includes(r) && all.indexOf(r) === i)
    .slice(0, 12);
  const tally = {};
  const forks = [];
  for (const name of refs) {
    const ref = resolveBase(root, name) || name;
    let best = null;
    for (const base of bases) {
      if (git(['merge-base', base.ref, ref], root) === null) continue;
      const ahead = Number(git(['rev-list', '--count', `${base.ref}..${ref}`], root));
      if (!Number.isNaN(ahead) && (!best || ahead < best.ahead)) best = { name: base.name, ahead };
    }
    forks.push(`${name}${best ? ` <- ${best.name}` : ''}`);
    if (best) tally[best.name] = (tally[best.name] || 0) + 1;
  }
  if (forks.length) {
    lines.push(`recent branches: ${forks.join(', ')}`);
    lines.push(`forked from: ${Object.entries(tally).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ${c}`).join(', ') || '-'}`);
  }

  const me = (git(['config', 'user.email'], root) || '').toLowerCase();
  const log = (git(['log', '--no-merges', '-n', '15', `--format=%h${SEP}%ae${SEP}%s`], root) || '').split('\n').filter(Boolean);
  if (log.length) {
    lines.push('recent commits (* = yours):');
    for (const entry of log) {
      const [hash, email, subject] = entry.split(SEP);
      lines.push(`  ${email.toLowerCase() === me ? '*' : ' '} ${hash} ${subject}`);
    }
  }

  const pkg = readJson(path.join(root, 'package.json'));
  if (pkg?.scripts) {
    const interesting = Object.entries(pkg.scripts).filter(([k]) => /lint|test|type|check|build|dev|start|format/i.test(k));
    lines.push(`package scripts: ${interesting.map(([k, v]) => `${k} (${String(v).slice(0, 50)})`).join(' · ') || Object.keys(pkg.scripts).join(', ')}`);
    const manager = existsSync(path.join(root, 'pnpm-lock.yaml')) ? 'pnpm' : existsSync(path.join(root, 'yarn.lock')) ? 'yarn' : existsSync(path.join(root, 'bun.lockb')) || existsSync(path.join(root, 'bun.lock')) ? 'bun' : 'npm';
    lines.push(`package manager: ${manager}${pkg.engines?.node ? ` · node ${pkg.engines.node}` : ''}`);
  }
  const composer = readJson(path.join(root, 'composer.json'));
  if (composer?.scripts) lines.push(`composer scripts: ${Object.keys(composer.scripts).join(', ')}`);
  if (existsSync(path.join(root, 'Makefile'))) {
    const targets = [...readFileSync(path.join(root, 'Makefile'), 'utf8').matchAll(/^([A-Za-z0-9_.-]+):(?!=)/gm)].map((m) => m[1]).filter((t) => !t.startsWith('.'));
    lines.push(`make targets: ${targets.slice(0, 20).join(', ')}`);
  }

  const urls = [];
  for (const file of ['.env.example', '.env.dist', '.env.local', '.env']) {
    const full = path.join(root, file);
    if (!existsSync(full)) continue;
    for (const m of readFileSync(full, 'utf8').matchAll(/^\s*([A-Z0-9_]*(?:URL|HOST|DOMAIN|ORIGIN))\s*=\s*["']?(https?:\/\/[^\s"']+)/gm)) {
      const value = m[2].replace(/\/\/[^/@]+@/, '//');
      if (!urls.some((u) => u.endsWith(value))) urls.push(`${m[1]}=${value} (${file})`);
    }
  }
  if (urls.length) lines.push(`urls: ${urls.slice(0, 8).join(' · ')}`);
  const guides = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md'].filter((f) => existsSync(path.join(root, f)))
    .map((f) => `${f} (${readFileSync(path.join(root, f), 'utf8').split('\n').length} lines)`);
  if (guides.length) lines.push(`agent guides: ${guides.join(', ')}`);
  return lines.join('\n');
}
