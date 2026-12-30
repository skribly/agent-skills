#!/usr/bin/env node
/*
 * The reading plan of a review: every changed file with what kind of change it is, how big, and in which order to read
 * it (what can lose data or let somebody in comes first), then what a script can find on its own in the added lines
 * (debug output, a focused test, a conflict marker, a new TODO, commented-out code, an empty catch) and the changed
 * code files with no changed test. Lock files, generated and minified files are named and not counted. The kinds match
 * the sections of reference/checklists.md. Read-only.
 * Usage: node diff-map.mjs [--base <ref>] [--json]
 *        exit 0 no leftover at medium or above, 1 at least one, or a code file or submodule it could not read, 2 usage or a git error
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { changesOf, json, pieces, readArgs, repoRoot, shown, trackedFiles, unreadNote } from './diff-lines.mjs';

const GENERATED = /(^|\/)(?:package-lock\.json|pnpm-lock\.yaml|yarn\.lock|bun\.lockb?|composer\.lock|poetry\.lock|uv\.lock|Gemfile\.lock|go\.sum|Cargo\.lock)$|\.min\.(?:js|css)$|\.(?:map|snap)$|(^|\/)(?:generated|__generated__)\//;
const TEST = /(^|\/)(?:tests?|specs?|__tests__|e2e)\/|[._-](?:test|spec|cy)\.[cm]?[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.(?:go|py)$|Tests?\.(?:php|java|kt|cs)$|_spec\.rb$/;
const CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|php|rb|go|rs|java|kt|cs|swift|dart|sh)$/;
const KINDS = [
  ['generated', 9, GENERATED],
  ['test', 6, TEST],
  ['migration', 0, /(^|\/)(?:migrations?|migrate)\/|\.sql$/i],
  ['access', 0, /(^|[/._-])(?:auth\w*|login|session|token|permission|polic(?:y|ies)|guard|middleware|acl|rbac|password|oauth|jwt|crypto)/i],
  ['money', 0, /(^|[/._-])(?:payment|billing|invoice|refund|checkout|price|pricing|tax|ledger)/i],
  ['delivery', 1, /(^|\/)(?:\.github\/workflows|\.gitlab-ci|Dockerfile|docker-compose|compose\.ya?ml|terraform|k8s|helm|deploy)|(^|\/)Dockerfile[^/]*$|\.tf$/i],
  ['dependency', 1, /(^|\/)(?:package\.json|composer\.json|pyproject\.toml|requirements[^/]*\.txt|Gemfile|go\.mod|Cargo\.toml|pom\.xml|build\.gradle(?:\.kts)?)$/],
  ['contract', 1, /(^|\/)(?:openapi|swagger|schema)[^/]*\.(?:ya?ml|json|graphql|prisma)$|\.(?:proto|graphql)$|(^|\/)(?:api|routes?|controllers?|handlers?|resolvers?|events?)\//i],
  ['async', 2, /(^|[/._-])(?:job|queue|worker|cron|schedule|consumer|listener|webhook)/i],
  ['ui', 4, /\.(?:css|scss|less|vue|svelte|astro|tsx|jsx|html|twig|erb)$|\.blade\.php$/],
  ['config', 2, /(^|\/)\.env\.|(^|\/)(?:config|settings)[^/]*(?:\/|\.)|\.(?:ya?ml|toml|ini|conf)$/i],
  ['docs', 8, /\.(?:md|mdx|txt|rst|adoc)$/],
  ['code', 3, CODE],
  ['other', 7, /./]
];
const LEFTOVERS = [
  { rule: 'conflict-marker', severity: 'high', re: /^(?:<{7}|>{7}) |^={7}$/, message: 'merge conflict marker' },
  { rule: 'focused-test', severity: 'high', re: /\b(?:it|test|describe|context)\.only\(|^\s*(?:fit|fdescribe)\(/, message: 'only this test would run' },
  { rule: 'debugger', severity: 'high', re: /^\s*debugger;?\s*$|\bbreakpoint\(\)|\bpdb\.set_trace\(|\bbinding\.pry\b|\b(?:dd|var_dump|dump)\(\$/, message: 'a debugger call stops or prints in production' },
  { rule: 'debug-output', severity: 'medium', re: /\bconsole\.(?:log|debug|dir)\(|^\s*print\(|\bprint_r\(|\bSystem\.out\.print|\bfmt\.Print(?:ln|f)?\(/, message: 'debug output' },
  { rule: 'empty-catch', severity: 'medium', re: /\bcatch\s?(?:\([^)]{0,80}\))?\s?\{\s*\}|^\s*except[^:]{0,80}:\s*pass\s*$/, message: 'the error disappears here: handle it, or say why it is safe to drop' },
  { rule: 'todo', severity: 'low', re: /(?:\/\/|#|\/?\*|<!--) ?(?:TODO|FIXME|XXX|HACK)\b/, message: 'a new TODO: finish it, or name the issue' },
  { rule: 'commented-code', severity: 'low', re: /^\s*(?:\/\/|#)\s?(?:(?:const|let|var|return|if|for|await|import|def|public|private)\b.{0,300}[;:{)]|[\w.$]{1,80}\(.{0,300}\);)\s*$/, message: 'commented-out code: git keeps the old version' }
];
const OUTPUT_FILE = /(^|\/)(?:scripts?|bin|cli|tools?|\.tools)\/|\.sh$/;

export const kindOf = (file) => KINDS.find(([, , re]) => re.test(file))[0];
const rankOf = (kind) => KINDS.find(([k]) => k === kind)[1];

export function leftovers(file, added) {
  if (!CODE.test(file)) return added.filter((l) => LEFTOVERS[0].re.test(l.text)).map((l) => ({ file, line: l.line, rule: 'conflict-marker', severity: 'high', message: 'merge conflict marker' }));
  const test = TEST.test(file);
  const seen = new Set();
  return pieces(added).flatMap(({ line, text }) => LEFTOVERS
    .filter((r) => !(r.rule === 'debug-output' && (test || OUTPUT_FILE.test(file))) && r.re.test(text) && !seen.has(`${line} ${r.rule}`) && seen.add(`${line} ${r.rule}`))
    .map((r) => ({ file, line, rule: r.rule, severity: r.severity, message: r.message })));
}

const stem = (file) => file.split('/').pop().replace(/\.[a-z]+$/i, '').replace(/[._-](?:test|spec|e2e|cy)$|^test_|_test$|Tests?$/i, '').toLowerCase();

export function plan(files, tracked = []) {
  const rows = files.map((f) => ({ file: f.file, kind: kindOf(f.file), status: f.status, from: f.status === 'renamed' ? f.from : undefined, added: f.added.length, removed: f.removed.length }));
  const read = rows.filter((r) => r.kind !== 'generated').sort((a, b) => rankOf(a.kind) - rankOf(b.kind) || b.added + b.removed - a.added - a.removed || a.file.localeCompare(b.file));
  const changedTests = new Set(rows.filter((r) => r.kind === 'test').map((r) => stem(r.file)));
  const hasTests = tracked.some((f) => TEST.test(f));
  const untested = !hasTests ? [] : read.filter((r) => CODE.test(r.file) && r.kind !== 'test' && r.status !== 'deleted' && r.added > 0 && !changedTests.has(stem(r.file))).map((r) => ({ file: r.file, test: tracked.find((t) => TEST.test(t) && stem(t) === stem(r.file)) || null }));
  return {
    read,
    skipped: rows.filter((r) => r.kind === 'generated').map((r) => r.file),
    lines: read.reduce((n, r) => n + r.added + r.removed, 0),
    untested,
    leftovers: files.filter((f) => kindOf(f.file) !== 'generated').flatMap((f) => leftovers(f.file, f.added))
  };
}

export function format(p, base) {
  if (!p.read.length && !p.skipped.length) return `diff-map: nothing changed against ${base}`;
  const lines = [`diff-map: ${p.read.length} file(s), ${p.lines} changed line(s) against ${base}${p.lines > 600 ? ': over 600 lines, review it in parts' : ''}`, 'read in this order (kind = the section of reference/checklists.md):'];
  p.read.slice(0, 40).forEach((r, i) => lines.push(`${String(i + 1).padStart(2)}. ${r.kind.padEnd(10)} +${r.added} -${r.removed}  ${r.file}${r.status === 'modified' ? '' : `  (${r.status}${r.from ? ` from ${r.from}` : ''})`}`));
  if (p.read.length > 40) lines.push(`... ${p.read.length - 40} more`);
  if (p.skipped.length) lines.push(`generated, not read: ${p.skipped.slice(0, 6).join(', ')}${p.skipped.length > 6 ? `, ${p.skipped.length - 6} more` : ''}`);
  if (p.untested.length) lines.push('changed code without a changed test:', ...p.untested.slice(0, 12).map((u) => `  ${u.file}${u.test ? `  (its test: ${u.test})` : '  (no test file with this name)'}`));
  if (p.untested.length > 12) lines.push(`  ... ${p.untested.length - 12} more`);
  if (p.leftovers.length) lines.push('leftovers in added lines:', ...p.leftovers.slice(0, 30).map((l) => `  [${l.severity}] ${l.file}:${l.line}  ${l.rule}  ${l.message}`));
  if (p.leftovers.length > 30) lines.push(`  ... ${p.leftovers.length - 30} more (--json lists all)`);
  return lines.map(shown).join('\n');
}

function main(argv) {
  let opts;
  try {
    opts = readArgs(argv, ['base']);
    if (opts._.length || opts.help) throw new Error('usage: diff-map.mjs [--base <ref>] [--json]');
  } catch (error) { console.error(error.message); return 2; }
  const root = repoRoot();
  if (!root) { console.error('diff-map: not a git repository'); return 2; }
  let change;
  let tracked;
  try {
    change = changesOf(root, { base: opts.base });
    tracked = trackedFiles(root);
  } catch (error) { console.error(`diff-map: ${error.message}`); return 2; }
  const result = plan(change.files, tracked);
  if (change.unread.length) console.error(unreadNote(change.unread));
  console.log(opts.json ? json({ base: change.base, unread: change.unread, ...result }) : format(result, change.base));
  const blind = change.links.length > 0 || change.unread.some((f) => CODE.test(f) && kindOf(f) !== 'generated');
  return blind || result.leftovers.some((l) => l.severity !== 'low') ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
