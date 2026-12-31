/*
 * The changed lines of a branch, for the scripts that judge a change instead of a whole repository. baseRef picks the
 * branch to compare with (the caller's, then conventions.defaultBranch of .skribly/project.json, then origin/HEAD,
 * then the usual names). changesOf compares the working tree with the fork point of that branch, so committed, staged
 * and unstaged work count once, and adds untracked files as wholly new. The files come from `--name-status -z`, the
 * lines from the patch, asked for with fixed prefixes and without textconv, external drivers or a binary mark in
 * .gitattributes, so that the settings of a repository cannot hide a line. A listed file whose lines cannot be read
 * (binary, that is a NUL in its first 8000 bytes, or over 1 MB) is named in `unread`, and so is a submodule that moved
 * to another commit (also in `links`), whatever .gitmodules says about ignoring it; unreadNote words it, and shown and
 * json escape the control characters of repository text before it is printed. A git error is thrown, never read as
 * "nothing changed": the scripts end with 2. parseDiff follows the line counts of each hunk header, so a changed line
 * that itself starts with "+++" or "---" is never taken for a file header. targetsOf is the file choice the scripts
 * share: the paths given, --all for every tracked file, else the change. Its lines are whole: pieces splits one also
 * at the other line ends of JavaScript (a lone CR, U+2028, U+2029) and reads a long one in windows that overlap, all
 * under the line number of git; codeOf leaves out a comment, never the code after it. Shared by several skills (copied
 * by `agent-skills manifest --write`; edit shared/scripts/diff-lines.mjs, never a copy).
 */
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { revArgs, runFile } from './launch.mjs';

export const MAX_BYTES = 1024 * 1024;
export const MAX_LINE = 2000;
const OVERLAP = 500;
const MAX_FILES = 20000;
const SKIP = /(^|\/)(node_modules|vendor|\.git|dist|build|\.next|\.nuxt|target|\.venv|venv|__pycache__|coverage)\//;
const HASH_IS_CODE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|java|kt|go|cs|html?)$/;
const BRANCH = /^[A-Za-z0-9._][A-Za-z0-9._/-]*$/;

const HIDDEN = /(?![\u200c\u200d])[\p{Cc}\p{Cf}\u2028\u2029]/gu;
export const shown = (name) => String(name).replace(HIDDEN, (c) => {
  const code = c.codePointAt(0).toString(16);
  return code.length > 2 ? `\\u{${code}}` : `\\x${code.padStart(2, '0')}`;
});
export const json = (value) => JSON.stringify(value, null, 2).replace(HIDDEN, (c) => (c === '\n' ? c : [...Array(c.length).keys()].map((i) => `\\u${c.charCodeAt(i).toString(16).padStart(4, '0')}`).join('')));

export const slash = (file) => file.split(path.sep).join('/');

export function git(args, cwd) {
  return runFile('git', ['-c', 'core.quotePath=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 });
}

const attempt = (work, fallback) => {
  try { return work(); } catch { return fallback; }
};

function must(what, args, root) {
  try { return git(args, root); } catch (error) { throw new Error(`${what} failed (git ${args[0]}${error.status ? `, exit ${error.status}` : error.code ? `, ${error.code}` : ''})`); }
}

export const hasCommit = (root) => attempt(() => Boolean(git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], root).trim()), false);

export function repoRoot(cwd = process.cwd()) {
  return attempt(() => realpathSync.native(git(['rev-parse', '--show-toplevel'], cwd).trim()), null);
}

const HEAD_BYTES = 8000;
const binary = (buffer) => buffer.subarray(0, HEAD_BYTES).includes(0);

export function readText(full) {
  return attempt(() => {
    const stat = statSync(full);
    if (!stat.isFile() || stat.size > MAX_BYTES) return null;
    const buffer = readFileSync(full);
    return binary(buffer) ? null : buffer.toString('utf8');
  }, null);
}

function isBinary(full) {
  return attempt(() => {
    if (!statSync(full).isFile()) return false;
    const fd = openSync(full, 'r');
    try {
      const buffer = Buffer.alloc(HEAD_BYTES);
      return binary(buffer.subarray(0, readSync(fd, buffer, 0, HEAD_BYTES, 0)));
    } finally { closeSync(fd); }
  }, false);
}

