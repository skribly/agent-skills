#!/usr/bin/env node
/*
 * Groups SQL from a query log by shape (literals replaced with ?) to expose N+1 patterns, duplicate queries
 * and the slowest shapes. Reads Django SQL debug logs, Laravel query logs (JSON from DB::getQueryLog() or
 * DB::listen lines), PostgreSQL/MySQL logs, Prisma, Hibernate and plain SQL lines.
 * Usage: node query-log.mjs [log-file] [--min 5] [--json]      (reads stdin without a file)
 */

import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SQL_START = /\b(SELECT|INSERT|UPDATE|DELETE|WITH)\b/i;

export function shape(sql) {
  return sql
    .replace(/--[^\n]*/g, ' ')
    .replace(/'(?:[^']|'')*'/g, '?')
    .replace(/"([A-Za-z_][\w$]*)"/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\$\d+|:\w+\b|%s|%\(\w+\)s/g, '?')
    .replace(/\b\d+(\.\d+)?\b/g, '?')
    .replace(/\bIN\s*\(\s*\?(\s*,\s*\?)*\s*\)/gi, 'IN (?+)')
    .replace(/\bVALUES\s*(\(\s*\?(\s*,\s*\?)*\s*\)\s*,?\s*)+/gi, 'VALUES (?+)')
    .replace(/\s+/g, ' ')
    .replace(/\s*;\s*$/, '')
    .trim();
}

const BINDING = /^(args|params|bindings)[=:]/i;
const SPACE = /\s/;
const LINE_END = /[\n\r\u2028\u2029]/;

function withoutBindings(sql) {
  let lastEnd = sql.length - 1;
  while (lastEnd >= 0 && !LINE_END.test(sql[lastEnd])) lastEnd -= 1;
  let at = 0;
  while (at < sql.length) {
    if (!SPACE.test(sql[at])) {
      at += 1;
      continue;
    }
    const start = at;
    while (at < sql.length && SPACE.test(sql[at])) at += 1;
    if (at > lastEnd && BINDING.test(sql.slice(at, at + 9))) return sql.slice(0, start);
  }
  return sql;
}

function withoutArgs(sql) {
  let lastEnd = sql.length - 1;
  while (lastEnd >= 0 && !LINE_END.test(sql[lastEnd])) lastEnd -= 1;
  let at = sql.indexOf(';');
  while (at >= 0) {
    let next = at + 1;
    while (next < sql.length && SPACE.test(sql[next])) next += 1;
    if (next + 5 > lastEnd && sql.startsWith('args=', next)) return sql.slice(0, at);
    at = sql.indexOf(';', next);
  }
  return sql;
}

export function extract(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) {
    try {
      const data = JSON.parse(trimmed);
      const list = Array.isArray(data) ? data : data.queries || data.data || [];
      return list.filter((q) => q && (q.query || q.sql)).map((q) => ({ sql: String(q.query || q.sql), ms: Number(q.time ?? q.duration ?? q.ms ?? NaN) }));
    } catch {}
  }
  const out = [];
  for (const line of text.split(/\r?\n/)) {
    const start = line.search(SQL_START);
    if (start < 0) continue;
    let sql = line.slice(start);
    sql = withoutBindings(withoutArgs(sql));
    let ms = NaN;
    const django = line.match(/^\s*\((\d+\.\d+)\)\s/);
    const pg = line.match(/duration:\s*([\d.]+)\s*ms/);
    const generic = line.match(/\b(?:time|duration)[=:]\s*([\d.]+)\s*ms/i) || line.match(/\[([\d.]+)\s*ms\]/);
    if (django) ms = Number(django[1]) * 1000;
    else if (pg) ms = Number(pg[1]);
    else if (generic) ms = Number(generic[1]);
    out.push({ sql: sql.trim(), ms });
  }
  return out;
}

export function analyse(queries, { min = 5 } = {}) {
  const shapes = new Map();
  const exact = new Map();
  for (const q of queries) {
    const key = shape(q.sql);
    const s = shapes.get(key) || { shape: key, count: 0, ms: 0, timed: 0, example: q.sql };
    s.count++;
    if (!Number.isNaN(q.ms)) {
      s.ms += q.ms;
      s.timed++;
    }
    shapes.set(key, s);
    exact.set(q.sql, (exact.get(q.sql) || 0) + 1);
  }
  const list = [...shapes.values()];
  const nPlusOne = list
    .filter((s) => s.count >= min && /^SELECT\b/i.test(s.shape) && /WHERE[^]*?\b[\w.]+\s*(=\s*\?|IN \(\?\+\))/i.test(s.shape) && !/\bLIMIT \? OFFSET\b/i.test(s.shape))
    .sort((a, b) => b.count - a.count);
  const duplicates = [...exact.entries()].filter(([, n]) => n > 1).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([sql, count]) => ({ sql, count }));
  return {
    total: queries.length,
    distinct: list.length,
    totalMs: list.reduce((sum, s) => sum + s.ms, 0),
    nPlusOne: nPlusOne.slice(0, 8),
    slowest: list.filter((s) => s.timed).sort((a, b) => b.ms - a.ms).slice(0, 5),
    duplicates
  };
}

const cut = (s, n = 160) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

export function format(r) {
  const out = [`queries: ${r.total} (${r.distinct} distinct shapes)${r.totalMs ? ` · ${r.totalMs.toFixed(1)} ms total` : ''}`];
  if (r.nPlusOne.length) {
    out.push('N+1 suspects (same SELECT by key, many times):');
    for (const s of r.nPlusOne) out.push(`  ${String(s.count).padStart(4)}x ${s.ms ? `${s.ms.toFixed(1)} ms ` : ''}${cut(s.shape)}`);
  } else {
    out.push('no N+1 pattern above the threshold');
  }
  if (r.slowest.length) {
    out.push('slowest shapes (total time):');
    for (const s of r.slowest) out.push(`  ${s.ms.toFixed(1).padStart(8)} ms  ${s.count}x  ${cut(s.shape)}`);
  }
  if (r.duplicates.length) {
    out.push('identical queries repeated (cache or reuse the result):');
    for (const d of r.duplicates) out.push(`  ${String(d.count).padStart(4)}x ${cut(d.sql)}`);
  }
  return out.join('\n');
}

async function main(argv) {
  const file = argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--min');
  const min = argv.includes('--min') ? Number(argv[argv.indexOf('--min') + 1]) || 5 : 5;
  let text = '';
  if (file) {
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      console.error(`query-log: cannot read ${file} (${error.code || error.message})`);
      process.exit(2);
    }
  } else for await (const chunk of process.stdin) text += chunk;
  const result = analyse(extract(text), { min });
  console.log(argv.includes('--json') ? JSON.stringify(result, null, 2) : format(result));
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
