#!/usr/bin/env node
/*
 * Commits since the last tag (or --since <ref>) grouped for release notes: breaking changes, features,
 * fixes, performance, other. Conventional commits and free-form subjects; trailers are always dropped.
 * Usage: node changes.mjs [--since v1.2.0] [--to HEAD] [--all] [--json]
 */

import { revArgs, runFile } from './launch.mjs';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SEP = '\u001f';
const END = '\u001e';
const TRAILER = /^(co-authored-by|signed-off-by|reviewed-by|change-id|generated with|🤖)/i;
const CONVENTIONAL = /^(\w+)(?:\(([^)]*)\))?(!)?:\s+(.+)$/;
const SECTIONS = {
  breaking: 'Breaking changes',
  feat: 'Features',
  fix: 'Fixes',
  perf: 'Performance',
  security: 'Security',
  refactor: 'Refactoring',
  docs: 'Documentation',
  deps: 'Dependencies',
  other: 'Other changes'
};
const HIDDEN = new Set(['chore', 'ci', 'test', 'tests', 'build', 'style', 'wip', 'release']);
const VERB = [
  [/^(add|added|adds|introduce|new|dodan|dodano|dodanie)\b/i, 'feat'],
  [/^(fix|fixed|fixes|repair|resolve|poprawk|poprawiono|napraw)/i, 'fix'],
  [/^(speed up|optimi[sz]e|faster|perf)/i, 'perf'],
  [/^(bump|upgrade|update dependency|deps)/i, 'deps']
];

function withoutPullRequest(text) {
  let end = text.trimEnd().length;
  if (end === 0 || text[end - 1] !== ')') return text;
  let start = end - 1;
  while (start > 0 && text[start - 1] >= '0' && text[start - 1] <= '9') start -= 1;
  if (start === end - 1 || start < 2 || text[start - 1] !== '#' || text[start - 2] !== '(') return text;
  return text.slice(0, start - 2).trimEnd();
}

export function classify(subject, body = '') {
  const m = subject.match(CONVENTIONAL);
  const refs = [...new Set([...`${subject} ${body}`.matchAll(/(?:^|[\s(])(#\d+|[A-Z][A-Z0-9]+-\d+)\b/g)].map((x) => x[1]))];
  const breaking = Boolean(m?.[3]) || /^BREAKING[ -]CHANGE:/m.test(body);
  let type;
  let text = subject;
  let scope = '';
  if (m) {
    type = m[1].toLowerCase();
    scope = m[2] || '';
    text = m[4];
    if (type === 'chore' && /^deps/.test(scope)) type = 'deps';
  } else {
    type = VERB.find(([re]) => re.test(subject))?.[1] || 'other';
  }
  text = withoutPullRequest(text).replace(/^[a-z]/, (c) => c.toUpperCase());
  const note = breaking ? (body.match(/^BREAKING[ -]CHANGE:\s*([\s\S]*?)(\n\n|$)/m)?.[1] || '').trim() : '';
  return { type, scope, text, refs, breaking, note };
}

export function group(commits, { all = false } = {}) {
  const sections = {};
  for (const c of commits) {
    const info = classify(c.subject, c.body);
    if (/^Merge (pull request|branch|remote-tracking)/.test(c.subject)) continue;
    const key = info.breaking ? 'breaking' : SECTIONS[info.type] ? info.type : HIDDEN.has(info.type) ? (all ? 'other' : null) : 'other';
    if (!key) continue;
    (sections[key] ||= []).push({ ...info, hash: c.hash, pr: c.subject.match(/\((#\d+)\)\s*$/)?.[1] || '' });
  }
  return sections;
}

export function markdown(sections, { title = 'Unreleased' } = {}) {
  const out = [`## ${title}`];
  for (const key of Object.keys(SECTIONS)) {
    const items = sections[key];
    if (!items?.length) continue;
    out.push('', `### ${SECTIONS[key]}`, '');
    for (const i of items) {
      const refs = [i.pr, ...i.refs.filter((r) => r !== i.pr)].filter(Boolean);
      out.push(`- ${i.scope ? `**${i.scope}:** ` : ''}${i.text}${refs.length ? ` (${refs.join(', ')})` : ''}${i.note ? `\n  ${i.note.replace(/\n/g, ' ')}` : ''}`);
    }
  }
  return out.join('\n');
}

const revs = (list, command) => {
  try { return revArgs(list, { command }); } catch (error) { console.error(`changes: ${error.message}`); process.exit(2); }
};

function main(argv) {
  const git = (args) => runFile('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).trim();
  const opt = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : '');
  let since = opt('--since');
  if (!since) {
    try { since = git(['describe', '--tags', '--abbrev=0']); } catch { since = ''; }
  }
  const to = opt('--to') || 'HEAD';
  const range = since ? `${since}..${to}` : to;
  const rangeArgs = revs([range]);
  let raw = '';
  try {
    raw = git(['log', '--no-merges', `--format=%h${SEP}%s${SEP}%b${END}`, ...rangeArgs, '--']);
  } catch {
    console.error('changes: not a git repository or unknown ref');
    process.exit(2);
  }
  const commits = raw.split(END).map((c) => c.replace(/^\n/, '')).filter(Boolean).map((c) => {
    const [hash, subject, body = ''] = c.split(SEP);
    return { hash, subject: subject.trim(), body: body.split('\n').filter((l) => !TRAILER.test(l.trim())).join('\n').trim() };
  });
  const sections = group(commits, { all: argv.includes('--all') });
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ since: since || null, to, commits: commits.length, sections }, null, 2));
    return;
  }
  const shown = Object.values(sections).reduce((n, s) => n + s.length, 0);
  console.log(`<!-- ${commits.length} commits ${since ? `since ${since}` : '(no tag found: whole history)'}; ${shown} listed, chore/ci/test/build hidden (use --all) -->`);
  console.log(markdown(sections));
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
