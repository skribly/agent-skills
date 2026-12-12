/*
 * This file detects repository and project facts used by the task workflow.
 * It inspects Git metadata and project files to propose workflow conventions.
 * Cheap git and project facts used to propose .tasks/workflow.md conventions.
 * detectFacts returns them as one object (`tasks detect --json`, read by apps such as Skribly Agent), without author
 * e-mail addresses; detect formats the same object as the text lines the setup step reads.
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

export function detectFacts(root) {
  const branch = currentBranch(root);
  const origin = originRemote(root);
  const trackerGuess = !origin ? null : origin.host === 'github.com' ? 'github' : /gitlab/.test(origin.host) ? 'gitlab' : 'unknown';
  const head = git(['symbolic-ref', '--quiet', '--short', 'refs/remotes/origin/HEAD'], root);
  const bases = CANDIDATES.map((name) => ({ name, ref: resolveBase(root, name) })).filter((b) => b.ref);

  const refs = (git(['for-each-ref', '--sort=-committerdate', '--count=40', '--format=%(refname:short)', 'refs/heads', 'refs/remotes/origin'], root) || '')
    .split('\n').filter(Boolean)
    .map((r) => r.replace(/^origin\//, ''))
    .filter((r, i, all) => r && r !== 'HEAD' && r !== 'origin' && !CANDIDATES.includes(r) && all.indexOf(r) === i)
    .slice(0, 12);
  const forkedFrom = {};
  const recentBranches = [];
  for (const name of refs) {
    const ref = resolveBase(root, name) || name;
    let best = null;
    for (const base of bases) {
      if (git(['merge-base', base.ref, ref], root) === null) continue;
      const ahead = Number(git(['rev-list', '--count', `${base.ref}..${ref}`], root));
      if (!Number.isNaN(ahead) && (!best || ahead < best.ahead)) best = { name: base.name, ahead };
    }
    recentBranches.push({ name, base: best ? best.name : null });
    if (best) forkedFrom[best.name] = (forkedFrom[best.name] || 0) + 1;
  }

  const me = (git(['config', 'user.email'], root) || '').toLowerCase();
  const commits = (git(['log', '--no-merges', '-n', '15', `--format=%h${SEP}%ae${SEP}%s`], root) || '').split('\n').filter(Boolean)
    .map((entry) => {
      const [hash, email, subject] = entry.split(SEP);
      return { hash, subject, mine: email.toLowerCase() === me };
    });

  const pkg = readJson(path.join(root, 'package.json'));
  const packageInfo = pkg?.scripts ? {
    scripts: Object.fromEntries(Object.entries(pkg.scripts).map(([k, v]) => [k, String(v)])),
    manager: existsSync(path.join(root, 'pnpm-lock.yaml')) ? 'pnpm' : existsSync(path.join(root, 'yarn.lock')) ? 'yarn' : existsSync(path.join(root, 'bun.lockb')) || existsSync(path.join(root, 'bun.lock')) ? 'bun' : 'npm',
    node: pkg.engines?.node ? String(pkg.engines.node) : null
  } : null;
  const composer = readJson(path.join(root, 'composer.json'));
  const composerScripts = composer?.scripts ? Object.keys(composer.scripts) : null;
  const makeTargets = existsSync(path.join(root, 'Makefile'))
    ? [...readFileSync(path.join(root, 'Makefile'), 'utf8').matchAll(/^([A-Za-z0-9_.-]+):(?!=)/gm)].map((m) => m[1]).filter((t) => !t.startsWith('.')).slice(0, 20)
    : null;

  const urls = [];
  for (const file of ['.env.example', '.env.dist', '.env.local', '.env']) {
    const full = path.join(root, file);
    if (!existsSync(full)) continue;
    for (const m of readFileSync(full, 'utf8').matchAll(/^\s*([A-Z0-9_]*(?:URL|HOST|DOMAIN|ORIGIN))\s*=\s*["']?(https?:\/\/[^\s"']+)/gm)) {
      const value = m[2].replace(/\/\/[^/@]+@/, '//');
      if (!urls.some((u) => u.value === value)) urls.push({ key: m[1], value, file });
    }
  }
  const agentGuides = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md'].filter((f) => existsSync(path.join(root, f)))
    .map((file) => ({ file, lines: readFileSync(path.join(root, file), 'utf8').split('\n').length }));

  return {
    version: 1,
    branch: branch || null,
    origin: origin ? { host: origin.host, path: origin.path } : null,
    trackerGuess,
    defaultBranch: head || null,
    baseCandidates: bases.map((b) => b.name),
    recentBranches,
    forkedFrom,
    commits,
    package: packageInfo,
    composerScripts,
    makeTargets,
    urls: urls.slice(0, 8),
    agentGuides
  };
}

export function formatFacts(f) {
  const lines = [];
  const guess = f.trackerGuess === null ? '-' : f.trackerGuess === 'unknown' ? '- (ask: redmine, jira, linear?)' : f.trackerGuess;
  lines.push(`branch: ${f.branch || '(detached)'} · origin: ${f.origin ? `${f.origin.host}/${f.origin.path}` : '-'} · tracker guess: ${guess}`);
  lines.push(`default branch: ${f.defaultBranch || '-'} · base candidates: ${f.baseCandidates.join(', ') || '-'}`);
  if (f.recentBranches.length) {
    lines.push(`recent branches: ${f.recentBranches.map((b) => `${b.name}${b.base ? ` <- ${b.base}` : ''}`).join(', ')}`);
    lines.push(`forked from: ${Object.entries(f.forkedFrom).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n} ${c}`).join(', ') || '-'}`);
  }
  if (f.commits.length) {
    lines.push('recent commits (* = yours):');
    for (const c of f.commits) lines.push(`  ${c.mine ? '*' : ' '} ${c.hash} ${c.subject}`);
  }
  if (f.package) {
    const interesting = Object.entries(f.package.scripts).filter(([k]) => /lint|test|type|check|build|dev|start|format/i.test(k));
    lines.push(`package scripts: ${interesting.map(([k, v]) => `${k} (${v.slice(0, 50)})`).join(' · ') || Object.keys(f.package.scripts).join(', ')}`);
    lines.push(`package manager: ${f.package.manager}${f.package.node ? ` · node ${f.package.node}` : ''}`);
  }
  if (f.composerScripts) lines.push(`composer scripts: ${f.composerScripts.join(', ')}`);
  if (f.makeTargets) lines.push(`make targets: ${f.makeTargets.join(', ')}`);
  if (f.urls.length) lines.push(`urls: ${f.urls.map((u) => `${u.key}=${u.value} (${u.file})`).join(' · ')}`);
  if (f.agentGuides.length) lines.push(`agent guides: ${f.agentGuides.map((g) => `${g.file} (${g.lines} lines)`).join(', ')}`);
  return lines.join('\n');
}

export const detect = (root) => formatFacts(detectFacts(root));
