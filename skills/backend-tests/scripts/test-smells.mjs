#!/usr/bin/env node
/*
 * Finds tests that look green without proving anything, and tests that will fail at random: a test with no assertion,
 * an assertion that is always true, a focused or silently skipped test, a fixed sleep, a call to a real host, and for
 * browser specs layout selectors, forced clicks, `networkidle` and a web-first assertion that is not awaited. Reads
 * JavaScript and TypeScript, Python, PHP, Java, Kotlin, Go and Ruby tests line by line; a test's body is the block
 * indented under its first line, so an unformatted file can fool it. Every hit is a question to check, not a verdict.
 * Shared by backend-tests and e2e-tests; edit shared/scripts/test-smells.mjs, then `agent-skills manifest --write`.
 * Usage: node test-smells.mjs [files or folders...] [--all] [--base <ref>] [--json]   (default: the changed test files)
 *        exit 0 no high finding, 1 a high finding, 2 usage
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { codeOf, json, readArgs, shown, targetsOf, unreadNote } from './diff-lines.mjs';

const TEST = /[._-](?:test|spec|e2e|cy)\.[cm]?[jt]sx?$|(^|\/)(?:test_[^/]+|[^/]+_test)\.py$|Test\.(?:php|java|kt)$|Tests\.(?:java|cs)$|_test\.go$|_(?:spec|test)\.rb$|(^|\/)tests\/(?:Feature|Unit)\/[^/]+\.php$/;
const BROWSER = /@playwright\/test|cypress|\bpage\.(?:goto|getBy|locator)|\bcy\.(?:visit|get)/;
const START = [
  /^\s*(?:it|test)(?:\.(?:only|concurrent|each\([^)]{0,200}\)))?\(\s?(['"`])/, /^\s*(?:async )?def (test_\w+)/, /^\s*(?:public )?function (test\w+)/,
  /^func (Test\w+)\(t /, /^\s*(?:public )?void (\w+)\(\)/, /^\s*it ['"]/
];
const ASSERTS = /\bexpect\w*\s?[(.<]|\bassert\w*\b|\.should\b|\bshould\(|\bt\.(?:Error|Fatal|Fail)|\brequire\.\w|->(?:assert|see|expect)\w*|\braises\(|\bverify\w*\(|\bverify\(|StepVerifier|\bcheck\w*\(|toMatch|\.resolves\b|\.rejects\b|\.expect\(/;
const LOCAL = /^https?:\/\/(?:localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|[\w.-]*\.(?:test|local|localhost|invalid|example)\b|[\w.-]*example\.(?:com|org|net)\b)/i;
const REQUEST = /\b(?:fetch|axios(?:\.\w+)?|got|requests\.\w+|httpx\.\w+|urlopen|file_get_contents|http\.(?:Get|Post)|Http::\w+)\(\s?f?["'`](https?:\/\/[^"'`\s]{1,300})/;

const LINE_RULES = [
  { rule: 'focused', severity: 'high', re: /\b(?:it|test|describe|context)\.only\(|^\s*(?:fit|fdescribe)\(/, message: 'only this test runs: every other one is silently left out' },
  { rule: 'always-true', severity: 'high', re: /expect\((true|false|1|null)\)\.(?:toBe|toEqual)\(\1\)|\bassert (?:True|1)\s*$|assertTrue\((?:true|True)\)/, message: 'asserts a constant: it passes whatever the code does' },
  { rule: 'skipped', severity: 'medium', re: /\b(?:it|test|describe)\.skip\(\s?['"`]|^\s*x(?:it|describe)\(|@pytest\.mark\.skip\s*$|@pytest\.mark\.skip\(\)|markTestSkipped\(\)|@(?:Disabled|Ignore)\s*$|\bt\.Skip\(\)/, message: 'skipped with no reason: name the issue, or delete it' },
  { rule: 'sleep', severity: 'medium', re: /\bwaitForTimeout\(|\bcy\.wait\(\s?\d|\btime\.sleep\(|\bThread\.sleep\(|\btime\.Sleep\(|\busleep\(|^\s*sleep\(\s?\d|new Promise\(\s?\(?\w{0,20}\)? ?=> ?setTimeout\(/, message: 'a fixed sleep: too short on a slow machine, wasted on a fast one; wait for the condition' }
];
const BROWSER_RULES = [
  { rule: 'layout-selector', severity: 'medium', re: /\.locator\(\s?["'`](?:xpath=|\/\/|[^"'`]{0,200}(?: > |:nth-(?:child|of-type)))/, message: 'tied to the layout: use getByRole, getByLabel or a test id' },
  { rule: 'forced-action', severity: 'medium', re: /\bforce:\s?true/, message: 'force skips the checks a person would hit: find out what covers the element' },
  { rule: 'network-idle', severity: 'low', re: /networkidle/, message: 'polling and analytics never go idle: wait for what the user sees' },
  { rule: 'element-handle', severity: 'low', re: /\bpage\.\$\$?\(|\bwaitForSelector\(/, message: 'no auto-waiting: use a locator with a web-first assertion' },
  { rule: 'not-awaited', severity: 'high', re: /^\s*expect\(\s?(?:page|[\w.]{0,60}(?:getBy\w+|locator)\()[^;]{0,400}\)\.(?:not\.)?to(?:BeVisible|BeHidden|HaveText|HaveURL|HaveCount|ContainText|HaveValue|BeEnabled|BeDisabled|BeChecked)\(/, message: 'a web-first assertion without await: the test ends before it is checked' }
];

const indentOf = (text) => text.length - text.trimStart().length;

export function testBlocks(lines) {
  const blocks = [];
  for (let i = 0; i < lines.length; i++) {
    if (!START.some((re) => re.test(lines[i]))) continue;
    if (/^\s*(?:public )?void /.test(lines[i]) && !lines.slice(Math.max(0, i - 3), i).some((l) => /@(?:Test|ParameterizedTest)\b/.test(l))) continue;
    const indent = indentOf(lines[i]);
    let end = i;
    for (let j = i + 1; j < lines.length; j++) {
      if (!lines[j].trim()) continue;
      if (indentOf(lines[j]) < indent || (indentOf(lines[j]) === indent && !/^\s*[)}\]{]/.test(lines[j]))) break;
      end = j;
      if (indentOf(lines[j]) === indent && /^\s*[)}]/.test(lines[j]) && !/\{\s*$/.test(lines[j])) break;
    }
    blocks.push({ start: i + 1, end: end + 1, text: lines.slice(i, end + 1).join('\n') });
    i = end;
  }
  return blocks;
}

export function smells(target) {
  const { file, text, lines, whole } = target;
  const findings = [];
  const seen = new Set();
  const add = (line, severity, rule, message) => seen.has(`${line} ${rule}`) || (seen.add(`${line} ${rule}`), findings.push({ file, line, severity, rule, message }));
  const all = text.split(/\r?\n/);
  const browser = BROWSER.test(text);
  for (const row of lines) {
    const { line } = row;
    const raw = codeOf(row, file, all);
    if (!raw.trim()) continue;
    for (const r of browser ? [...LINE_RULES, ...BROWSER_RULES] : LINE_RULES) if (r.re.test(raw)) add(line, r.severity, r.rule, r.message);
    const url = raw.match(REQUEST)?.[1];
    if (url && !LOCAL.test(url)) add(line, 'high', 'real-host', `calls ${url.slice(0, 80)}: fake it at the boundary, or the test fails with somebody else's server`);
  }
  const changed = new Set(lines.map((l) => l.line));
  for (const block of testBlocks(all)) {
    if (!whole && ![...Array(block.end - block.start + 1).keys()].some((n) => changed.has(block.start + n))) continue;
    if (!ASSERTS.test(block.text.slice(block.text.indexOf('\n') + 1)) && !ASSERTS.test(block.text.split('\n')[0].replace(/^\s*(?:it|test)[^(]*\(\s?(["'`]).*?\1/, ''))) add(block.start, 'high', 'no-assertion', 'nothing is asserted: it only proves that the code did not throw');
  }
  return findings;
}

const ORDER = { high: 0, medium: 1, low: 2 };

export function format({ findings, files, mode, base }) {
  const scope = mode === 'diff' ? `changed against ${base}` : mode;
  const lines = [`test-smells: ${files} test file(s) [${scope}], ${findings.length} finding(s)`];
  for (const f of findings) lines.push(`${f.severity.padEnd(6)} ${f.file}:${f.line}  ${f.rule}  ${f.message}`);
  return lines.map(shown).join('\n');
}

function main(argv) {
  let opts;
  let picked;
  try {
    opts = readArgs(argv, ['base']);
    if (opts.help) throw new Error('usage: test-smells.mjs [files or folders...] [--all] [--base <ref>] [--json]');
    picked = targetsOf({ paths: opts._, all: opts.all, base: opts.base, keep: (f) => TEST.test(f) });
  } catch (error) { console.error(error.message); return 2; }
  if (picked.unread.length || picked.left) console.error(unreadNote(picked.unread, picked.left));
  const findings = picked.targets.flatMap(smells).sort((a, b) => ORDER[a.severity] - ORDER[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
  const result = { mode: picked.mode, base: picked.base, files: picked.targets.length, unread: picked.unread, findings };
  console.log(opts.json ? json(result) : format(result));
  return findings.some((f) => f.severity === 'high') ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
