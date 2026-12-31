#!/usr/bin/env node
/*
 * Reads a query plan and names the step that costs the time. Takes PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` as text or
 * with FORMAT JSON, and the tree MySQL 8 prints for `EXPLAIN ANALYZE`. The time of a node in those plans includes its
 * children and is an average per loop, which is what people misread; here every node gets its own time: actual time x
 * loops minus the same sum of its children. Below the ranking come the findings a plan proves by itself: rows read and
 * thrown away by a filter, the lowest row estimate that is wrong by ten times or more, a sort or hash that spilled to disk, an inner side
 * run thousands of times, an index-only scan that still visits the table. A plan without ANALYZE has no times: only its
 * shape is reported. The parallel workers of PostgreSQL count as loops, so the own times can add up to more than the
 * wall time.
 * Usage: node explain.mjs [plan-file] [--top 5] [--json]      (reads stdin without a file)
 *        exit 0 nothing found, 1 at least one finding, 2 no plan in the input or wrong usage
 */
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MAX_LINE = 4000;
const NUM = '(\\d+(?:\\.\\d+)?(?:e[+-]?\\d+)?)';
const ACTUAL = new RegExp(`\\(actual time=${NUM}\\.\\.${NUM} rows=${NUM} loops=(\\d+)\\)`);
const COST = new RegExp(`\\(cost=${NUM}(?:\\.\\.${NUM})? rows=${NUM}`);
const FEW_ROWS = 1000;
const OFF_BY = 10;
const MANY_LOOPS = 1000;

const node = (label) => ({ label, estimated: null, rows: null, loops: 1, total: null, removed: 0, notes: {}, children: [] });

export function parseText(text) {
  const roots = [];
  const stack = [];
  let planning = null;
  let execution = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.slice(0, MAX_LINE).replace(/^\s*\|/, '').replace(/\|\s*$/, '');
    const time = line.match(/(Planning|Execution) Time: (\d+(?:\.\d+)?) ms/i);
    if (time) { if (time[1].toLowerCase() === 'planning') planning = Number(time[2]); else execution = Number(time[2]); continue; }
    const cost = line.match(COST);
    const actual = line.match(ACTUAL);
    if (cost || actual) {
      const first = Math.min(...[line.indexOf('(cost='), line.indexOf('(actual time=')].filter((n) => n >= 0));
      const arrow = line.indexOf('->');
      const depth = arrow >= 0 && arrow < first ? arrow : -1;
      const current = node(line.slice(depth >= 0 ? depth + 2 : 0, first).trim());
      if (cost) current.estimated = Number(cost[3]);
      if (actual) { current.total = Number(actual[2]) * Number(actual[4]); current.rows = Number(actual[3]); current.loops = Number(actual[4]); }
      while (stack.length && stack[stack.length - 1].depth >= depth) stack.pop();
      if (stack.length) stack[stack.length - 1].node.children.push(current); else roots.push(current);
      stack.push({ depth, node: current });
      continue;
    }
    if (/\(never executed\)/.test(line) || !stack.length) continue;
    const top = stack[stack.length - 1].node;
    const removed = line.match(/Rows Removed by (?:Filter|Join Filter|Index Recheck): (\d+)/);
    if (removed) top.removed += Number(removed[1]);
    for (const [key, re] of Object.entries({ filter: /^\s*Filter: (.{1,300})/, sort: /Sort Method: (external \w+)\s+Disk: (\d+)kB/, batches: /Batches: (\d+)/, heap: /Heap Fetches: (\d+)/ })) {
      const m = line.match(re);
      if (m) top.notes[key] = m[2] || m[1].trim();
    }
  }
  return { roots, planning, execution };
}

export function parseJson(data) {
  const entry = Array.isArray(data) ? data[0] : data;
  if (!entry?.Plan) return { roots: [], planning: null, execution: null };
  const read = (p) => {
    const on = p['Relation Name'] ? ` on ${p['Relation Name']}` : '';
    const n = node(`${p['Node Type']}${p['Index Name'] ? ` using ${p['Index Name']}` : ''}${on}`);
    n.estimated = p['Plan Rows'] ?? null;
    n.loops = p['Actual Loops'] ?? 1;
    n.rows = p['Actual Rows'] ?? null;
    n.total = p['Actual Total Time'] === undefined ? null : p['Actual Total Time'] * n.loops;
    n.removed = (p['Rows Removed by Filter'] || 0) + (p['Rows Removed by Join Filter'] || 0) + (p['Rows Removed by Index Recheck'] || 0);
    if (p.Filter) n.notes.filter = String(p.Filter).slice(0, 300);
    if (/^external/.test(p['Sort Method'] || '')) n.notes.sort = String(p['Sort Space Used'] ?? '?');
    if (p['Hash Batches'] > 1) n.notes.batches = String(p['Hash Batches']);
    if (p['Heap Fetches']) n.notes.heap = String(p['Heap Fetches']);
    n.children = (p.Plans || []).map(read);
    return n;
  };
  return { roots: [read(entry.Plan)], planning: entry['Planning Time'] ?? null, execution: entry['Execution Time'] ?? null };
}

