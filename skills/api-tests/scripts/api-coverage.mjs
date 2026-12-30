#!/usr/bin/env node
/*
 * Which operations and documented answers of an OpenAPI spec the tests never touch. For every operation of the spec it
 * looks in the test files for the path (a parameter matches one segment, a server prefix such as /api/v1 in front is
 * fine) next to the method, and for the status codes asserted in the lines after it; it prints the operations with no
 * test first, then the documented codes no test expects. Reads JavaScript, TypeScript, Python, PHP, Java, Kotlin, Go
 * and Ruby tests, Hurl files and Postman collections as text: a path built from variables is not seen, so a gap is a
 * question to check. It measures what is asserted, not whether it is right.
 * Usage: node api-coverage.mjs <spec.yaml|spec.json> [test files or folders...] [--grep text] [--json]
 *        exit 0 every operation has a test, 1 at least one has none, 2 usage
 */
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { json, numbered, shown, targetsOf, unreadNote } from './diff-lines.mjs';
import { parseSpec, summarise } from './openapi-map.mjs';

const TEST = /(^|\/)(?:tests?|specs?|__tests__|e2e)\/.*\.(?:[cm]?[jt]sx?|py|php|java|kt|go|rb|cs)$|[._-](?:test|spec)\.[cm]?[jt]sx?$|\.hurl$|postman[^/]*\.json$|_test\.(?:go|py)$|(^|\/)test_[^/]+\.py$|Test\.(?:php|java|kt)$|_spec\.rb$/i;
const NAMED = { assertOk: 200, assertCreated: 201, assertAccepted: 202, assertNoContent: 204, assertUnauthorized: 401, assertForbidden: 403, assertNotFound: 404, assertConflict: 409, assertUnprocessable: 422, isOk: 200, isCreated: 201, isNoContent: 204, isBadRequest: 400, isUnauthorized: 401, isForbidden: 403, isNotFound: 404, isConflict: 409, StatusOK: 200, StatusCreated: 201, StatusNoContent: 204, StatusBadRequest: 400, StatusUnauthorized: 401, StatusForbidden: 403, StatusNotFound: 404, StatusConflict: 409, StatusUnprocessableEntity: 422 };
const CODE = /(?:status\w*|expect|HTTP(?:\/[\d.*]+)?|toBe|toEqual|have_http_status|code|HTTP_)\W{0,12}([1-5]\d\d)\b/gi;
const PATH = /["'`\s(}](\/[A-Za-z0-9_\-./{}$:*<>%~()]{0,300})/g;
const WINDOW = 14;

const segments = (route) => route.split('?')[0].split('/').filter(Boolean);
const isParam = (s) => /^\{[^}]*\}$|^:\w/.test(s);

export function matches(route, used) {
  const want = segments(route);
  const got = segments(used);
  if (!want.length) return got.length === 0;
  if (got.length < want.length || got.length > want.length + 4) return false;
  const tail = got.slice(got.length - want.length);
  if (!got.slice(0, got.length - want.length).every((s) => /^(?:api|rest|public|internal|v\d+(?:\.\d+)?|\$?\{\{?\w+\}?\})$/i.test(s))) return false;
  return want.every((s, i) => (isParam(s) ? tail[i].length > 0 : s === tail[i]));
}