export function baseRef(root, wanted) {
  const known = (ref) => attempt(() => git(['rev-parse', '--verify', '--quiet', ...revArgs([`${ref}^{commit}`], { command: 'rev-parse' })], root).trim(), '');
  if (wanted) {
    if (!known(wanted)) throw new Error(`unknown revision: ${wanted}`);
    return wanted;
  }
  const profile = attempt(() => JSON.parse(readFileSync(path.join(root, '.skribly', 'project.json'), 'utf8')), {});
  const branch = profile?.conventions?.defaultBranch;
  const named = typeof branch === 'string' && BRANCH.test(branch) && !branch.includes('..') ? [`origin/${branch}`, branch] : [];
  const head = attempt(() => git(['symbolic-ref', '--short', 'refs/remotes/origin/HEAD'], root).trim(), '');
  return [...named, head, 'origin/develop', 'origin/main', 'origin/master', 'develop', 'main', 'master'].filter(Boolean).find(known) || 'HEAD';
}

const ESCAPES = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 };

export function unquote(raw) {
  if (raw.length < 2 || raw[0] !== '"' || raw.at(-1) !== '"') return raw;
  const parts = [];
  let from = 1;
  for (let i = 1; i < raw.length - 1; i++) {
    if (raw[i] !== '\\') continue;
    parts.push(Buffer.from(raw.slice(from, i), 'utf8'));
    const octal = /^[0-3][0-7]{2}$/.test(raw.slice(i + 1, i + 4)) ? raw.slice(i + 1, i + 4) : '';
    parts.push(Buffer.from([octal ? parseInt(octal, 8) : ESCAPES[raw[i + 1]] ?? raw.charCodeAt(i + 1)]));
    i += octal ? 3 : 1;
    from = i + 1;
  }
  parts.push(Buffer.from(raw.slice(from, -1), 'utf8'));
  return Buffer.concat(parts).toString('utf8');
}

const STATUS = { A: 'added', D: 'deleted', R: 'renamed', C: 'added', M: 'modified', T: 'modified', U: 'modified' };

export function parseNames(text) {
  const parts = text.split('\0');
  const out = [];
  for (let i = 0; i < parts.length && parts[i]; ) {
    const code = parts[i++][0];
    const from = parts[i++];
    out.push({ status: STATUS[code] || 'modified', from, file: code === 'R' || code === 'C' ? parts[i++] : from });
  }
  return out;
}

