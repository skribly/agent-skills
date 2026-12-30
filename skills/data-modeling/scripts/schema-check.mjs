#!/usr/bin/env node
/*
 * Reads a database schema from SQL (`pg_dump --schema-only`, `mysqldump --no-data`, `sqlite3 app.db .schema`, or
 * written CREATE TABLE statements; several files are read in order) and reports what hurts later: a table without a
 * primary key, a foreign key without an index, money in a floating type, a time without its zone, a key too small to
 * last, a join table that lets the same pair in twice, a status any text fits in, two columns that must agree, a
 * column that points at a table by name only. Understands CREATE TABLE, ALTER TABLE ... ADD CONSTRAINT and CREATE
 * [UNIQUE] INDEX of PostgreSQL, MySQL and SQLite; other statements are skipped. --mermaid prints the tables and their
 * relations as an erDiagram instead. Reads only the files it is given and never connects to a database.
 * Usage: node schema-check.mjs <schema.sql...> [--mermaid] [--json]      (reads stdin when the file is -)
 *        exit 0 no high finding, 1 a high finding, 2 no table found or wrong usage
 */
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const CONSTRAINT = /^(?:CONSTRAINT|PRIMARY|FOREIGN|UNIQUE|CHECK|KEY|INDEX|EXCLUDE|FULLTEXT)\b/i;
const MONEY = /(?:^|_)(?:price|amount|total|cost|fee|balance|salary|tax|discount)(?:_|$)/;
const STATE = /(?:^|_)(?:status|state|type|kind|role)$/;

export function statements(sql) {
  const out = [];
  let current = '';
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (c === '-' && sql[i + 1] === '-') { while (i < sql.length && sql[i] !== '\n') i += 1; current += ' '; continue; }
    if (c === '/' && sql[i + 1] === '*') { const end = sql.indexOf('*/', i + 2); i = end < 0 ? sql.length : end + 1; current += ' '; continue; }
    if (c === '$') {
      const tag = /^\$\w{0,40}\$/.exec(sql.slice(i, i + 45))?.[0];
      if (tag) { const end = sql.indexOf(tag, i + tag.length); i = end < 0 ? sql.length : end + tag.length - 1; current += "''"; continue; }
    }
    if (c === "'") {
      let end = i + 1;
      while (end < sql.length && !(sql[end] === "'" && sql[end + 1] !== "'")) end += sql[end] === "'" ? 2 : 1;
      current += sql.slice(i, end + 1);
      i = end;
      continue;
    }
    if (c === ';') { if (current.trim()) out.push(current.trim()); current = ''; } else current += c;
  }
  if (current.trim()) out.push(current.trim());
  return out.map((s) => s.split(/\s+/).join(' '));
}

export function splitTop(text) {
  const out = [];
  let depth = 0;
  let quoted = false;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "'") quoted = !quoted;
    if (quoted) continue;
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') depth -= 1;
    else if (text[i] === ',' && depth === 0) { out.push(text.slice(from, i).trim()); from = i + 1; }
  }
  out.push(text.slice(from).trim());
  return out.filter(Boolean);
}

