#!/usr/bin/env node
/*
 * Mechanical half of the seed skill, for an app made from the Skribly app template: the seeds of one module
 * (`seed:minimal` and `seed:demo`, fixed ids and a fixed clock, demo rows in Polish and English for the demo
 * organisations). It carries no copy of a seed: it reads the reference module's seed.ts of the project every time.
 * - inspect --module <m>: the reference seed and the anchors this script relies on, the demo organisations and roles
 *   of the development identity, the module's tables with each column's role (id, organisation, person, time, value,
 *   required), the module's current seed and a rows-file skeleton for it.
 * - write --module <m> --rows <file>: a new seed.ts is the reference's seed.ts renamed, with its row interface, its
 *   DEMO_ array and its row mapping rebuilt from the module's schema.ts and the rows file, so the imports, the person
 *   helper, the fixed clock, the per-organisation tenant transactions and the insert that skips existing rows stay
 *   exactly the reference's. An existing seed.ts is extended instead: the new rows are appended to its DEMO_ array,
 *   so the ids of the rows already there do not move (`--replace` rebuilds it). A missing seed.test.ts is derived
 *   from the reference's without the lines that name its demo rows; an existing one that still names rows that are
 *   gone makes the run exit 1. The rows file is validated first: known organisation keys, a person of that role in
 *   that organisation, every organisation the seed writes to, both languages (pl and en), known columns and every
 *   required one.
 * - check [--module <m>]: defineSeeds with minimal and demo, registered in index.ts, no random ids or clock reads, no
 *   literal ids, writes only through tx and an insert that skips existing rows; warns on one organisation only and
 *   on demo text without Polish letters.
 * Files written are formatted with the project's own Prettier when it is installed. --dry-run writes nothing.
 * Usage: node seed.mjs inspect|write|check [--module <m>] [--rows <file>] [--project <dir>] [--reference <m>]
 *        exit 0 on success, 1 when a check fails or a write is refused, 2 on wrong usage
 */
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MODULES_DIR, UsageError, WORD_RE, demoArray, demoStrings, dropLinesNaming, findReference, forms, formatFiles, isDir,
  isFile, listModules, read, renamer, singular, stringsIn
} from './app-reference.mjs';

const USAGE = `usage: seed.mjs <command> [options]
  inspect --module <m>                 what the seed of <m> would be built from, and a rows-file skeleton
  write --module <m> --rows <file>     create seed.ts from the reference, or append the rows to the existing one
        [--replace] [--table <export>] [--user-column <property>] [--entity <singular>] [--dry-run] [--no-format]
  check [--module <m>]                 the seed conventions in one module or every module
  --project <dir>  the app (default: the current folder)   --reference <m>  the module to read the reference seed from
exit 0 ok, 1 a check failed or a write was refused, 2 wrong usage`;

export class Refusal extends Error {}

export function parseArgs(argv) {
  const opt = { command: null, module: null, rows: null, project: '.', reference: null, table: null, userColumn: null, entity: null, replace: false, dryRun: false, format: true, help: false };
  const values = { '--module': 'module', '--rows': 'rows', '--project': 'project', '--reference': 'reference', '--table': 'table', '--user-column': 'userColumn', '--entity': 'entity' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opt.help = true;
    else if (a === '--replace') opt.replace = true;
    else if (a === '--dry-run') opt.dryRun = true;
    else if (a === '--no-format') opt.format = false;
    else if (values[a]) {
      const value = argv[++i];
      if (value === undefined || value === '') throw new UsageError(`${a} needs a value`);
      opt[values[a]] = value;
    } else if (a.startsWith('-')) throw new UsageError(`unknown option ${JSON.stringify(a)}`);
    else if (!opt.command) opt.command = a;
    else throw new UsageError(`unexpected argument ${JSON.stringify(a)}`);
  }
  if (opt.help) return opt;
  if (!['inspect', 'write', 'check'].includes(opt.command)) throw new UsageError(opt.command ? `unknown command ${opt.command}` : 'a command is needed');
  if (opt.command !== 'check' && !opt.module) throw new UsageError(`${opt.command} needs --module <m>`);
  if (opt.module && !WORD_RE.test(opt.module)) throw new UsageError('--module is a module folder name: lower-case letters and digits');
  if (opt.command === 'write' && !opt.rows) throw new UsageError('write needs --rows <file> (inspect prints a skeleton)');
  if (opt.entity && !WORD_RE.test(opt.entity)) throw new UsageError('--entity is one word of lower-case letters and digits');
  return opt;
}