export function parseDiff(diff) {
  const files = [];
  let file = null;
  let oldLeft = 0;
  let newLeft = 0;
  let oldLine = 0;
  let newLine = 0;
  const bare = (raw) => unquote(raw.endsWith('\t') ? raw.slice(0, -1) : raw);
  const name = (raw) => bare(raw).replace(/^[ab]\//, '');
  const same = (raw) => {
    const half = (raw.length - 1) / 2;
    const [from, to] = [name(raw.slice(0, half)), name(raw.slice(half + 1))];
    return from === to ? to : '';
  };
  for (const raw of diff.split('\n')) {
    if (oldLeft > 0 || newLeft > 0) {
      const mark = raw[0];
      if (mark === '+') { file.added.push({ line: newLine, text: raw.slice(1) }); newLine += 1; newLeft -= 1; continue; }
      if (mark === '-') { file.removed.push({ line: oldLine, text: raw.slice(1) }); oldLine += 1; oldLeft -= 1; continue; }
      if (mark === ' ' || raw === '') { oldLine += 1; newLine += 1; oldLeft -= 1; newLeft -= 1; continue; }
      if (mark === '\\') continue;
    }
    if (raw.startsWith('diff --git ')) {
      file = { file: '', from: '', header: same(raw.slice(11)), link: false, status: 'modified', added: [], removed: [] };
      files.push(file);
    } else if (!file) continue;
    else if (/^index [0-9a-f]+\.\.[0-9a-f]+ 160000$/.test(raw)) file.link = true;
    else if (raw.startsWith('new file mode')) { file.status = 'added'; file.link = raw.endsWith(' 160000'); }
    else if (raw.startsWith('deleted file mode')) file.status = 'deleted';
    else if (raw.startsWith('rename from ')) { file.status = 'renamed'; file.from = bare(raw.slice(12)); }
    else if (raw.startsWith('rename to ')) file.file = bare(raw.slice(10));
    else if (raw.startsWith('--- ') && raw !== '--- /dev/null') file.from ||= name(raw.slice(4));
    else if (raw.startsWith('+++ ') && raw !== '+++ /dev/null') file.file = name(raw.slice(4));
    else {
      const hunk = raw.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
      if (hunk) {
        oldLine = Number(hunk[1]);
        oldLeft = Number(hunk[2] ?? 1);
        newLine = Number(hunk[3]);
        newLeft = Number(hunk[4] ?? 1);
      }
    }
  }
  return files.map(({ header, ...f }) => ({ ...f, file: f.file || f.from || header, from: f.from || f.file || header })).filter((f) => f.file);
}

export function forkPoint(root, base) {
  if (!hasCommit(root)) return must('naming the empty tree', ['hash-object', '-t', 'tree', '--stdin'], root).trim();
  return must(`finding where this branch left ${base} (a shallow clone has no common commit: git fetch --unshallow)`, ['merge-base', ...revArgs([base, 'HEAD'], { command: 'merge-base' })], root).trim();
}

function wasBinary(removed) {
  let left = HEAD_BYTES;
  for (const { text } of removed) {
    if (left <= 0) return false;
    if (text.slice(0, left).includes('\0')) return true;
    left -= text.length + 1;
  }
  return false;
}

export function changesOf(root, { base, renames = true } = {}) {
  const ref = baseRef(root, base);
  const from = forkPoint(root, ref);
  const shape = [renames ? '-M' : '--no-renames', '--no-relative', '--submodule=short', '--ignore-submodules=none', '--no-ext-diff', '--no-textconv', from, '--'];
  const listed = parseNames(must('listing the changed files', ['diff', '--name-status', '-z', ...shape], root));
  const patch = must('reading the change', ['diff', '-U0', '--no-color', '--text', '--src-prefix=a/', '--dst-prefix=b/', ...shape], root);
  const parsed = new Map(parseDiff(patch).map((f) => [f.file, f]));
  const unread = [];
  const links = [];
  const files = listed.map((entry) => {
    const got = parsed.get(entry.file);
    const lost = !got || (entry.status !== 'deleted' && isBinary(path.join(root, entry.file)));
    if (got?.link) links.push(entry.file);
    if (lost || got.link) unread.push(entry.file);
    return { ...entry, added: lost || got.link ? [] : got.added, removed: !got || got.link || wasBinary(got.removed) ? [] : got.removed };
  });
  for (const file of must('listing the untracked files', ['ls-files', '-z', '--others', '--exclude-standard'], root).split('\0').filter(Boolean)) {
    const text = readText(path.join(root, file));
    if (text === null) unread.push(file);
    files.push({ file, from: file, status: 'added', added: text ? text.replace(/\n$/, '').split('\n').map((t, i) => ({ line: i + 1, text: t })) : [], removed: [] });
  }
  return { base: ref, from, files, unread: unread.sort(), links: links.sort() };
}

export function unreadNote(files = [], left = 0) {
  const skipped = left ? `left out: ${left} file(s) in vendor, build and similar folders (name the folder to read one)` : '';
  if (!files.length) return skipped;
  return `${skipped ? `${skipped}\n` : ''}not read (binary, over 1 MB or a submodule): ${files.slice(0, 10).map(shown).join(', ')}${files.length > 10 ? `, ${files.length - 10} more` : ''}`;
}

export function oldText(root, from, file) {
  return must(`reading ${shown(file)} at ${from.slice(0, 12)}`, ['show', '--no-textconv', `${from}:${file}`], root);
}

export function trackedFiles(root, left = []) {
  if (repoRoot(root)) return [...new Set(must('listing the files', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], root).split('\0').filter(Boolean))].filter((f) => !SKIP.test(f) || (left.push(f), false));
  const out = [];
  const walk = (dir, rel, depth) => {
    if (depth > 40 || out.length > MAX_FILES) throw new Error(`over ${MAX_FILES} files or 40 levels here: run it in a smaller folder`);
    for (const entry of attempt(() => readdirSync(dir, { withFileTypes: true }), null) || (left.push(rel), [])) {
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      if (SKIP.test(`${next}/`)) continue;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), next, depth + 1);
      else if (entry.isFile()) out.push(next);
    }
  };
  walk(root, '', 0);
  return out;
}