export function callsIn(text) {
  const lines = text.split(/\r?\n/);
  const calls = [];
  const seen = new Set();
  const row = (n) => (lines[n] || '').slice(0, 2000);
  for (const { line: number, text: line, at = 0 } of numbered(text)) {
    const i = number - 1;
    for (const m of ` ${line}`.matchAll(PATH)) {
      if (seen.has(`${i} ${at + m.index}`)) continue;
      seen.add(`${i} ${at + m.index}`);
      const near = `${row(i - 1)}\n${line}\n${row(i + 1)}\n${row(i + 2)}`;
      const before = line.slice(0, Math.max(0, m.index));
      const verb = before.match(/(?:\.|->|\b)(get|post|put|patch|delete|head)(?:Json|ForEntity)?\s?\(\s?["'`f]?[^"'`]{0,60}$/i)?.[1] || before.match(/^\s*(GET|POST|PUT|PATCH|DELETE|HEAD)\s/)?.[1] || before.match(/["'](GET|POST|PUT|PATCH|DELETE|HEAD)["'],?\s?["'`]?$/)?.[1] || near.match(/method["']?\s?[:=]\s?["'`](GET|POST|PUT|PATCH|DELETE|HEAD)/i)?.[1] || 'GET';
      const codes = new Set();
      for (let j = i; j < Math.min(lines.length, i + WINDOW); j++) {
        const next = j === i ? line : row(j);
        if (j > i && /^\s*(?:it|test)\s?\(|^\s*(?:async )?def test_|function test|^(?:GET|POST|PUT|PATCH|DELETE) /.test(next)) break;
        if (j > i && codes.size && /\.(?:get|post|put|patch|delete)(?:Json)?\s?\(\s?["'`f]/i.test(next)) break;
        for (const c of next.matchAll(CODE)) codes.add(Number(c[1]));
        for (const [name, code] of Object.entries(NAMED)) if (next.includes(name)) codes.add(code);
      }
      calls.push({ method: verb.toUpperCase(), path: m[1].replace(/[).]+$/, ''), line: i + 1, codes: [...codes] });
    }
  }
  return calls;
}

export function coverage(endpoints, files) {
  const calls = files.flatMap(({ file, text }) => callsIn(text).map((c) => ({ ...c, file })));
  return endpoints.map((e) => {
    const literal = segments(e.path).filter((s) => !isParam(s)).length;
    const own = calls.filter((c) => c.method === e.method && matches(e.path, c.path) && !endpoints.some((o) => o !== e && o.method === e.method && matches(o.path, c.path) && segments(o.path).filter((s) => !isParam(s)).length > literal));
    const seen = new Set(own.flatMap((c) => c.codes));
    const documented = e.responses.filter((r) => /^\d{3}$/.test(r)).map(Number);
    return { method: e.method, path: e.path, auth: e.auth, tests: own.length, where: own.slice(0, 2).map((c) => `${c.file}:${c.line}`), tested: [...seen].sort(), missing: documented.filter((c) => !seen.has(c)), undocumented: [...seen].filter((c) => documented.length && !documented.includes(c) && !e.responses.includes('default') && !e.responses.includes(`${String(c)[0]}XX`)).sort() };
  });
}

export function format(rows, tests) {
  const none = rows.filter((r) => !r.tests);
  const partial = rows.filter((r) => r.tests && (r.missing.length || r.undocumented.length));
  const lines = [`api-coverage: ${rows.length - none.length} of ${rows.length} operation(s) appear in ${tests} test file(s)`];
  if (none.length) lines.push('no test:', ...none.slice(0, 40).map((r) => `  ${r.method.padEnd(6)} ${r.path}  (${r.auth === 'public' ? 'public' : `auth ${r.auth}`}; documented ${r.missing.join(', ') || 'no codes'})`));
  if (none.length > 40) lines.push(`  ... ${none.length - 40} more`);
  if (partial.length) lines.push('answers no test expects:', ...partial.slice(0, 40).map((r) => `  ${r.method.padEnd(6)} ${r.path}  tested ${r.tested.join(', ') || 'no code'}${r.missing.length ? `; missing ${r.missing.join(', ')}` : ''}${r.undocumented.length ? `; not in the spec ${r.undocumented.join(', ')}` : ''}  (${r.where[0]})`));
  return lines.map(shown).join('\n');
}

function main(argv) {
  const at = argv.indexOf('--grep');
  const grep = at >= 0 ? argv[at + 1] : '';
  const [spec, ...paths] = argv.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
  if (!spec) { console.error('usage: api-coverage.mjs <spec.yaml|spec.json> [test files or folders...] [--grep text] [--json]'); return 2; }
  let endpoints;
  let targets;
  try {
    endpoints = summarise(parseSpec(readFileSync(spec, 'utf8'))).endpoints.filter((e) => !grep || `${e.method} ${e.path} ${e.tags.join(' ')}`.toLowerCase().includes(grep.toLowerCase()));
    const picked = targetsOf({ paths, all: !paths.length, keep: (f) => paths.length > 0 || TEST.test(f) });
    targets = picked.targets;
    if (picked.unread.length || picked.left) console.error(unreadNote(picked.unread, picked.left));
  } catch (error) { console.error(shown(`api-coverage: ${error.message}`)); return 2; }
  const rows = coverage(endpoints, targets);
  console.log(argv.includes('--json') ? json({ tests: targets.length, operations: rows }) : format(rows, targets.length));
  return rows.some((r) => !r.tests) ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