function closing(text, open) {
  let depth = 0;
  let quote = null;
  for (let i = open; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c) && --depth === 0) return i;
  }
  return -1;
}

function splitTop(body) {
  const parts = [];
  let depth = 0;
  let quote = null;
  let last = 0;
  for (let i = 0; i < body.length; i++) {
    const c = body[i];
    if (quote) {
      if (c === '\\') i++;
      else if (c === quote) quote = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') quote = c;
    else if ('([{'.includes(c)) depth++;
    else if (')]}'.includes(c)) depth--;
    else if (c === ',' && depth === 0) {
      parts.push(body.slice(last, i));
      last = i + 1;
    }
  }
  parts.push(body.slice(last));
  return parts.map((p) => p.trim()).filter(Boolean);
}

const TS = { text: 'string', varchar: 'string', char: 'string', uuid: 'string', citext: 'string', integer: 'number', smallint: 'number', serial: 'number', real: 'number', doublePrecision: 'number', bigint: 'number', numeric: 'string', decimal: 'string', boolean: 'boolean', timestamp: 'string', date: 'string', jsonb: 'unknown', json: 'unknown' };

export function parseTables(text) {
  const tables = [];
  for (const m of text.matchAll(/export const (\w+)\s*=\s*\w+\.table\(\s*'(\w+)'\s*,\s*\{/g)) {
    const open = m.index + m[0].length - 1;
    const close = closing(text, open);
    if (close < 0) continue;
    const columns = splitTop(text.slice(open + 1, close)).map((part) => {
      const c = part.match(/^(\w+)\s*:\s*(\w+)\(\s*'(\w+)'/);
      if (!c) return null;
      return { prop: c[1], type: c[2], sql: c[3], notNull: /\.notNull\(\)/.test(part) || /\.primaryKey\(\)/.test(part), hasDefault: /\.(default|defaultNow|\$default|\$defaultFn|defaultRandom)\(/.test(part) };
    }).filter(Boolean);
    tables.push({ name: m[1], sqlName: m[2], columns });
  }
  return tables;
}

export function readReferenceSeed(text) {
  const problems = [];
  const header = text.match(/^\/\*[\s\S]*?\*\/\n/);
  const iface = text.match(/^interface (\w+) \{\n([\s\S]*?)\n\}\n/m);
  const array = demoArray(text);
  const mapping = text.match(/const rows = (DEMO_\w+)\.map\(\((\w+), index\) => \(\{\n([\s\S]*?)\n(\s*)\}\)\)/);
  const identity = text.match(/^import \{([^}]*\bDEMO_ORGS\b[^}]*)\} from '([^']+)'/m);
  const loop = text.match(/\[(DEMO_ORGS\.\w+(?:,\s*DEMO_ORGS\.\w+)*)\]\.map\(/);
  const table = text.match(/\.insert\((\w+)\)/);
  const helper = array && array.body.match(/author:\s*(\w+)\(DEMO_ORGS\.\w+,\s*'\w+'\)/);
  const need = { header, 'interface Demo...': iface, 'export const DEMO_... = Object.freeze([...])': array, 'const rows = DEMO_....map((row, index) => ({ ... }))': mapping, "import { DEMO_ORGS, ... } from '<demo identity>'": identity, '[DEMO_ORGS.a, ...].map(': loop, '.insert(<table>)': table };
  for (const [what, hit] of Object.entries(need)) if (!hit) problems.push(what);
  for (const anchor of ['defineSeeds(', '.tx(', 'onConflictDoNothing(', 'ids.uuid()', 'clock.now()']) if (!text.includes(anchor)) problems.push(anchor);
  if (problems.length) return { problems };
  const roles = {};
  const values = [];
  for (const line of mapping[3].split('\n')) {
    const m = line.match(/^\s*(\w+):\s*(.+?),?\s*$/);
    if (!m) continue;
    const [, key, expr] = m;
    if (/\bids\./.test(expr)) roles.id = { key, expr };
    else if (expr === `${mapping[2]}.orgId`) roles.org = { key };
    else if (expr === `${mapping[2]}.author`) roles.user = { key };
    else if (/new Date\(/.test(expr)) roles.time = { key, expr };
    else values.push(key);
  }
  return {
    problems,
    header: header[0],
    iface: { name: iface[1], start: iface.index, end: iface.index + iface[0].length },
    array,
    mapping: { name: mapping[1], variable: mapping[2], start: mapping.index, end: mapping.index + mapping[0].length, indent: mapping[4] },
    roles,
    identityPath: identity[2],
    orgsLoop: loop[1].split(',').map((s) => s.trim().replace('DEMO_ORGS.', '')),
    table: table[1],
    helper: helper ? helper[1] : null
  };
}

const FIELD_LINE_END = /[\n\r\u2028\u2029]/;
const FIELD_SPACE = /\s/;
const FIELD_WORD = /\w/;

function fieldEntries(text, optionalAllowed) {
  const fields = [];
  let at = 0;
  while (at < text.length) {
    while (at < text.length && FIELD_SPACE.test(text[at])) at += 1;
    if (at >= text.length) break;
    if (FIELD_WORD.test(text[at])) {
      const start = at;
      while (at < text.length && FIELD_WORD.test(text[at])) at += 1;
      const name = text.slice(start, at);
      let optional;
      let separated = false;
      if (optionalAllowed) {
        if (text[at] === '?') {
          optional = '?';
          at += 1;
        }
      } else {
        while (at < text.length && FIELD_SPACE.test(text[at])) {
          if (FIELD_LINE_END.test(text[at])) separated = true;
          at += 1;
        }
      }
      if (text[at] === ':') {
        fields.push([name, optional]);
        at += 1;
      } else if (separated) {
        continue;
      }
    }
    while (at < text.length && !FIELD_LINE_END.test(text[at])) at += 1;
    at += 1;
  }
  return fields;
}

export function readIdentity(file) {
  if (!isFile(file)) return { orgs: [], roles: {} };
  const text = read(file);
  const block = text.match(/export const DEMO_ORGS\s*=\s*\{([\s\S]*?)\}/);
  const orgs = block ? fieldEntries(block[1], false).map(([name]) => name) : [];
  const roles = {};
  for (const m of text.matchAll(/DEMO_ORGS\.(\w+)\s*,\s*'([a-z]+)'/g)) (roles[m[1]] ||= new Set()).add(m[2]);
  return { orgs, roles };
}

const USER_SQL = /^(author|owner|user|creator|created_by|assignee)(_id)?$/;

export function columnRoles(table, userColumn) {
  const org = table.columns.find((c) => c.sql === 'org_id');
  const id = table.columns.find((c) => c.prop === 'id' && c.type === 'uuid');
  const user = userColumn ? table.columns.find((c) => c.prop === userColumn) : table.columns.find((c) => USER_SQL.test(c.sql));
  if (userColumn && !user) throw new Refusal(`--user-column ${userColumn} is not a column of ${table.name}`);
  const time = table.columns.filter((c) => c.type === 'timestamp' && c.notNull && c !== org);
  const taken = new Set([org, id, user, ...time].filter(Boolean));
  const values = table.columns.filter((c) => !taken.has(c));
  return { org, id, user, time, values, required: values.filter((c) => c.notNull && !c.hasDefault) };
}

const quote = (s) => `'${String(s).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n')}'`;

export function readRows(file) {
  let data;
  try { data = JSON.parse(read(file)); } catch (error) { throw new Refusal(`--rows ${file}: ${error.message}`); }
  const rows = Array.isArray(data) ? data : data && Array.isArray(data.rows) ? data.rows : null;
  if (!rows || !rows.length) throw new Refusal(`--rows ${file} holds no rows: give { "rows": [ { "org", "author", "lang", "values" } ] }`);
  return rows;
}

export function validateRows(rows, { roles, identity, loop, extendFields = null }) {
  const problems = [];
  const known = new Map(roles.values.map((c) => [c.prop, c]));
  const langs = new Set();
  const orgsUsed = new Set();
  rows.forEach((row, i) => {
    const at = `row ${i + 1}`;
    if (!row || typeof row !== 'object') return problems.push(`${at} is not an object`);
    if (!identity.orgs.includes(row.org)) problems.push(`${at}: org ${JSON.stringify(row.org)} is not one of ${identity.orgs.join(', ')}`);
    else orgsUsed.add(row.org);
    if (!['pl', 'en'].includes(row.lang)) problems.push(`${at}: lang is pl or en`);
    else langs.add(row.lang);
    if (roles.user) {
      const inOrg = identity.roles[row.org];
      if (typeof row.author !== 'string') problems.push(`${at}: author is the role of a demo person (${roles.user.prop})`);
      else if (inOrg && !inOrg.has(row.author)) problems.push(`${at}: organisation ${row.org} has no demo ${row.author} (it has ${[...inOrg].join(', ')})`);
    } else if (row.author !== undefined) problems.push(`${at}: the table has no person column for author; pass --user-column`);
    const values = row.values && typeof row.values === 'object' ? row.values : {};
    for (const [key, value] of Object.entries(values)) {
      const column = known.get(key);
      if (!column) { problems.push(`${at}: ${key} is not a value column (${[...known.keys()].join(', ') || 'none'})`); continue; }
      const type = TS[column.type] || 'unknown';
      if (value === null) { if (column.notNull) problems.push(`${at}: ${key} may not be null`); }
      else if (type === 'string' && typeof value !== 'string') problems.push(`${at}: ${key} is a string`);
      else if (type === 'number' && typeof value !== 'number') problems.push(`${at}: ${key} is a number`);
      else if (type === 'boolean' && typeof value !== 'boolean') problems.push(`${at}: ${key} is true or false`);
      if (column.type === 'timestamp' && typeof value === 'string' && Number.isNaN(Date.parse(value))) problems.push(`${at}: ${key} is an ISO 8601 time`);
    }
    for (const column of roles.required) if (!(column.prop in values)) problems.push(`${at}: ${column.prop} is required`);
    if (extendFields) {
      for (const key of Object.keys(values)) if (!extendFields.has(key)) problems.push(`${at}: the existing seed has no field ${key}; rebuild it with --replace`);
      for (const key of extendFields.required) if (!['orgId', 'author'].includes(key) && !(key in values)) problems.push(`${at}: the existing seed needs ${key} in every row`);
    }
  });
  if (!extendFields) {
    if (!langs.has('pl') || !langs.has('en')) problems.push('the demo rows are in Polish and English: give at least one row with "lang": "pl" and one with "lang": "en"');
    for (const org of loop) if (!orgsUsed.has(org)) problems.push(`the seed writes to organisation ${org}: give it at least one row`);
  }
  for (const org of orgsUsed) if (!loop.includes(org)) problems.push(`the seed writes only to ${loop.join(', ')}: organisation ${org} would be skipped`);
  return problems;
}

function entry(row, roles, helper) {
  const parts = [`orgId: DEMO_ORGS.${row.org}`];
  if (roles.user) parts.push(`author: ${helper}(DEMO_ORGS.${row.org}, ${quote(row.author)})`);
  for (const [key, value] of Object.entries(row.values || {})) parts.push(`${key}: ${typeof value === 'string' ? quote(value) : JSON.stringify(value)}`);
  return `{ ${parts.join(', ')} }`;
}

function tsField(column, rows) {
  const everywhere = rows.every((r) => r.values && column.prop in r.values);
  const nullable = rows.some((r) => r.values && r.values[column.prop] === null);
  const type = `${TS[column.type] || 'unknown'}${nullable ? ' | null' : ''}`;
  return `  ${column.prop}${everywhere ? '' : '?'}: ${type}`;
}

function mappingLines(ref, roles, used, variable) {
  const lines = [];
  if (roles.id && ref.roles.id) lines.push(`${roles.id.prop}: ${ref.roles.id.expr}`);
  if (roles.org) lines.push(`${roles.org.prop}: ${variable}.orgId`);
  for (const column of used) {
    if (column.type === 'timestamp') lines.push(`${column.prop}: ${variable}.${column.prop} == null ? ${variable}.${column.prop} : new Date(${variable}.${column.prop})`);
    else lines.push(`${column.prop}: ${variable}.${column.prop}`);
  }
  if (roles.user && ref.roles.user) lines.push(`${roles.user.prop}: ${variable}.author`);
  if (ref.roles.time) for (const column of roles.time) lines.push(`${column.prop}: ${ref.roles.time.expr}`);
  return lines;
}

function header(module, table, rows, loop) {
  return `/*
 * seed.ts: the seeds of the ${module} module, registered through \`defineModule({ seeds })\` and run by the kit's runSeeds.
 * - minimal: the module needs no rows to run, so it writes nothing.
 * - demo: ${rows} rows of \`${table}\` in Polish and English for the demo organisations ${loop.join(' and ')}, each written by a
 *   demo person of that organisation through \`db.tx(orgId, fn)\`, so row-level security holds while seeding.
 * Ids and times are fixed: the ids come from the seed context, the times count up from the seed clock. A row that is
 * already there is left as it is, so seeding twice changes nothing; new rows are appended, so the ids do not move.
 */
`;
}

export function buildSeed({ refText, ref, module, entity, refModule, refEntity, table, roles, rows, identityOrder }) {
  const rename = renamer([[refModule, module], [refEntity, entity]]);
  const sorted = [...rows].sort((a, b) => identityOrder.indexOf(a.org) - identityOrder.indexOf(b.org));
  const used = roles.values.filter((c) => sorted.some((r) => r.values && c.prop in r.values));
  const ifaceName = rename(ref.iface.name) === ref.iface.name ? `Demo${forms(entity).pascal}` : rename(ref.iface.name);
  const fields = ['  orgId: string', ...(roles.user ? ['  author: string'] : []), ...used.map((c) => tsField(c, sorted))];
  const variable = forms(entity).camel;
  const helper = ref.helper || 'authorIn';
  const mapLines = mappingLines(ref, roles, used, variable).map((l) => `${ref.mapping.indent}  ${l}`).join(',\n');
  const arrayName = rename(ref.array.name);
  const tableRenamed = rename(ref.table);
  const fromRef = (start, end) => {
    let part = rename(refText.slice(start, end));
    if (tableRenamed !== table.name) part = part.replace(new RegExp(`\\b${tableRenamed}\\b`, 'g'), table.name);
    if (!roles.user && ref.helper) part = part.replace(new RegExp(`\\nconst ${ref.helper} = [\\s\\S]*?\\n\\}\\n`), '\n');
    return part;
  };
  return [
    header(module, table.sqlName, sorted.length, ref.orgsLoop),
    fromRef(ref.header.length, ref.iface.start),
    `interface ${ifaceName} {\n${fields.join('\n')}\n}\n`,
    fromRef(ref.iface.end, ref.array.start),
    `export const ${arrayName}: readonly ${ifaceName}[] = Object.freeze([\n  ${sorted.map((r) => entry(r, roles, helper)).join(',\n  ')}\n])`,
    fromRef(ref.array.close + 2, ref.mapping.start),
    `const rows = ${arrayName}.map((${variable}, index) => ({\n${mapLines}\n${ref.mapping.indent}}))`,
    fromRef(ref.mapping.end)
  ].join('');
}

export function extendSeed(text, rows, roles, helper) {
  const array = demoArray(text);
  if (!array) throw new Refusal('the existing seed.ts has no DEMO_ array to extend; rebuild it with --replace');
  const before = text.slice(0, array.close).trimEnd();
  const sep = before.endsWith('[') ? '' : ',';
  return `${before}${sep}\n  ${rows.map((r) => entry(r, roles, helper)).join(',\n  ')}\n${text.slice(array.close)}`;
}

function context(root, opt) {
  const ref = findReference(root, opt.reference);
  const refSeedFile = path.join(ref.dir, 'seed.ts');
  if (!isFile(refSeedFile)) throw new Refusal(`the reference module ${ref.name} has no seed.ts to read the seed shape from`);
  const refText = read(refSeedFile);
  const parsed = readReferenceSeed(refText);
  const moduleDir = path.join(root, MODULES_DIR, opt.module);
  if (!isDir(moduleDir)) throw new Refusal(`src/modules/${opt.module} does not exist`);
  const schemaFile = path.join(moduleDir, 'schema.ts');
  if (!isFile(schemaFile)) throw new Refusal(`src/modules/${opt.module} has no schema.ts`);
  const tables = parseTables(read(schemaFile)).filter((t) => t.columns.some((c) => c.sql === 'org_id'));
  if (!tables.length) throw new Refusal(`src/modules/${opt.module}/schema.ts has no tenant table (a table with org_id)`);
  const table = opt.table ? tables.find((t) => t.name === opt.table) : tables.length === 1 ? tables[0] : null;
  if (!table) throw new Refusal(opt.table ? `--table ${opt.table} is not a tenant table of ${opt.module} (${tables.map((t) => t.name).join(', ')})` : `${opt.module} has more than one tenant table: pass --table (${tables.map((t) => t.name).join(', ')})`);
  const identity = parsed.problems.length ? { orgs: [], roles: {} } : readIdentity(path.resolve(ref.dir, parsed.identityPath));
  return { ref, refSeedFile, refText, parsed, moduleDir, table, tables, identity, roles: columnRoles(table, opt.userColumn) };
}

function cmdInspect(root, opt) {
  const c = context(root, opt);
  const r = (p) => path.relative(root, p).split(path.sep).join('/');
  const out = [`reference seed: ${r(c.refSeedFile)}`];
  out.push(c.parsed.problems.length ? `  drift: the reference seed no longer has ${c.parsed.problems.join('; ')}; write the seed by reading it, not with write` : '  ok anchors: header, Demo interface, DEMO_ array, row mapping, demo identity import, organisations loop, insert, defineSeeds, tx, onConflictDoNothing, ids.uuid(), clock.now()');
  if (!c.parsed.problems.length) out.push(`demo identity: ${c.parsed.identityPath} (organisations ${c.identity.orgs.map((o) => `${o}: ${[...(c.identity.roles[o] || [])].join('/')}`).join('; ')}); the seed writes to ${c.parsed.orgsLoop.join(', ')}`);
  out.push(`table: ${c.table.name} (${c.table.sqlName}) of src/modules/${opt.module}/schema.ts`);
  const role = (col) => (col === c.roles.org ? 'organisation' : col === c.roles.id ? 'id (from the seed context)' : col === c.roles.user ? 'person (author)' : c.roles.time.includes(col) ? 'time (seed clock)' : c.roles.required.includes(col) ? 'value, required' : 'value');
  for (const col of c.table.columns) out.push(`  ${col.prop} ${col.type}: ${role(col)}`);
  const seedFile = path.join(c.moduleDir, 'seed.ts');
  const current = isFile(seedFile) ? demoArray(read(seedFile)) : null;
  out.push(isFile(seedFile) ? `current seed: ${r(seedFile)}${current ? ` (${current.name}, ${(current.body.match(/orgId:/g) || []).length} demo rows; write appends)` : ' (no DEMO_ array; write needs --replace)'}` : 'current seed: none (write creates seed.ts)');
  const sample = (org, lang) => ({ org, ...(c.roles.user ? { author: [...(c.identity.roles[org] || ['owner'])][0] } : {}), lang, values: Object.fromEntries(c.roles.values.map((col) => [col.prop, TS[col.type] === 'number' ? 0 : TS[col.type] === 'boolean' ? false : `<${lang} ${col.prop}>`])) });
  const orgs = c.parsed.problems.length ? ['a', 'b'] : c.parsed.orgsLoop;
  out.push('rows file skeleton (replace every <...>, keep both languages and every organisation):');
  out.push(JSON.stringify({ rows: orgs.flatMap((o) => [sample(o, 'pl'), sample(o, 'en')]) }, null, 2));
  return { text: out.join('\n'), code: c.parsed.problems.length ? 1 : 0 };
}

function cmdWrite(root, opt) {
  const c = context(root, opt);
  if (c.parsed.problems.length) throw new Refusal(`the reference seed ${path.relative(root, c.refSeedFile)} no longer has ${c.parsed.problems.join('; ')}: write the seed by reading it`);
  const rows = readRows(path.resolve(opt.rows));
  const seedFile = path.join(c.moduleDir, 'seed.ts');
  const testFile = path.join(c.moduleDir, 'seed.test.ts');
  const existing = isFile(seedFile) ? read(seedFile) : null;
  const extend = existing !== null && !opt.replace;
  let extendFields = null;
  let loop = c.parsed.orgsLoop;
  if (extend) {
    const iface = existing.match(/^interface \w+ \{\n([\s\S]*?)\n\}/m);
    if (!iface || !demoArray(existing)) throw new Refusal(`src/modules/${opt.module}/seed.ts has no Demo interface and DEMO_ array to extend: pass --replace to rebuild it from the reference`);
    const fields = fieldEntries(iface[1], true);
    extendFields = new Set(fields.map(([name]) => name));
    extendFields.required = fields.filter(([, optional]) => !optional).map(([name]) => name);
    const own = existing.match(/\[(DEMO_ORGS\.\w+(?:,\s*DEMO_ORGS\.\w+)*)\]\.map\(/);
    if (own) loop = own[1].split(',').map((s) => s.trim().replace('DEMO_ORGS.', ''));
  }
  const problems = validateRows(rows, { roles: c.roles, identity: c.identity, loop, extendFields });
  if (problems.length) throw new Refusal(`the rows were not written:\n  ${problems.join('\n  ')}`);
  const entity = opt.entity || (opt.module === c.ref.name ? c.ref.entity : singular(opt.module));
  const text = extend
    ? extendSeed(existing, rows, c.roles, c.parsed.helper || 'authorIn')
    : buildSeed({ refText: c.refText, ref: c.parsed, module: opt.module, entity, refModule: c.ref.name, refEntity: c.ref.entity, table: c.table, roles: c.roles, rows, identityOrder: c.identity.orgs });
  const written = [];
  const out = [];
  const rel = (p) => path.relative(root, p).split(path.sep).join('/');
  if (!opt.dryRun) writeFileSync(seedFile, text);
  written.push(rel(seedFile));
  out.push(`${opt.dryRun ? 'would write' : extend ? 'extended' : 'wrote'} ${rel(seedFile)}: ${rows.length} demo row(s) ${extend ? 'appended' : `from ${rel(c.refSeedFile)}`}`);
  let stale = [];
  if (!isFile(testFile)) {
    const refTest = path.join(c.ref.dir, 'seed.test.ts');
    if (isFile(refTest)) {
      const rename = renamer([[c.ref.name, opt.module], [c.ref.entity, entity]]);
      let derived = dropLinesNaming(rename(read(refTest)), demoStrings(c.refText).map(rename)).text;
      const tableRenamed = rename(c.parsed.table);
      if (tableRenamed !== c.table.name) derived = derived.replace(new RegExp(`\\b${tableRenamed}\\b`, 'g'), c.table.name);
      const props = new Set(c.table.columns.map((col) => col.prop));
      const unknown = [...new Set([...derived.matchAll(new RegExp(`\\b${c.table.name}\\.(\\w+)`, 'g'))].map((m) => m[1]).filter((p) => !props.has(p)))];
      if (!opt.dryRun) { mkdirSync(path.dirname(testFile), { recursive: true }); writeFileSync(testFile, derived); }
      written.push(rel(testFile));
      out.push(`${opt.dryRun ? 'would derive' : 'derived'} ${rel(testFile)} from ${rel(refTest)}`);
      if (unknown.length) out.push(`  it reads ${unknown.join(', ')}, which ${c.table.name} does not have: change those lines`);
    }
  } else if (existing) {
    const gone = demoStrings(existing).filter((s) => !demoStrings(text).includes(s));
    const testText = read(testFile);
    stale = gone.filter((s) => testText.includes(`'${s}'`) || testText.includes(`"${s}"`));
    if (stale.length) out.push(`${rel(testFile)} still names demo rows that are gone: ${stale.map((s) => JSON.stringify(s)).join(', ')}; change those lines`);
  }
  const index = path.join(c.moduleDir, 'index.ts');
  if (isFile(index) && !registersSeeds(read(index))) out.push(`index.ts does not register the seeds: add import { seeds } from './seed.ts' and pass seeds to defineModule`);
  if (opt.format && !opt.dryRun) {
    const f = formatFiles(root, written);
    if (!f.formatted) out.push(`not formatted: ${f.reason}`);
  }
  out.push(`next: npm test (the seed test), npm run db:reset twice gives the same ids, then: seed.mjs check --module ${opt.module}`);
  return { text: out.join('\n'), code: stale.length ? 1 : 0 };
}

export function registersSeeds(indexText) {
  if (!/from '\.\/seed\.ts'/.test(indexText)) return false;
  const at = indexText.indexOf('defineModule(');
  if (at < 0) return false;
  const end = closing(indexText, at + 'defineModule'.length);
  return end > 0 && /\bseeds\b/.test(indexText.slice(at, end));
}

const NONDETERMINISTIC = [[/Math\.random\(/, 'Math.random()'], [/Date\.now\(/, 'Date.now()'], [/new Date\(\s*\)/, 'new Date() without an argument'], [/randomUUID\(/, 'randomUUID()'], [/getRandomValues\(/, 'crypto.getRandomValues()']];

export function checkSeed(moduleDir) {
  const out = [];
  const add = (rule, status, detail = '') => out.push({ rule, status, detail });
  const file = path.join(moduleDir, 'seed.ts');
  if (!isFile(file)) { add('seed.ts', 'fail', 'missing: write it with seed.mjs write'); return out; }
  const code = read(file).replace(/\/\*[\s\S]*?\*\//g, '');
  add('defineSeeds', /defineSeeds\(/.test(code) && /export const seeds\b/.test(code) ? 'ok' : 'fail', 'export const seeds = defineSeeds({ minimal, demo })');
  const call = code.slice(code.indexOf('defineSeeds('));
  add('minimal and demo', /\bminimal\b/.test(call) && /\bdemo\b/.test(call) ? 'ok' : 'fail', 'both levels are registered');
  const index = path.join(moduleDir, 'index.ts');
  add('registered', isFile(index) && registersSeeds(read(index)) ? 'ok' : 'fail', 'index.ts passes seeds to defineModule');
  const random = NONDETERMINISTIC.filter(([re]) => re.test(code)).map(([, what]) => what);
  add('fixed ids and clock', random.length ? 'fail' : 'ok', random.length ? `uses ${random.join(', ')}; take ids and time from the seed context` : '');
  add('no literal ids', /'[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'/i.test(code) ? 'fail' : 'ok', 'ids come from the seed context (ids.uuid() or seedId)');
  add('through tx', /\.system\(/.test(code) ? 'fail' : 'ok', 'seeds write through db.tx(orgId, fn), never system()');
  const inserts = (code.match(/\.insert\(/g) || []).length;
  const skips = (code.match(/\.onConflictDo(Nothing|Update)\(/g) || []).length;
  add('seeding twice changes nothing', inserts > skips ? 'fail' : 'ok', inserts > skips ? 'an insert without onConflictDoNothing()' : '');
  const array = demoArray(code);
  if (array) {
    const orgs = new Set([...array.body.matchAll(/DEMO_ORGS\.(\w+)/g)].map((m) => m[1]));
    add('organisations', orgs.size >= 2 ? 'ok' : 'warn', orgs.size >= 2 ? [...orgs].join(', ') : `demo rows in ${orgs.size} organisation(s); the demo shows two`);
    const text = stringsIn(array.body).join(' ');
    add('Polish and English', /[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(text) ? 'ok' : 'warn', /[ąćęłńóśźż]/i.test(text) ? '' : 'no Polish letters in the demo rows; check both languages are there');
  }
  return out;
}

function cmdCheck(root, opt) {
  const names = opt.module ? [opt.module] : listModules(root);
  if (!names.length) throw new Refusal(`${root} has no modules under src/modules/`);
  const lines = [];
  let failed = 0;
  for (const name of names) {
    const dir = path.join(root, MODULES_DIR, name);
    if (!isDir(dir)) throw new Refusal(`src/modules/${name} does not exist`);
    const rules = checkSeed(dir);
    const bad = rules.filter((r) => r.status !== 'ok');
    const fail = rules.some((r) => r.status === 'fail');
    if (fail) failed++;
    lines.push(`${name}: ${fail ? 'fail' : 'ok'}`);
    for (const b of bad) lines.push(`  ${b.status} ${b.rule}: ${b.detail}`);
  }
  lines.push(`seed check: ${names.length} module(s), ${failed} failed`);
  return { text: lines.join('\n'), code: failed ? 1 : 0 };
}

export function main(argv) {
  let opt;
  try {
    opt = parseArgs(argv);
    if (!opt.help && !isDir(opt.project)) throw new UsageError(`--project ${opt.project} is not a folder`);
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`error: ${error.message}\n${USAGE}`);
    return 2;
  }
  if (opt.help) { console.log(USAGE); return 0; }
  try {
    const root = realpathSync(path.resolve(opt.project));
    const r = opt.command === 'inspect' ? cmdInspect(root, opt) : opt.command === 'write' ? cmdWrite(root, opt) : cmdCheck(root, opt);
    console.log(r.text);
    return r.code;
  } catch (error) {
    if (!(error instanceof Refusal) && !(error instanceof UsageError)) throw error;
    console.error(`error: ${error.message}`);
    return 1;
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
