#!/usr/bin/env node
/*
 * Mechanical half of the slice skill, for an app made from the Skribly app template (architecture 7.1, mechanisms 8,
 * 12, 18 and 25). It carries no copy of the conventions: it reads the project's own reference module (the module
 * with a command slice and a query slice, `notes` in the template) every time it runs.
 * - conventions: names the reference, its slice files, the boundary rules of .dependency-cruiser.cjs, the docs to read
 *   and the ADRs the reference cites, and runs the slice checks below on the reference itself.
 * - module <name>: derives a new module from the reference by renaming it (folder names and text, in every case
 *   form), drops the lines of the derived seed test that name the reference's demo rows, and wires src/app.ts by
 *   copying the reference's import line and adding the new names to every one-line array that lists the reference's.
 * - new <module>/<slice> --kind command|query: derives a slice from the reference slice of that kind under the new
 *   names (tool.ts only with --tool), refuses a method and path another slice of the module already serves, and
 *   wires the module's index.ts by copying the import lines of the sibling slice.
 * - check [<module>[/<slice>]]: the conventions a boundary check cannot see: (input, deps) => result, the handler
 *   authorises before its one tenant transaction and opens it for the organisation it checked, no system(), Hono only
 *   in route.ts, no import of another slice, a command publishes with the transaction's tx, a query never writes, a
 *   tool declares its kind with literal texts, and every module has an index.ts and a seed.ts.
 * Files written are formatted with the project's own Prettier when it is installed. Nothing is written by
 * conventions, check or --dry-run, and nothing outside src/ of the project.
 * Usage: node slice.mjs conventions|module|new|check [args] [--project <dir>] [--reference <module>]
 *        exit 0 on success, 1 when a check fails or a derivation is refused, 2 on wrong usage
 */
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  MODULES_DIR, SLICE_RE, UsageError, WORD_RE, demoStrings, dropLinesNaming, exists, findReference, formatFiles, isDir,
  isFile, listFiles, listModules, read, readSlices, rel, renamer, singular
} from './app-reference.mjs';

const USAGE = `usage: slice.mjs <command> [args] [--project <dir>] [--reference <module>]
  conventions                          what the reference module shows, checked now
  module <name> [--entity <singular>]  a new module derived from the reference, wired into src/app.ts
  new <module>/<slice> --kind command|query [--tool] [--method <M>] [--path </p>] [--entity <singular>]
                                       a new slice derived from the reference slice of that kind
  check [<module>[/<slice>]]           the slice conventions on one slice, one module or every module
  --dry-run  print what would be written   --no-wire  leave index.ts and app.ts alone   --no-format  skip Prettier
exit 0 ok, 1 a check failed or a derivation was refused, 2 wrong usage`;

export function parseArgs(argv) {
  const opt = { command: null, target: null, project: '.', reference: null, kind: null, entity: null, method: null, path: null, tool: false, dryRun: false, wire: true, format: true, help: false };
  const values = new Set(['--project', '--reference', '--kind', '--entity', '--method', '--path']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opt.help = true;
    else if (a === '--tool') opt.tool = true;
    else if (a === '--dry-run') opt.dryRun = true;
    else if (a === '--no-wire') opt.wire = false;
    else if (a === '--no-format') opt.format = false;
    else if (values.has(a)) {
      const value = argv[++i];
      if (value === undefined || value === '') throw new UsageError(`${a} needs a value`);
      opt[a.slice(2)] = value;
    } else if (a.startsWith('-')) throw new UsageError(`unknown option ${JSON.stringify(a)}`);
    else if (!opt.command) opt.command = a;
    else if (!opt.target) opt.target = a;
    else throw new UsageError(`unexpected argument ${JSON.stringify(a)}`);
  }
  if (opt.help) return opt;
  if (!['conventions', 'module', 'new', 'check'].includes(opt.command)) throw new UsageError(opt.command ? `unknown command ${opt.command}` : 'a command is needed');
  if (opt.kind && !['command', 'query'].includes(opt.kind)) throw new UsageError('--kind is command or query');
  if (opt.method && !/^(GET|POST|PUT|PATCH|DELETE)$/.test(opt.method)) throw new UsageError('--method is GET, POST, PUT, PATCH or DELETE');
  if (opt.path && !/^\/[A-Za-z0-9/:_-]*$/.test(opt.path)) throw new UsageError('--path starts with / and holds letters, digits, :, _, - and /');
  if (opt.command === 'module' && (!opt.target || !WORD_RE.test(opt.target))) throw new UsageError('module needs a name of lower-case letters and digits, one word (it is the URL segment and the Postgres schema)');
  if (opt.entity && !WORD_RE.test(opt.entity)) throw new UsageError('--entity is one word of lower-case letters and digits');
  if (opt.command === 'new') {
    const [m, s, extra] = String(opt.target || '').split('/');
    if (!m || !s || extra !== undefined || !WORD_RE.test(m)) throw new UsageError('new needs <module>/<slice>, for example tasks/complete-task');
    if (!SLICE_RE.test(s)) throw new UsageError('a slice name is kebab-case: verb-noun, for example complete-task or list-open-tasks');
    if (!opt.kind) throw new UsageError('new needs --kind command or --kind query');
  }
  return opt;
}