export function pieces(lines) {
  return lines.flatMap(({ line, text }) => {
    const parts = text.replace(/\r$/, '').split(/[\r\u2028\u2029]/);
    if (parts.length === 1 && parts[0].length <= MAX_LINE) return [{ line, text: parts[0] }];
    let from = 0;
    return parts.flatMap((part) => {
      const out = [];
      for (let at = 0; at === 0 || at + OVERLAP < part.length; at += MAX_LINE - OVERLAP) out.push({ line, text: part.slice(at, at + MAX_LINE), at: from + at, part: true, cut: at > 0 });
      from += part.length + 1;
      return out;
    });
  });
}

export const numbered = (text) => pieces(text.split('\n').map((t, i) => ({ line: i + 1, text: t })));

function insideBlock(all, line) {
  for (let i = line - 2; i >= Math.max(0, line - 300); i--) {
    const [open, close] = [all[i].lastIndexOf('/*'), all[i].lastIndexOf('*/')];
    if (open !== close) return open > close;
  }
  return false;
}

export function codeOf({ text, line, cut }, file, all) {
  if (cut) return text;
  let rest = text;
  for (let first = true; ; first = false) {
    const open = rest.match(/^\s*(\/\*|<!--|\*)/);
    if (!open || (open[1] === '*' && !(first && insideBlock(all, line)))) break;
    const close = open[1] === '<!--' ? '-->' : '*/';
    const end = rest.indexOf(close, open[1] === '*' ? 0 : open[0].length);
    if (end < 0) return '';
    rest = rest.slice(end + close.length);
  }
  if (!/^\s*\/\//.test(rest) && (HASH_IS_CODE.test(file) || !/^\s*#(?![{[])/.test(rest))) return rest;
  return file.endsWith('.php') && rest.includes('?>') ? rest.slice(rest.indexOf('?>') + 2) : '';
}

export function targetsOf({ cwd = process.cwd(), paths = [], all = false, base, keep = () => true } = {}) {
  const root = repoRoot(cwd) || realpathSync.native(cwd);
  const whole = (file) => {
    const text = readText(path.join(root, file));
    return text === null ? null : { file, text, lines: numbered(text), whole: true };
  };
  if (paths.length || all) {
    const wanted = paths.map((p) => slash(path.relative(root, attempt(() => realpathSync.native(path.resolve(cwd, p)), path.resolve(cwd, p)))));
    const left = [];
    const tracked = trackedFiles(root, left);
    const chosen = all ? tracked : wanted.flatMap((w) => {
      const inside = tracked.filter((f) => w === '' || f.startsWith(`${w}/`));
      return inside.length ? inside : [w];
    });
    const kept = [...new Set(chosen)].filter(keep);
    const missing = all ? undefined : kept.find((f) => wanted.includes(f) && !existsSync(path.join(root, f)));
    if (missing !== undefined) throw new Error(`no such file: ${shown(missing)}`);
    const read = kept.map((f) => [f, whole(f)]);
    return { root, mode: all ? 'all' : 'paths', base: null, targets: read.map(([, t]) => t).filter(Boolean), links: [], left: all ? left.filter(keep).length : 0, unread: read.filter(([f, t]) => !t && existsSync(path.join(root, f))).map(([f]) => f) };
  }
  if (!repoRoot(cwd)) throw new Error('not a git repository: pass file paths');
  const change = changesOf(root, { base });
  const unread = new Set(change.unread.filter((f) => (keep(f) || change.links.includes(f)) && existsSync(path.join(root, f))));
  const targets = change.files.filter((f) => f.status !== 'deleted' && keep(f.file)).flatMap((f) => {
    const target = unread.has(f.file) ? null : whole(f.file);
    if (!target) unread.add(f.file);
    return target ? [{ ...target, whole: f.status === 'added', lines: pieces(f.added) }] : [];
  });
  return { root, mode: 'diff', base: change.base, targets, links: change.links, left: 0, unread: [...unread].sort() };
}

export function readArgs(argv, valued = [], flags = ['all', 'help', 'json']) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { opts._.push(a); continue; }
    const key = a.slice(2);
    if (flags.includes(key)) { opts[key] = true; continue; }
    if (!valued.includes(key)) throw new Error(`unknown option ${a.slice(0, 40)}`);
    const value = argv[++i];
    if (value === undefined || value.startsWith('--')) throw new Error(`${a} needs a value`);
    opts[key] = value;
  }
  return opts;
}
