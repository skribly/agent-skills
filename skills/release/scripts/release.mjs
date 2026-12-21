#!/usr/bin/env node
/*
 * Mechanical half of the release skill. It reads the release checklist live from section 9.3 of the plan's
 * release-train.md (each top-level bullet is one item, the weekly routine keeps its numbered sub-steps) and runs the
 * read-only checks of one repository before a release: develop is checked out and clean, package.json and VERSION
 * agree, CHANGELOG.md has the entry, the tag is free, main is an ancestor of develop. It never bumps a version,
 * never tags, never merges and never pushes; the train script and the owner do that.
 * Usage: node release.mjs checklist | check <version> [--repo <dir>]      options: --plan <dir>
 *        (plan default: .docs/plan or skriblyCore/.docs/plan)
 */
import { runSync } from './launch.mjs';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function findPlan(explicit, cwd = process.cwd()) {
  const candidates = explicit ? [explicit] : [path.join(cwd, '.docs/plan'), path.join(cwd, 'skriblyCore/.docs/plan'), path.join(cwd, '../skriblyCore/.docs/plan')];
  const hit = candidates.map((c) => path.resolve(c)).find((c) => existsSync(path.join(c, 'release-train.md')));
  if (!hit) throw new Error('no plan folder with release-train.md found; pass --plan <dir>');
  return hit;
}

/** Section 9.3: top-level bullets as { title, text, steps }, where steps are the numbered sub-lines. */
export function readChecklist(plan) {
  const text = readFileSync(path.join(plan, 'release-train.md'), 'utf8');
  const start = text.search(/^#{2,4} 9\.3\b/m);
  if (start < 0) throw new Error('release-train.md has no section 9.3');
  const rest = text.slice(start).split('\n').slice(1);
  const end = rest.findIndex((l) => /^#{2,4} /.test(l));
  const items = [];
  for (const line of end < 0 ? rest : rest.slice(0, end)) {
    const top = line.match(/^- (?:\*\*(.+?)\*\*)?\s*(.*)$/);
    if (top) { items.push({ title: (top[1] || top[2]).replace(/[.:]$/, ''), text: top[2], steps: [] }); continue; }
    const sub = line.match(/^\s+(?:\d+\.|-) (.*)$/);
    if (sub && items.length) items[items.length - 1].steps.push(sub[1]);
    else if (items.length && /^\s+\S/.test(line)) items[items.length - 1].text += ` ${line.trim()}`;
  }
  if (!items.length) throw new Error('section 9.3 has no bullets');
  return items;
}

function git(repo, ...args) {
  const r = runSync('git', ['-C', repo, ...args], { encoding: 'utf8', project: repo });
  return { ok: r.status === 0, out: (r.stdout || '').trim() };
}

/** Read-only repository checks; each result is { name, ok, detail }. */
export function checks(repo, version) {
  const out = [];
  const add = (name, ok, detail = '') => out.push({ name, ok, detail });
  if (!/^\d+\.\d+\.\d+$/.test(version || '')) return [{ name: 'version', ok: false, detail: `"${version}" is not X.Y.Z` }];
  if (!git(repo, 'rev-parse', '--git-dir').ok) return [{ name: 'repository', ok: false, detail: `${repo} is not a git repository` }];
  const branch = git(repo, 'rev-parse', '--abbrev-ref', 'HEAD').out;
  add('branch', branch === 'develop' || branch.startsWith('train/'), `on ${branch}; a release is prepared on develop or a train branch, never main`);
  const status = git(repo, 'status', '--porcelain');
  add('clean tree', status.ok && !status.out, status.ok ? 'commit or stash first' : 'git status failed, so the tree cannot be called clean');
  const file = (n) => (existsSync(path.join(repo, n)) ? readFileSync(path.join(repo, n), 'utf8') : null);
  const pkg = file('package.json');
  const fileVersion = file('VERSION');
  const pkgVersion = pkg ? JSON.parse(pkg).version : null;
  if (pkgVersion && fileVersion !== null) add('package.json and VERSION agree', pkgVersion === fileVersion.trim(), `package.json ${pkgVersion}, VERSION ${fileVersion.trim()}`);
  const log = file('CHANGELOG.md');
  const heading = log && new RegExp(`^## \\[${version.replaceAll('.', '\\.')}\\]`, 'm').test(log);
  const unreleased = log && /^## \[Unreleased\]\s*\n+(?:### .+\n+)?- /m.test(log);
  add('changelog entry', Boolean(heading || unreleased), log ? `needs "## [${version}]" or filled "## [Unreleased]"` : 'no CHANGELOG.md');
  add('tag is free', !git(repo, 'rev-parse', '--verify', '--quiet', `refs/tags/v${version}`).ok, `v${version} exists already; a tag is never moved`);
  if (git(repo, 'rev-parse', '--verify', '--quiet', 'refs/heads/main').ok) add('main is behind develop', git(repo, 'merge-base', '--is-ancestor', 'main', 'develop').ok, 'main holds a commit develop lacks; merge it back into develop first');
  return out;
}

function main(argv) {
  const opt = {};
  const args = [];
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--plan' || argv[i] === '--repo') opt[argv[i].slice(2)] = argv[++i];
    else args.push(argv[i]);
  }
  const [cmd, ...rest] = args;
  try {
    if (cmd === 'checklist') {
      readChecklist(findPlan(opt.plan)).forEach((it, i) => {
        console.log(`${i + 1}. ${it.title}`);
        if (it.text.trim()) console.log(`   ${it.text.trim()}`);
        it.steps.forEach((s, j) => console.log(`   ${j + 1}) ${s}`));
      });
    } else if (cmd === 'check' && rest[0]) {
      const results = checks(path.resolve(opt.repo || '.'), rest[0]);
      for (const r of results) console.log(`${r.ok ? 'pass' : 'FAIL'}  ${r.name}${r.ok ? '' : `: ${r.detail}`}`);
      if (results.some((r) => !r.ok)) process.exit(1);
    } else {
      console.error('usage: release.mjs checklist | check <version> [--repo <dir>]  [--plan <dir>]');
      process.exit(2);
    }
  } catch (error) {
    console.error(`error: ${error.message}`);
    process.exit(1);
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