const stripComments = (text) => text.replace(/\/\*[\s*][\s\S]*?\*\//g, '');
const IMPORT_SPACE = /\s/;
const IMPORT_LINE_END = /[\n\r\u2028\u2029]/;
const isQuote = (char) => char === "'" || char === '"';

const imports = (text) => {
  const found = [];
  let at = 0;
  while (at < text.length) {
    while (at < text.length && IMPORT_SPACE.test(text[at])) at += 1;
    if (at >= text.length) break;
    let keyword = '';
    if (text.startsWith('import', at)) keyword = 'import';
    else if (text.startsWith('export', at)) keyword = 'export';
    if (keyword && at + keyword.length < text.length && IMPORT_SPACE.test(text[at + keyword.length])) {
      at += keyword.length + 1;
      while (at < text.length && !isQuote(text[at])) {
        if (text.startsWith('from', at) && IMPORT_SPACE.test(text[at + 4] ?? '')) {
          let next = at + 4;
          while (next < text.length && IMPORT_SPACE.test(text[next])) next += 1;
          if (isQuote(text[next])) {
            let end = next + 1;
            while (end < text.length && !isQuote(text[end])) end += 1;
            if (end > next + 1 && end < text.length) {
              found.push(text.slice(next + 1, end));
              at = end + 1;
            } else {
              at = end;
            }
            break;
          }
          at = next;
          continue;
        }
        at += 1;
      }
    }
    while (at < text.length && !IMPORT_LINE_END.test(text[at])) at += 1;
    at += 1;
  }
  return found;
};
const isCallSpace = (char) => char !== undefined && /\s/.test(char);

function callArgument(text, from, end) {
  let start = from;
  while (start < end && isCallSpace(text[start])) start += 1;
  if (start === end) return text[end - 1];
  let stop = end;
  while (stop > start && isCallSpace(text[stop - 1])) stop -= 1;
  return text.slice(start, stop);
}

function transactionArgument(text) {
  const prefix = '.db.tx(';
  let at = text.indexOf(prefix);
  while (at >= 0) {
    const from = at + prefix.length;
    const comma = text.indexOf(',', from);
    if (comma < 0) return null;
    if (comma > from) return [text.slice(at, comma + 1), callArgument(text, from, comma)];
    at = text.indexOf(prefix, comma + 1);
  }
  return null;
}

function skipCallSpaces(text, from) {
  let at = from;
  while (at < text.length && isCallSpace(text[at])) at += 1;
  return at;
}

function authorizationArgument(text) {
  const prefix = '.auth.require(';
  let at = text.indexOf(prefix);
  while (at >= 0) {
    const from = at + prefix.length;
    const comma = text.indexOf(',', from);
    if (comma < 0) return null;
    if (comma > from) {
      let p = skipCallSpaces(text, comma + 1);
      if (text[p] === '{') {
        p = skipCallSpaces(text, p + 1);
        if (text.startsWith('orgId', p)) {
          p = skipCallSpaces(text, p + 'orgId'.length);
          if (text[p] === ':') {
            const valueStart = p + 1;
            let end = valueStart;
            while (end < text.length && text[end] !== ',' && text[end] !== '}') end += 1;
            if (end < text.length && end > valueStart) {
              return [text.slice(at, end + 1), callArgument(text, valueStart, end)];
            }
          } else if (text[p] === ',' || text[p] === '}') {
            return [text.slice(at, p + 1), undefined];
          }
        }
      }
    }
    at = text.indexOf(prefix, comma + 1);
  }
  return null;
}

const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();

export function checkSlice(slice) {
  const out = [];
  const add = (rule, ok, detail = '') => out.push({ rule, status: ok === null ? 'warn' : ok ? 'ok' : 'fail', detail });
  const logicName = slice.kind === 'command' ? 'handler.ts' : 'query.ts';
  const testName = slice.kind === 'command' ? 'handler.test.ts' : 'query.test.ts';
  const file = (n) => path.join(slice.dir, n);
  const missing = ['input.ts', logicName, 'route.ts', testName].filter((n) => !isFile(file(n)));
  add('files', !missing.length, missing.length ? `missing ${missing.join(', ')}` : `input.ts, ${logicName}, route.ts, ${testName}`);
  if (!isFile(file(logicName))) return out;
  const logic = stripComments(read(file(logicName)));
  const shape = /export\s+(?:async\s+)?function\s+\w+\s*\(\s*input\s*:[^,()]+,\s*deps\s*:\s*[\w.<>]+\s*\)/.test(logic) || /export\s+const\s+\w+\s*=\s*(?:async\s*)?\(\s*input\s*:[^,()]+,\s*deps\s*:\s*[\w.<>]+\s*\)\s*(?::[^=]+)?=>/.test(logic);
  add('(input, deps) => result', shape, shape ? '' : `${logicName} exports no function (input, deps)`);
  const req = logic.search(/\.auth\.require\(/);
  const tx = logic.search(/\.db\.tx\(/);
  add('authorises first', req >= 0 && (tx < 0 || req < tx), req < 0 ? 'no deps.auth.require(scope, { orgId })' : tx >= 0 && tx < req ? 'deps.db.tx opens before deps.auth.require' : '');
  const reqOrg = authorizationArgument(logic);
  const txOrg = transactionArgument(logic);
  if (req >= 0) {
    const checked = reqOrg ? squash(reqOrg[1] || 'orgId') : null;
    if (!checked) add('organisation', false, 'deps.auth.require names no orgId (ADR 0038 of core)');
    else if (txOrg) add('organisation', squash(txOrg[1]) === checked, squash(txOrg[1]) === checked ? `checked and opened for ${checked}` : `checked ${checked}, transaction opened for ${squash(txOrg[1])}`);
    else add('organisation', true, `checked for ${checked}; no transaction`);
  }
  const sliceFiles = listFiles(slice.dir).filter((n) => n.endsWith('.ts'));
  const texts = Object.fromEntries(sliceFiles.map((n) => [n, read(file(n))]));
  const system = sliceFiles.filter((n) => !n.endsWith('.test.ts') && /\.db\.system\(/.test(stripComments(texts[n])));
  add('no system()', !system.length, system.length ? `${system.join(', ')} call deps.db.system` : '');
  const hono = sliceFiles.filter((n) => n !== 'route.ts' && imports(texts[n]).some((s) => s === 'hono' || s.startsWith('hono/') || s.startsWith('@hono/')));
  add('Hono only in route.ts', !hono.length, hono.length ? `${hono.join(', ')} import Hono` : '');
  const cross = sliceFiles.flatMap((n) => imports(texts[n]).filter((s) => /^\.\.\/(?!\.\.)[^/]+\//.test(s) || (/\/slices\//.test(s) && !s.includes(`/slices/${slice.name}/`))).map((s) => `${n} -> ${s}`));
  add('no other slice', !cross.length, cross.join('; '));
  if (isFile(file('route.ts'))) {
    const route = stripComments(texts['route.ts']);
    add('route only parses', !/\.db\.(tx|system)\(/.test(route), /\.db\./.test(route) ? 'route.ts reaches the database' : '');
  }
  if (slice.kind === 'command') {
    const publish = logic.match(/\.events\.publish\(\s*(\w+)/);
    if (!publish) add('outbox', null, 'publishes no event');
    else {
      const txVar = logic.match(/\.db\.tx\([^,]+,\s*async\s*\(\s*(\w+)/);
      const ok = Boolean(txVar) && publish[1] === txVar[1] && logic.search(/\.events\.publish\(/) > tx;
      add('outbox', ok, ok ? `publish(${publish[1]}, ...) inside the transaction` : 'deps.events.publish is not given the transaction of deps.db.tx');
    }
  } else {
    const writes = logic.match(/\.(insert|update|delete)\(/);
    add('query never writes', !writes, writes ? `query.ts calls .${writes[1]}(` : '');
  }
  if (isFile(file('tool.ts'))) {
    const tool = stripComments(texts['tool.ts']);
    const kind = tool.match(/kind:\s*'(read|write)'/);
    const literal = /description:\s*'[^']*'/.test(tool) && /name:\s*'[^']*'/.test(tool);
    const problems = [];
    if (!/defineTool\(/.test(tool)) problems.push('no defineTool(');
    if (!kind) problems.push("no kind: 'read' or 'write'");
    else if (slice.kind === 'query' && kind[1] === 'write') problems.push('a query tool is a read tool');
    if (!literal) problems.push('name and description are not string literals');
    add('tool.ts', !problems.length, problems.join('; ') || `kind ${kind[1]}`);
  }
  return out;
}

export function checkModule(root, name, onlySlice = null) {
  const dir = path.join(root, MODULES_DIR, name);
  const results = [];
  const moduleRules = [];
  if (!isFile(path.join(dir, 'index.ts'))) moduleRules.push({ rule: 'index.ts', status: 'fail', detail: 'the module has no index.ts, its only public surface' });
  if (!isFile(path.join(dir, 'seed.ts'))) moduleRules.push({ rule: 'seed.ts', status: 'fail', detail: 'the module has no seed.ts (the seed skill writes one)' });
  const index = isFile(path.join(dir, 'index.ts')) ? read(path.join(dir, 'index.ts')) : '';
  for (const slice of readSlices(dir)) {
    if (onlySlice && slice.name !== onlySlice) continue;
    const rules = checkSlice(slice);
    if (index && !index.includes(`./slices/${slice.name}/`)) rules.push({ rule: 'wired', status: 'warn', detail: `index.ts does not import slices/${slice.name}` });
    results.push({ slice: `${name}/${slice.name}`, kind: slice.kind, rules });
  }
  if (onlySlice && !results.length) throw new UsageError(`src/modules/${name}/slices/${onlySlice} is not a command or query slice`);
  return { module: name, rules: moduleRules, slices: results };
}

function formatCheck(reports) {
  const lines = [];
  for (const r of reports) {
    for (const m of r.rules) lines.push(`${r.module}: ${m.status} ${m.rule}: ${m.detail}`);
    for (const s of r.slices) {
      const bad = s.rules.filter((x) => x.status !== 'ok');
      lines.push(`${s.slice} (${s.kind}): ${bad.some((x) => x.status === 'fail') ? 'fail' : 'ok'}`);
      for (const b of bad) lines.push(`  ${b.status} ${b.rule}: ${b.detail}`);
    }
  }
  const failed = reports.reduce((n, r) => n + r.rules.filter((x) => x.status === 'fail').length + r.slices.filter((s) => s.rules.some((x) => x.status === 'fail')).length, 0);
  const slices = reports.reduce((n, r) => n + r.slices.length, 0);
  lines.push(`slice check: ${slices} slices, ${failed} failed`);
  return { text: lines.join('\n'), failed };
}

const DOCS = ['src/modules/README.md', '.dependency-cruiser.cjs', 'src/adapters/README.md', 'node_modules/@skribly/core/README.md'];
const KIT = ['app', 'http', 'db', 'events', 'mcp', 'seed', 'testing'].map((p) => `node_modules/@skribly/core/src/server/${p}/index.ts`);

export function conventions(root, ref) {
  const lines = [`reference module: src/modules/${ref.name} (entity ${ref.entity}; command slice ${ref.command.name}, query slice ${ref.query.name})`];
  for (const s of [ref.command, ref.query]) lines.push(`${s.kind} slice files: ${listFiles(s.dir).join(', ')}`);
  lines.push(`module files: ${listFiles(ref.dir).filter((f) => !f.startsWith('slices/')).join(', ')}`);
  lines.push('checked in the reference now:');
  for (const s of [ref.command, ref.query]) for (const r of checkSlice(s)) lines.push(`  ${r.status} ${s.name}: ${r.rule}${r.detail ? ` (${r.detail})` : ''}`);
  const seed = path.join(ref.dir, 'seed.ts');
  if (isFile(seed)) lines.push(`  ${/defineSeeds\(/.test(read(seed)) ? 'ok' : 'fail'} seed.ts: defineSeeds({ minimal, demo })`);
  const cruiser = path.join(root, '.dependency-cruiser.cjs');
  if (isFile(cruiser)) lines.push(`boundary rules (.dependency-cruiser.cjs): ${[...read(cruiser).matchAll(/name:\s*'([\w-]+)'/g)].map((m) => m[1]).join(', ')}`);
  else lines.push('boundary rules: no .dependency-cruiser.cjs in this project');
  const pkg = isFile(path.join(root, 'package.json')) ? JSON.parse(read(path.join(root, 'package.json'))) : {};
  const scripts = Object.keys(pkg.scripts || {}).filter((s) => ['lint:boundaries', 'typecheck', 'test', 'contracts', 'db:generate', 'format'].includes(s));
  lines.push(`scripts to run: ${scripts.map((s) => `npm run ${s}`).join(', ') || 'none found'}`);
  const howto = isDir(path.join(root, '.docs', 'how-to')) ? listFiles(path.join(root, '.docs', 'how-to')).map((f) => `.docs/how-to/${f}`) : [];
  const docs = [`src/modules/${ref.name}/README.md`, ...DOCS, ...howto, ...KIT].filter((p) => exists(path.join(root, p)));
  lines.push(`read before writing: ${docs.join(', ')}`);
  const cited = new Map();
  for (const f of listFiles(ref.dir)) for (const m of read(path.join(ref.dir, f)).matchAll(/ADR (\d{4})/g)) cited.set(m[1], (cited.get(m[1]) || 0) + 1);
  const localAdr = isDir(path.join(root, '.docs', 'adr')) ? listFiles(path.join(root, '.docs', 'adr')) : [];
  const corePkg = path.join(root, 'node_modules', '@skribly', 'core', 'package.json');
  const coreRepo = isFile(corePkg) ? (JSON.parse(read(corePkg)).repository?.url || 'the core repository') : 'the core repository';
  const adrs = [...cited.keys()].sort().map((n) => {
    const local = localAdr.find((f) => f.startsWith(`${n}-`));
    return local ? `${n} (.docs/adr/${local})` : `${n} (core: ${coreRepo}, .docs/adr/${n}-*.md)`;
  });
  lines.push(`ADRs the reference cites: ${adrs.join(', ') || 'none'}`);
  lines.push('swap a dependency: reference/swap-a-dependency.md of this skill (branch by abstraction, mechanism 18)');
  return lines.join('\n');
}

function writeAll(root, files, dryRun) {
  for (const f of files) {
    if (dryRun) continue;
    mkdirSync(path.dirname(path.join(root, f.path)), { recursive: true });
    writeFileSync(path.join(root, f.path), f.text);
  }
}

const importLines = (text, test) => text.split('\n').filter((l) => /^import\s/.test(l) && test(l));
const namesOf = (line) => (line.match(/\{([^}]*)\}/)?.[1] || '').split(',').map((s) => s.replace(/^\s*type\s+/, '').trim()).filter(Boolean);

export function addToArrays(text, ids, rename) {
  const added = [];
  const next = text.replace(/\[([^[\]\n]*)\]/g, (whole, inner) => {
    const items = inner.split(',').map((s) => s.trim()).filter(Boolean);
    const hits = items.filter((i) => ids.includes(i));
    if (!hits.length) return whole;
    const extra = hits.map(rename).filter((n) => !items.includes(n));
    if (!extra.length) return whole;
    added.push(...extra);
    const bare = (s) => s.replace(/^['"]|['"]$/g, '');
    const sorted = items.every((item, i) => i === 0 || bare(items[i - 1]) <= bare(item));
    const all = [...items, ...extra];
    return `[${(sorted ? all.sort((a, b) => (bare(a) < bare(b) ? -1 : bare(a) > bare(b) ? 1 : 0)) : all).join(', ')}]`;
  });
  return { text: next, added };
}

export function wireImports(text, lines, rename) {
  let out = text;
  const added = [];
  for (const line of lines) {
    const copy = rename(line);
    if (copy === line || out.includes(copy)) continue;
    out = out.replace(line, `${line}\n${copy}`);
    added.push(copy);
  }
  return { text: out, added };
}

export function wireApp(root, ref, name, rename) {
  const src = path.join(root, 'src');
  const changes = [];
  const files = isDir(src) ? listFiles(src).filter((f) => !f.includes('/') && /\.(ts|mts)$/.test(f)) : [];
  for (const f of files) {
    const text = read(path.join(src, f));
    const lines = importLines(text, (l) => l.includes(`/modules/${ref.name}/index`));
    const ids = [...lines.flatMap(namesOf), `'${ref.name}'`];
    const a = wireImports(text, lines, rename);
    const b = addToArrays(a.text, ids, rename);
    const added = [...a.added, ...b.added.map((n) => `array entry ${n}`)];
    if (added.length) changes.push({ file: `src/${f}`, text: b.text, added });
  }
  const note = changes.some((c) => c.file === 'src/app.ts') ? null : `src/app.ts was not changed (it does not import modules/${ref.name}/index.ts): mount ${name} in the composition root by hand`;
  return { changes, note };
}

function outsideMentions(root, ref, skip) {
  const hits = [];
  for (const top of ['src', 'app', 'scripts', 'test', 'e2e']) {
    const dir = path.join(root, top);
    if (!isDir(dir)) continue;
    for (const f of listFiles(dir)) {
      const p = `${top}/${f}`;
      if (p.startsWith(`${MODULES_DIR.split(path.sep).join('/')}/`) || skip.includes(p) || !/\.(ts|tsx|mjs|js)$/.test(p)) continue;
      if (read(path.join(dir, f)).includes(`modules/${ref.name}/`)) hits.push(p);
    }
  }
  return hits;
}

export function deriveModule(root, ref, name, entity) {
  const rename = renamer([[ref.name, name], [ref.entity, entity]]);
  const demo = isFile(path.join(ref.dir, 'seed.ts')) ? demoStrings(read(path.join(ref.dir, 'seed.ts'))) : [];
  const dropped = [];
  const files = listFiles(ref.dir).map((f) => {
    let text = rename(read(path.join(ref.dir, f)));
    if (f === 'seed.test.ts') {
      const r = dropLinesNaming(text, demo.map(rename));
      text = r.text;
      dropped.push(...r.dropped);
    }
    return { path: `${MODULES_DIR.split(path.sep).join('/')}/${name}/${rename(f)}`, text };
  });
  return { files, rename, dropped };
}

function cmdModule(root, opt) {
  const name = opt.target;
  if (!name || !WORD_RE.test(name)) throw new UsageError('module needs a name of lower-case letters and digits, one word (it is the URL segment and the Postgres schema)');
  const entity = opt.entity || singular(name);
  if (!WORD_RE.test(entity)) throw new UsageError('--entity is one word of lower-case letters and digits');
  if (exists(path.join(root, MODULES_DIR, name))) throw new UsageError(`src/modules/${name} exists: add a slice to it with \`new ${name}/<slice>\``);
  const ref = findReference(root, opt.reference);
  const { files, rename, dropped } = deriveModule(root, ref, name, entity);
  writeAll(root, files, opt.dryRun);
  const out = [`${opt.dryRun ? 'would derive' : 'derived'} src/modules/${name} from src/modules/${ref.name} (${ref.name} -> ${name}, ${ref.entity} -> ${entity}):`, ...files.map((f) => `  ${f.path}`)];
  if (dropped.length) out.push(`seed.test.ts: left out ${dropped.length} line(s) that named the reference's demo rows`);
  const written = files.map((f) => f.path);
  if (opt.wire) {
    const w = wireApp(root, ref, name, rename);
    for (const c of w.changes) {
      if (!opt.dryRun) writeFileSync(path.join(root, c.file), c.text);
      written.push(c.file);
      out.push(`${c.file}: ${c.added.map((a) => a.trim()).join('; ')}`);
    }
    if (w.note) out.push(w.note);
  }
  if (opt.format && !opt.dryRun) {
    const f = formatFiles(root, written);
    if (!f.formatted) out.push(`not formatted: ${f.reason}`);
  }
  const migration = isDir(path.join(root, 'migrations')) ? listFiles(path.join(root, 'migrations')).find((f) => f.endsWith('.sql') && read(path.join(root, 'migrations', f)).includes(`CREATE SCHEMA "${ref.name}"`)) : null;
  const outside = outsideMentions(root, ref, written);
  out.push(
    'next:',
    `  1. schema and migration: change src/modules/${name}/schema.ts, then npm run db:generate -- --name ${name} and complete the file by .docs/how-to/migrations.md${migration ? ` (the reference's: migrations/${migration})` : ''}`,
    `  2. rewrite what is the reference's: README.md (keep the Replaceability section), the entity file, events.ts, each slice's logic, input, texts and tests`,
    `  3. seed: the seed skill; seed.ts still holds the reference's demo rows`,
    '  4. npm run contracts, npm run lint:boundaries, npm run typecheck, npm test, then: slice.mjs check ' + name,
    `  5. a test that pins the app to its old modules (the module list, every tool at /mcp, the schemas a reset drops) now fails: make it include ${name}, never weaken it`
  );
  if (outside.length) out.push(`not derived (they name modules/${ref.name}/ outside the module; copy by hand if ${name} needs them): ${outside.join(', ')}`);
  return out.join('\n');
}

function routeOf(text) {
  const body = stripComments(text);
  const method = body.match(/method:\s*'(\w+)'/)?.[1];
  const p = body.match(/path:\s*'([^']*)'/)?.[1];
  return method && p !== undefined ? { method, path: p } : null;
}

function cmdNew(root, opt) {
  const [moduleName, sliceName, extra] = String(opt.target || '').split('/');
  if (!moduleName || !sliceName || extra !== undefined) throw new UsageError('new needs <module>/<slice>, for example tasks/complete-task');
  if (!SLICE_RE.test(sliceName)) throw new UsageError('a slice name is kebab-case: verb-noun, for example complete-task or list-open-tasks');
  if (!opt.kind) throw new UsageError('new needs --kind command or --kind query');
  const moduleDir = path.join(root, MODULES_DIR, moduleName);
  if (!isFile(path.join(moduleDir, 'index.ts'))) throw new UsageError(`src/modules/${moduleName} has no index.ts: derive the module first with \`module ${moduleName}\``);
  const target = path.join(moduleDir, 'slices', sliceName);
  if (exists(target)) throw new UsageError(`src/modules/${moduleName}/slices/${sliceName} exists`);
  const ref = findReference(root, opt.reference);
  const base = opt.kind === 'command' ? ref.command : ref.query;
  const sameModule = moduleName === ref.name;
  const entity = sameModule ? ref.entity : opt.entity || singular(moduleName);
  const toModule = sameModule ? (t) => t : renamer([[ref.name, moduleName], [ref.entity, entity]]);
  const rename = renamer([[base.name, sliceName], ...(sameModule ? [] : [[ref.name, moduleName], [ref.entity, entity]])]);
  const baseFiles = listFiles(base.dir).filter((f) => opt.tool || !/^tool(\.test)?\.ts$/.test(f));
  if (opt.tool && !baseFiles.includes('tool.ts')) throw new UsageError(`the reference slice ${base.name} has no tool.ts to derive the MCP face from`);
  const prefix = `${MODULES_DIR.split(path.sep).join('/')}/${moduleName}/slices/${sliceName}`;
  const files = baseFiles.map((f) => ({ path: `${prefix}/${rename(f)}`, text: rename(read(path.join(base.dir, f))) }));
  const route = files.find((f) => f.path.endsWith('/route.ts'));
  const baseRoute = route ? routeOf(route.text) : null;
  if (baseRoute) {
    const wanted = { method: opt.method || baseRoute.method, path: opt.path || baseRoute.path };
    const taken = readSlices(moduleDir).map((s) => ({ s: s.name, r: isFile(path.join(s.dir, 'route.ts')) ? routeOf(read(path.join(s.dir, 'route.ts'))) : null })).filter((x) => x.r);
    const clash = taken.find((x) => x.r.method === wanted.method && x.r.path === wanted.path);
    if (clash) throw new UsageError(`${wanted.method} ${wanted.path} is served by ${clash.s}: pass --path (and --method), for example --path /complete`);
    route.text = route.text.replace(/method:\s*'\w+'/, `method: '${wanted.method}'`).replace(/path:\s*'[^']*'/, `path: '${wanted.path}'`);
  }
  const missing = [...new Set(files.flatMap((f) => imports(f.text)).filter((s) => s.startsWith('../../') && !s.startsWith('../../../')))]
    .filter((s) => !isFile(path.join(moduleDir, s.slice(6))));
  writeAll(root, files, opt.dryRun);
  const out = [`${opt.dryRun ? 'would derive' : 'derived'} ${prefix} from src/modules/${ref.name}/slices/${base.name}:`, ...files.map((f) => `  ${f.path}`)];
  const written = files.map((f) => f.path);
  if (opt.wire) {
    const indexFile = path.join(moduleDir, 'index.ts');
    const sibling = toModule(base.name);
    const text = read(indexFile);
    const lines = importLines(text, (l) => l.includes(`./slices/${sibling}/route.ts`) || (opt.tool && l.includes(`./slices/${sibling}/tool.ts`)));
    if (!lines.length) out.push(`index.ts does not import slices/${sibling}: add the route${opt.tool ? ' and the tool' : ''} of ${sliceName} to defineModule by hand`);
    else {
      const swap = renamer([[sibling, sliceName]]);
      const ids = lines.flatMap(namesOf);
      const a = wireImports(text, lines, swap);
      let wired = a.text;
      const chained = [];
      for (const id of ids) {
        wired = wired.replace(new RegExp(`\\.route\\(\\s*('[^']*')\\s*,\\s*${id}\\s*\\)`), (hit, p) => {
          chained.push(swap(id));
          return `${hit}.route(${p}, ${swap(id)})`;
        });
      }
      const b = addToArrays(wired, ids, swap);
      if (!opt.dryRun) writeFileSync(indexFile, b.text);
      written.push(rel(root, indexFile));
      out.push(`src/modules/${moduleName}/index.ts: ${[...a.added.map((l) => l.trim()), ...chained.map((c) => `route ${c}`), ...b.added.map((n) => `array entry ${n}`)].join('; ')}`);
    }
    const siblingTool = path.join(moduleDir, 'slices', sibling, 'tool.ts');
    const toolName = opt.tool && isFile(siblingTool) ? stripComments(read(siblingTool)).match(/name:\s*('[^']*')/)?.[1] : null;
    if (toolName) {
      const swap = renamer([[sibling, sliceName]]);
      for (const f of listFiles(moduleDir).filter((x) => x.endsWith('.ts') && !x.startsWith(`slices/${sliceName}/`) && x !== 'index.ts')) {
        const r = addToArrays(read(path.join(moduleDir, f)), [toolName], swap);
        if (!r.added.length) continue;
        if (!opt.dryRun) writeFileSync(path.join(moduleDir, f), r.text);
        written.push(`${MODULES_DIR.split(path.sep).join('/')}/${moduleName}/${f}`);
        out.push(`src/modules/${moduleName}/${f}: the tool list now names ${r.added.join(', ')}`);
      }
    }
  }
  if (opt.format && !opt.dryRun) {
    const f = formatFiles(root, written);
    if (!f.formatted) out.push(`not formatted: ${f.reason}`);
  }
  if (missing.length) out.push(`the derived files import module files ${moduleName} does not have: ${missing.join(', ')}; write them or change the imports`);
  const logic = files.find((f) => /\/(handler|query)\.ts$/.test(f.path));
  const event = logic && logic.text.match(/\.events\.publish\(\s*\w+\s*,\s*(\w+)\(/);
  out.push(
    'rewrite (the files are the reference slice under new names; keep the shape, change the content):',
    `  input.ts: the fields of ${sliceName}`,
    `  ${opt.kind === 'command' ? 'handler.ts' : 'query.ts'}: the logic; keep deps.auth.require(<scope>, { orgId }) first and one deps.db.tx for that same organisation${opt.kind === 'command' ? '; publish with the tx inside it' : '; read only'}`,
    `  route.ts: summary, description, method and path${opt.tool ? '; tool.ts: name, title, description (string literals)' : ''}; every header comment`,
    `  the test${opt.tool ? 's' : ''}: the cases of ${sliceName}, including a refused actor without the scope`
  );
  if (event) out.push(`  events: it publishes ${event[1]}(...) of events.ts; give ${sliceName} its own event there when it is not a ${event[1]}`);
  out.push(`next: npm run contracts, npm run lint:boundaries, npm run typecheck, npm test, then: slice.mjs check ${moduleName}/${sliceName}`);
  return out.join('\n');
}

function cmdCheck(root, opt) {
  const [moduleName, sliceName] = opt.target ? opt.target.split('/') : [null, null];
  const names = moduleName ? [moduleName] : listModules(root);
  if (moduleName && !isDir(path.join(root, MODULES_DIR, moduleName))) throw new UsageError(`src/modules/${moduleName} does not exist`);
  if (!names.length) throw new UsageError(`${root} has no modules under src/modules/`);
  return formatCheck(names.map((n) => checkModule(root, n, sliceName || null)));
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
    if (opt.command === 'conventions') { console.log(conventions(root, findReference(root, opt.reference))); return 0; }
    if (opt.command === 'module') { console.log(cmdModule(root, opt)); return 0; }
    if (opt.command === 'new') { console.log(cmdNew(root, opt)); return 0; }
    const r = cmdCheck(root, opt);
    console.log(r.text);
    return r.failed ? 1 : 0;
  } catch (error) {
    if (!(error instanceof UsageError)) throw error;
    console.error(`error: ${error.message}`);
    return 1;
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
