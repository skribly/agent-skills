/*
 * Reads the living reference of an app made from the Skribly app template, for the slice and seed skills
 * (architecture mechanism 25): the project's own `src/modules/<module>/` with a command slice (a folder with
 * handler.ts) and a query slice (a folder with query.ts) is the reference, so the conventions come from the files of
 * the project at run time and never from a copy kept in a skill. findReference picks the module given by name, else
 * the one that src/modules/README.md calls the reference, else the only complete one; its command slice is the one
 * named create-<entity> when there is one. renamer builds a single-pass rename of names in their kebab, camel, Pascal,
 * snake and upper-case forms with word boundaries, so `note` never matches inside `notes`, `denote` or `Notebook`;
 * deriving a module, a slice or a seed test is that rename applied to the reference text. demoStrings lists the
 * quoted strings of a seed's DEMO_ array and dropLinesNaming removes the lines of a test that name one of them, so a
 * derived seed test does not depend on the reference's demo text. formatFiles runs the project's own Prettier, when
 * it is installed, on the files a script wrote. Nothing here writes outside the paths a caller passes.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export class UsageError extends Error {}

export const WORD_RE = /^[a-z][a-z0-9]*$/;
export const SLICE_RE = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
export const MODULES_DIR = path.join('src', 'modules');

export const isFile = (p) => { try { return statSync(p).isFile(); } catch { return false; } };
export const isDir = (p) => { try { return statSync(p).isDirectory(); } catch { return false; } };
export const read = (p) => readFileSync(p, 'utf8');
export const rel = (root, p) => path.relative(root, p).split(path.sep).join('/');

export function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

export function sliceKind(dir) {
  if (isFile(path.join(dir, 'handler.ts'))) return 'command';
  if (isFile(path.join(dir, 'query.ts'))) return 'query';
  return null;
}

export function readSlices(moduleDir) {
  const dir = path.join(moduleDir, 'slices');
  if (!isDir(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ name: e.name, dir: path.join(dir, e.name), kind: sliceKind(path.join(dir, e.name)) }))
    .filter((s) => s.kind)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function listModules(root) {
  const dir = path.join(root, MODULES_DIR);
  if (!isDir(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort();
}

export function singular(word) {
  if (word.endsWith('ies') && word.length > 3) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ses') || word.endsWith('xes')) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

function namedReference(root, candidates) {
  const readme = path.join(root, MODULES_DIR, 'README.md');
  if (!isFile(readme)) return null;
  for (const line of read(readme).split('\n')) {
    if (!/reference/i.test(line)) continue;
    const hit = candidates.find((m) => line.includes(`\`${m}\``) || line.includes(`[${m}]`) || line.includes(`[\`${m}\`]`));
    if (hit) return hit;
  }
  return null;
}

export function findReference(root, wanted = null, { exclude = [] } = {}) {
  if (!isDir(path.join(root, MODULES_DIR))) throw new UsageError(`${root} has no ${MODULES_DIR}/: run this in an app made from the Skribly app template`);
  const complete = listModules(root).filter((m) => {
    const kinds = new Set(readSlices(path.join(root, MODULES_DIR, m)).map((s) => s.kind));
    return kinds.has('command') && kinds.has('query') && isFile(path.join(root, MODULES_DIR, m, 'index.ts'));
  });
  let name = wanted;
  if (name) {
    if (!complete.includes(name)) throw new UsageError(`--reference ${name}: src/modules/${name} has no command and query slice with an index.ts`);
  } else {
    const pool = complete.filter((m) => !exclude.includes(m));
    name = namedReference(root, pool) || (pool.length === 1 ? pool[0] : null) || namedReference(root, complete) || null;
    if (!name && pool.length > 1) throw new UsageError(`more than one module can serve as the reference (${pool.join(', ')}): pass --reference <module>`);
    if (!name) throw new UsageError('no module with a command slice (handler.ts) and a query slice (query.ts) was found under src/modules/: there is no reference to read');
  }
  const dir = path.join(root, MODULES_DIR, name);
  const slices = readSlices(dir);
  const commands = slices.filter((s) => s.kind === 'command');
  const queries = slices.filter((s) => s.kind === 'query');
  const command = commands.find((s) => s.name.startsWith('create-')) || commands[0];
  const query = queries.find((s) => s.name.startsWith('list-')) || queries[0];
  const entity = command.name.startsWith('create-') && WORD_RE.test(command.name.slice(7)) ? command.name.slice(7) : singular(name);
  return { name, dir, entity, slices, command, query };
}

const cap = (w) => (w ? w[0].toUpperCase() + w.slice(1) : w);
const parts = (kebab) => kebab.split('-');

export function forms(kebab) {
  const p = parts(kebab);
  return {
    kebab,
    camel: p[0] + p.slice(1).map(cap).join(''),
    pascal: p.map(cap).join(''),
    snake: p.join('_'),
    upper: p.join('_').toUpperCase()
  };
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function pattern(token) {
  const t = escape(token);
  if (/^[A-Z0-9_]+$/.test(token) && /[A-Z]/.test(token)) return `(?<![A-Za-z0-9])${t}(?![A-Z0-9])`;
  if (/^[A-Z]/.test(token)) return `(?<![A-Z])${t}(?![a-z0-9])`;
  return `(?<![A-Za-z0-9])${t}(?![a-z0-9])`;
}

export function renamer(pairs) {
  const map = new Map();
  for (const [from, to] of pairs) {
    if (from === to) continue;
    const a = forms(from);
    const b = forms(to);
    for (const key of Object.keys(a)) if (!map.has(a[key])) map.set(a[key], b[key]);
  }
  const tokens = [...map.keys()].sort((x, y) => y.length - x.length);
  if (!tokens.length) return (text) => text;
  const re = new RegExp(tokens.map(pattern).join('|'), 'g');
  return (text) => text.replace(re, (hit) => map.get(hit) ?? hit);
}

const DEMO_PREFIX = 'export const DEMO_';
const DEMO_WORD = /\w/;

function demoStart(text) {
  let from = 0;
  while (from < text.length) {
    let start = text.indexOf(DEMO_PREFIX, from);
    if (start < 0) return -1;
    const eq = text.indexOf('=', start + DEMO_PREFIX.length);
    if (eq < 0) return -1;
    let next = eq + 1;
    while (next < text.length && /\s/.test(text[next])) next += 1;
    if (text.startsWith('Object.freeze([', next)) {
      while (start >= 0 && start + DEMO_PREFIX.length < eq) {
        if (DEMO_WORD.test(text[start + DEMO_PREFIX.length])) return start;
        start = text.indexOf(DEMO_PREFIX, start + 1);
      }
    }
    from = eq + 1;
  }
  return -1;
}

export function demoArray(text) {
  const start = demoStart(text);
  if (start < 0) return null;
  const open = text.indexOf('[', text.indexOf('Object.freeze(', start));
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
    else if (c === '[' || c === '{' || c === '(') depth++;
    else if (c === ']' || c === '}' || c === ')') {
      depth--;
      if (depth === 0) return { start, open, close: i, name: text.slice(start).match(/DEMO_\w+/)[0], body: text.slice(open + 1, i) };
    }
  }
  return null;
}

export function stringsIn(text) {
  const out = [];
  const re = /'((?:[^'\\\n]|\\.)*)'|"((?:[^"\\\n]|\\.)*)"/g;
  let m;
  while ((m = re.exec(text))) out.push(m[1] ?? m[2]);
  return out;
}

export function demoStrings(seedText) {
  const array = demoArray(seedText);
  if (!array) return [];
  return [...new Set(stringsIn(array.body).filter((s) => s.length > 1 && !/^[a-z_]+$/.test(s)))];
}

export function dropLinesNaming(text, strings) {
  if (!strings.length) return { text, dropped: [] };
  const dropped = [];
  const kept = text.split('\n').filter((line) => {
    const hit = strings.some((s) => line.includes(`'${s}'`) || line.includes(`"${s}"`));
    if (hit) dropped.push(line.trim());
    return !hit;
  });
  return { text: kept.join('\n'), dropped };
}

export function prettierOf(root) {
  const bin = path.join(root, 'node_modules', 'prettier', 'bin', 'prettier.cjs');
  return isFile(bin) ? bin : null;
}

export function formatFiles(root, files) {
  const bin = prettierOf(root);
  if (!bin || !files.length) return { formatted: false, reason: bin ? 'nothing to format' : 'the project has no node_modules/prettier: run npm ci, then npm run format' };
  try {
    execFileSync(process.execPath, [bin, '--write', '--log-level', 'warn', ...files], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 120000 });
    return { formatted: true };
  } catch (error) {
    return { formatted: false, reason: String(error.stderr || error.message).trim().split('\n')[0] };
  }
}

export function exists(p) {
  return existsSync(p);
}