const inner = (text) => {
  const open = text.indexOf('(');
  if (open < 0) return '';
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === '(') depth += 1;
    else if (text[i] === ')') { depth -= 1; if (depth === 0) return text.slice(open + 1, i); }
  }
  return text.slice(open + 1);
};
const bare = (name) => name.replace(/["`[\]]/g, '').split('.').pop().toLowerCase();
const columnsIn = (text) => splitTop(inner(text)).map((c) => bare(c.split(' ')[0].split('(')[0]));

function addConstraint(table, text) {
  const body = text.replace(/^CONSTRAINT \S+ /i, '');
  if (/^PRIMARY KEY/i.test(body)) { table.primary = columnsIn(body); table.indexes.push({ columns: table.primary, unique: true }); }
  else if (/^UNIQUE/i.test(body)) table.indexes.push({ columns: columnsIn(body), unique: true });
  else if (/^(?:KEY|INDEX|FULLTEXT)/i.test(body)) table.indexes.push({ columns: columnsIn(body), unique: false });
  else if (/^CHECK/i.test(body)) table.checks.push(body.toLowerCase());
  else if (/^FOREIGN KEY/i.test(body)) {
    const at = body.search(/\bREFERENCES\b/i);
    if (at > 0) table.foreign.push({ columns: columnsIn(body.slice(0, at)), table: bare(body.slice(at + 10).trim().split(/[ (]/)[0]), onDelete: /ON DELETE (CASCADE|SET NULL|SET DEFAULT|RESTRICT|NO ACTION)/i.exec(body)?.[1]?.toUpperCase() || '' });
  }
}

export function parseSchema(sql) {
  const tables = new Map();
  const types = new Set();
  for (const s of statements(sql)) {
    const create = /^CREATE (?:(?:GLOBAL |LOCAL )?(?:TEMP|TEMPORARY|UNLOGGED) )?TABLE (?:IF NOT EXISTS )?([^\s(]+) ?\(/i.exec(s);
    if (create) {
      if (/^CREATE \S*\s?TEMP/i.test(s)) continue;
      const table = { name: bare(create[1]), columns: [], primary: [], indexes: [], foreign: [], checks: [] };
      for (const item of splitTop(inner(s))) {
        if (CONSTRAINT.test(item)) { addConstraint(table, item); continue; }
        const [rawName, ...rest] = item.split(' ');
        const text = rest.join(' ');
        const type = /^(?:(?:double precision|character varying|timestamp with(?:out)? time zone|time with(?:out)? time zone|bit varying)|[\w."]+)(?: ?\([^)]{0,2000}\))?(?: with(?:out)? time zone)?(?: unsigned)?(?:\[\])?/i.exec(text)?.[0].toLowerCase() || '';
        const column = { name: bare(rawName), type, notNull: /\bNOT NULL\b|\bPRIMARY KEY\b/i.test(text), text };
        table.columns.push(column);
        if (/\bPRIMARY KEY\b/i.test(text)) { table.primary = [column.name]; table.indexes.push({ columns: [column.name], unique: true }); }
        if (/\bUNIQUE\b/i.test(text)) table.indexes.push({ columns: [column.name], unique: true });
        if (/\bCHECK ?\(/i.test(text)) table.checks.push(text.slice(text.search(/\bCHECK/i)).toLowerCase());
        const ref = /\bREFERENCES ([^\s(]+)/i.exec(text);
        if (ref) table.foreign.push({ columns: [column.name], table: bare(ref[1]), onDelete: /ON DELETE (CASCADE|SET NULL|SET DEFAULT|RESTRICT|NO ACTION)/i.exec(text)?.[1]?.toUpperCase() || '' });
      }
      tables.set(table.name, table);
      continue;
    }
    const alter = /^ALTER TABLE (?:IF EXISTS )?(?:ONLY )?(\S+) (.*)$/i.exec(s);
    if (alter && tables.has(bare(alter[1]))) {
      for (const part of splitTop(alter[2])) if (/^ADD CONSTRAINT /i.test(part)) addConstraint(tables.get(bare(alter[1])), part.slice(4));
      else if (/^ADD (?:PRIMARY|FOREIGN|UNIQUE|KEY|INDEX)/i.test(part)) addConstraint(tables.get(bare(alter[1])), part.slice(4));
      continue;
    }
    const index = /^CREATE (UNIQUE )?INDEX (?:CONCURRENTLY )?(?:IF NOT EXISTS )?\S* ?ON (?:ONLY )?([^\s(]+)/i.exec(s);
    if (index && tables.has(bare(index[2]))) { tables.get(bare(index[2])).indexes.push({ columns: columnsIn(s.slice(s.indexOf(index[2]))), unique: Boolean(index[1]), partial: / WHERE /i.test(s) }); continue; }
    const type = /^CREATE (?:TYPE|DOMAIN) (\S+)/i.exec(s);
    if (type) types.add(bare(type[1]));
  }
  return { tables: [...tables.values()], types };
}

export function review({ tables, types }) {
  const findings = [];
  const add = (severity, table, rule, message) => findings.push({ severity, table, rule, message });
  const names = new Set(tables.map((t) => t.name));
  for (const t of tables) {
    const covered = (columns) => t.indexes.some((i) => !i.partial && columns.every((c) => i.columns.slice(0, columns.length).includes(c)));
    if (!t.primary.length) add('high', t.name, 'no-primary-key', 'a row cannot be named, updated alone or replicated: add one');
    for (const f of t.foreign) {
      if (!covered(f.columns)) add('high', t.name, 'foreign-key-without-index', `${f.columns.join(', ')} -> ${f.table}: every delete in ${f.table} scans ${t.name}, and so does the join (MySQL makes this index itself)`);
      if (!f.onDelete) add('low', t.name, 'no-on-delete', `${f.columns.join(', ')} -> ${f.table}: say what a delete does (RESTRICT, CASCADE or SET NULL)`);
      if (f.onDelete === 'SET NULL' && t.columns.some((c) => f.columns.includes(c.name) && c.notNull)) add('high', t.name, 'set-null-on-required', `${f.columns.join(', ')} is NOT NULL and ON DELETE SET NULL: the delete always fails`);
    }
    for (const c of t.columns) {
      if (MONEY.test(c.name) && /^(?:real|float|double|money)/.test(c.type)) add('high', t.name, 'money-as-float', `${c.name} ${c.type}: 0.1 + 0.2 is not 0.3; use numeric(precision, scale) or whole minor units, and keep the currency`);
      if (/^timestamp(?! with time)(?!tz)/.test(c.type) && !/with time zone/.test(c.type) && !/engine ?=/i.test(c.text)) add('medium', t.name, 'time-without-zone', `${c.name} ${c.type}: which zone is it? PostgreSQL: timestamptz; MySQL: write UTC and say so`);
      if (STATE.test(c.name) && /^(?:text|varchar|character varying|char)/.test(c.type) && !t.checks.some((k) => k.includes(c.name)) && !types.has(c.type) && !t.foreign.some((f) => f.columns.includes(c.name))) add('medium', t.name, 'open-status', `${c.name} takes any text: a CHECK (... IN ...), an enum or a lookup table`);
      if (/_id$/.test(c.name) && !t.foreign.some((f) => f.columns.includes(c.name)) && !t.primary.includes(c.name)) {
        const stem = c.name.slice(0, -3);
        const target = [stem, `${stem}s`, `${stem}es`, stem.replace(/y$/, 'ies')].find((n) => names.has(n));
        if (target) add('medium', t.name, 'reference-by-name-only', `${c.name} looks like ${target} and has no foreign key: nothing stops an orphan`);
      }
      if (t.primary.length === 1 && t.primary[0] === c.name && /^(?:serial|integer|int(?:\(\d+\))?|int4|smallint|smallserial|mediumint)$/.test(c.type)) add('low', t.name, 'small-key', `${c.name} ${c.type}: ends at 2,147,483,647 or sooner; bigint costs four bytes`);
    }
    const flags = t.columns.filter((c) => /^bool/.test(c.type) && /^(?:is|has|was)_/.test(c.name)).map((c) => c.name);
    if (flags.length >= 3) add('medium', t.name, 'flags-for-a-state', `${flags.join(', ')}: ${2 ** flags.length} combinations, few of them valid; one status column, or a time per event`);
    const optional = t.columns.filter((c) => !c.notNull && !t.primary.includes(c.name)).length;
    if (t.columns.length >= 8 && optional / t.columns.length > 0.7) add('low', t.name, 'mostly-optional', `${optional} of ${t.columns.length} columns may be null: several things in one table, or missing NOT NULL`);
    if (t.foreign.length === 2 && t.columns.length <= 5) {
      const pair = t.foreign.flatMap((f) => f.columns);
      if (!t.indexes.some((i) => i.unique && i.columns.length <= pair.length && i.columns.every((c) => pair.includes(c)))) add('high', t.name, 'pair-not-unique', `joins ${t.foreign.map((f) => f.table).join(' and ')} but the same pair can be stored twice: PRIMARY KEY or UNIQUE (${pair.join(', ')})`);
    }
    const seen = t.indexes.filter((i) => !i.partial);
    for (const i of seen) if (!i.unique && seen.some((o) => o !== i && o.columns.length > i.columns.length && i.columns.every((c, n) => o.columns[n] === c))) add('low', t.name, 'redundant-index', `(${i.columns.join(', ')}) is the start of a longer index: it only slows writes`);
  }
  const order = { high: 0, medium: 1, low: 2 };
  return findings.sort((a, b) => order[a.severity] - order[b.severity] || a.table.localeCompare(b.table));
}

export function mermaid({ tables }) {
  const word = (s) => s.replace(/\W+/g, '_').replace(/^_|_$/g, '') || 'unknown';
  const lines = ['erDiagram'];
  for (const t of tables) {
    lines.push(`  ${word(t.name)} {`);
    for (const c of t.columns) lines.push(`    ${word(c.type)} ${word(c.name)}${t.primary.includes(c.name) ? ' PK' : t.foreign.some((f) => f.columns.includes(c.name)) ? ' FK' : ''}`);
    lines.push('  }');
  }
  for (const t of tables) for (const f of t.foreign) {
    const one = t.indexes.some((i) => i.unique && i.columns.length === f.columns.length && i.columns.every((c) => f.columns.includes(c)));
    const optional = t.columns.some((c) => f.columns.includes(c.name) && !c.notNull && !t.primary.includes(c.name));
    lines.push(`  ${word(f.table)} ${optional ? '|o' : '||'}--${one ? 'o|' : 'o{'} ${word(t.name)} : "${f.columns.join(', ')}"`);
  }
  return lines.join('\n');
}

export function format(schema, findings) {
  const relations = schema.tables.reduce((n, t) => n + t.foreign.length, 0);
  return [`schema-check: ${schema.tables.length} table(s), ${relations} foreign key(s), ${findings.length} finding(s)`, ...findings.map((f) => `${f.severity.padEnd(6)} ${f.table}  ${f.rule}  ${f.message}`)].join('\n');
}

function main(argv) {
  const files = argv.filter((a) => !a.startsWith('--'));
  if (!files.length || argv.includes('--help')) { console.error('usage: schema-check.mjs <schema.sql...> [--mermaid] [--json]'); return 2; }
  let schema;
  try { schema = parseSchema(files.map((f) => readFileSync(f === '-' ? 0 : f, 'utf8')).join(';\n')); } catch (error) { console.error(`schema-check: ${error.message}`); return 2; }
  if (!schema.tables.length) { console.error('schema-check: no CREATE TABLE found'); return 2; }
  const findings = review(schema);
  console.log(argv.includes('--mermaid') ? mermaid(schema) : argv.includes('--json') ? JSON.stringify({ tables: schema.tables, findings }, null, 2) : format(schema, findings));
  return findings.some((f) => f.severity === 'high') ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