export function analyse(plan) {
  const nodes = [];
  const off = (n) => {
    if (n.rows === null || n.estimated === null || Math.max(n.rows, n.estimated) < FEW_ROWS / 10) return false;
    const ratio = Math.max(n.rows, 1) / Math.max(n.estimated, 1);
    return ratio >= OFF_BY || ratio <= 1 / OFF_BY;
  };
  const walk = (n) => {
    const children = n.children.reduce((sum, c) => sum + (c.total || 0), 0);
    const node = { ...n, self: n.total === null ? null : Math.max(0, n.total - children), misjudged: false };
    nodes.push(node);
    const below = n.children.map(walk).some(Boolean);
    node.misjudged = off(n) && !below;
    return below || node.misjudged;
  };
  plan.roots.forEach(walk);
  const measured = nodes.some((n) => n.total !== null);
  const total = plan.execution ?? plan.roots.reduce((sum, r) => sum + (r.total || 0), 0);
  const findings = [];
  const add = (n, rule, message) => findings.push({ node: n.label, rule, message, weight: n.self || 0 });
  for (const n of nodes) {
    const read = (n.rows || 0) + n.removed;
    const table = /(?:Seq Scan|Table scan) on (\S+)/.exec(n.label)?.[1];
    if (n.removed * n.loops >= FEW_ROWS && n.removed / Math.max(1, read) >= 0.9) add(n, 'filter-throws-away', `reads ${Math.round(read * n.loops)} rows to keep ${Math.round((n.rows || 0) * n.loops)}: an index on the filtered column(s)${n.notes.filter ? ` ${n.notes.filter}` : ''} would read only those`);
    else if (table && (n.rows || 0) * n.loops >= FEW_ROWS * 100) add(n, 'full-scan', `returns ${Math.round(n.rows * n.loops)} rows of ${table}: an index does not help when most rows are wanted; ask for fewer rows or columns, or aggregate`);
    if (n.misjudged) add(n, 'wrong-estimate', `the planner expected ${n.estimated} rows and got ${n.rows}, and every step above builds on it: ANALYZE the table; still wrong, extended statistics on columns that depend on each other`);
    if (n.notes.sort) add(n, 'sort-on-disk', `the sort did not fit in memory (${n.notes.sort} kB on disk): an index in that order, fewer rows, or more work_mem for this query only`);
    if (Number(n.notes.batches) > 1) add(n, 'hash-on-disk', `the hash was split into ${n.notes.batches} batches: fewer rows or columns on the smaller side, or more work_mem for this query only`);
    if (n.loops >= MANY_LOOPS && n.total !== null && n.total >= total * 0.2) add(n, 'many-loops', `ran ${n.loops} times: ${/index/i.test(n.label) ? 'each run is already an index lookup, so bring fewer rows to the join' : 'index the join column of this side'}, or fix the wrong estimate that made the planner loop instead of hash`);
    if (Number(n.notes.heap) >= FEW_ROWS) add(n, 'heap-fetches', `an index-only scan that visited the table ${n.notes.heap} times: VACUUM the table so its visibility map is current`);
  }
  return { measured, total, planning: plan.planning, nodes: nodes.length, ranked: measured ? nodes.filter((n) => n.self !== null).sort((a, b) => b.self - a.self) : [], shape: nodes.map((n) => n.label), findings: findings.sort((a, b) => b.weight - a.weight) };
}

const ms = (value) => (value >= 100 ? String(Math.round(value)) : value.toFixed(2));

export function format(r, top = 5) {
  const lines = [];
  if (r.measured) {
    lines.push(`explain: ${ms(r.total)} ms in ${r.nodes} step(s)${r.planning ? `, planning ${ms(r.planning)} ms` : ''}`, 'own time, without the steps below it:');
    for (const n of r.ranked.slice(0, top)) lines.push(`  ${`${ms(n.self)} ms`.padStart(11)}  ${String(r.total ? Math.round((n.self / r.total) * 100) : 0).padStart(3)}%  ${n.label.slice(0, 120)}  (rows ${n.rows}${n.estimated === null ? '' : `, expected ${n.estimated}`}${n.loops > 1 ? `, loops ${n.loops}` : ''})`);
    lines.push(r.findings.length ? 'findings:' : 'no finding: the plan reads about what it returns');
    for (const f of r.findings.slice(0, 8)) lines.push(`  ${f.rule}  ${f.node.slice(0, 80)}: ${f.message}`);
  } else lines.push(`explain: ${r.nodes} step(s), no times: run it with ANALYZE (it executes the query: wrap a write in BEGIN and ROLLBACK)`, ...r.shape.slice(0, 20).map((s) => `  ${s.slice(0, 120)}`));
  return lines.join('\n');
}

export function parse(text) {
  const start = text.search(/[[{]/);
  if (start >= 0 && /^[\s+|]*(?:QUERY PLAN[\s\-+|]*)?$/.test(text.slice(0, start)) && /"Plan"/.test(text)) {
    const end = Math.max(text.lastIndexOf(']'), text.lastIndexOf('}'));
    return parseJson(JSON.parse(text.slice(start, end + 1).replace(/\s*\+\r?\n/g, '\n')));
  }
  return parseText(text);
}

function main(argv) {
  const at = argv.indexOf('--top');
  const top = at >= 0 ? Number(argv[at + 1]) : 5;
  const files = argv.filter((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1));
  if (files.length > 1 || argv.includes('--help') || !Number.isInteger(top) || top < 1) { console.error('usage: explain.mjs [plan-file] [--top 5] [--json]'); return 2; }
  let result;
  try { result = analyse(parse(readFileSync(files[0] ?? 0, 'utf8'))); } catch (error) { console.error(`explain: ${error.message}`); return 2; }
  if (!result.nodes) { console.error('explain: no query plan found in the input'); return 2; }
  console.log(argv.includes('--json') ? JSON.stringify(result, null, 2) : format(result, top));
  return result.findings.length ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
