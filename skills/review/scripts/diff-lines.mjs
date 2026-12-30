/*
 * The changed lines of a branch, for the scripts that judge a change instead of a whole repository. baseRef picks the
 * branch to compare with (the caller's, then conventions.defaultBranch of .skribly/project.json, then origin/HEAD, then
 * the usual names). changesOf compares the working tree with the fork point of that branch, so committed, staged and
 * unstaged work count once, and adds untracked files as wholly new. The files come from `--name-status -z`, the lines
 * from the patch, asked for with fixed prefixes and without textconv, external drivers or a binary mark in
 * .gitattributes, so that the settings of a repository cannot hide a line. A listed file whose lines cannot be read
 * (binary, that is a NUL in its first 8000 bytes, or over 1 MB) is named in `unread`; unreadNote words it, and shown
 * escapes the control characters of a name before it is printed. A git error is thrown, never read as "nothing
 * changed": the scripts end with 2. parseDiff follows the line counts of each hunk header, so a changed
 * line that itself starts with "+++" or "---" is never taken for a file header. targetsOf is the file choice the
 * scripts share: the paths given, --all for every tracked file, else the change. Shared by several skills (copied by
 * `agent-skills manifest --write`; edit shared/scripts/diff-lines.mjs, never a copy).
 */
import { closeSync, existsSync, openSync, readFileSync, readSync, readdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { revArgs, runFile } from './launch.mjs';

export const MAX_BYTES = 1024 * 1024;
export const MAX_LINE = 2000;
const SKIP = /(^|\/)(node_modules|vendor|\.git|dist|build|\.next|\.nuxt|target|\.venv|venv|__pycache__|coverage)\//;
const BRANCH = /^[A-Za-z0-9._][A-Za-z0-9._/-]*$/;

export const shown = (name) => String(name).replace(/[\p{Cc}\p{Cf}\u2028\u2029]/gu, (c) => {
  const code = c.codePointAt(0).toString(16);
  return code.length > 2 ? `\\u{${code}}` : `\\x${code.padStart(2, '0')}`;
});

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
  return attempt(() => realpathSync(git(['rev-parse', '--show-toplevel'], cwd).trim()), null);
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
      file = { file: '', from: '', header: same(raw.slice(11)), status: 'modified', added: [], removed: [] };
      files.push(file);
    } else if (!file) continue;
    else if (raw.startsWith('new file mode')) file.status = 'added';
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
  const shape = [renames ? '-M' : '--no-renames', '--no-relative', '--submodule=short', '--no-ext-diff', '--no-textconv', from, '--'];
  const listed = parseNames(must('listing the changed files', ['diff', '--name-status', '-z', ...shape], root));
  const patch = must('reading the change', ['diff', '-U0', '--no-color', '--text', '--src-prefix=a/', '--dst-prefix=b/', ...shape], root);
  const parsed = new Map(parseDiff(patch).map((f) => [f.file, f]));
  const unread = [];
  const files = listed.map((entry) => {
    const got = parsed.get(entry.file);
    const lost = !got || (entry.status !== 'deleted' && isBinary(path.join(root, entry.file)));
    if (lost) unread.push(entry.file);
    return { ...entry, added: lost ? [] : got.added, removed: !got || wasBinary(got.removed) ? [] : got.removed };
  });
  for (const file of must('listing the untracked files', ['ls-files', '-z', '--others', '--exclude-standard'], root).split('\0').filter(Boolean)) {
    const text = readText(path.join(root, file));
    if (text === null) unread.push(file);
    files.push({ file, from: file, status: 'added', added: text ? text.replace(/\n$/, '').split('\n').map((t, i) => ({ line: i + 1, text: t })) : [], removed: [] });
  }
  return { base: ref, from, files, unread: unread.sort() };
}

export function unreadNote(files = []) {
  if (!files.length) return '';
  return `not read (binary or over 1 MB): ${files.slice(0, 10).map(shown).join(', ')}${files.length > 10 ? `, ${files.length - 10} more` : ''}`;
}

export function oldText(root, from, file) {
  return must(`reading ${shown(file)} at ${from.slice(0, 12)}`, ['show', '--no-textconv', `${from}:${file}`], root);
}

export function trackedFiles(root) {
  if (repoRoot(root)) return [...new Set(must('listing the files', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], root).split('\0').filter(Boolean))].filter((f) => !SKIP.test(f));
  const out = [];
  const walk = (dir, rel, depth) => {
    if (depth > 8 || out.length > 20000) return;
    for (const entry of attempt(() => readdirSync(dir, { withFileTypes: true }), [])) {
      const next = rel ? `${rel}/${entry.name}` : entry.name;
      if (SKIP.test(`${next}/`)) continue;
      if (entry.isDirectory()) walk(path.join(dir, entry.name), next, depth + 1);
      else if (entry.isFile()) out.push(next);
    }
  };
  walk(root, '', 0);
  return out;
}

const numbered = (text) => text.split(/\r?\n/).map((t, i) => ({ line: i + 1, text: t.slice(0, MAX_LINE) }));

export function targetsOf({ cwd = process.cwd(), paths = [], all = false, base, keep = () => true } = {}) {
  const root = repoRoot(cwd) || realpathSync(cwd);
  const whole = (file) => {
    const text = readText(path.join(root, file));
    return text === null ? null : { file, text, lines: numbered(text), whole: true };
  };
  if (paths.length || all) {
    const wanted = paths.map((p) => slash(path.relative(root, attempt(() => realpathSync(path.resolve(cwd, p)), path.resolve(cwd, p)))));
    const tracked = trackedFiles(root);
    const chosen = all ? tracked : wanted.flatMap((w) => {
      const inside = tracked.filter((f) => w === '' || f.startsWith(`${w}/`));
      return inside.length ? inside : [w];
    });
    const kept = [...new Set(chosen)].filter(keep);
    const missing = all ? undefined : kept.find((f) => wanted.includes(f) && !existsSync(path.join(root, f)));
    if (missing !== undefined) throw new Error(`no such file: ${shown(missing)}`);
    const read = kept.map((f) => [f, whole(f)]);
    return { root, mode: all ? 'all' : 'paths', base: null, targets: read.map(([, t]) => t).filter(Boolean), unread: read.filter(([f, t]) => !t && existsSync(path.join(root, f))).map(([f]) => f) };
  }
  if (!repoRoot(cwd)) throw new Error('not a git repository: pass file paths');
  const change = changesOf(root, { base });
  const unread = new Set(change.unread.filter((f) => keep(f) && existsSync(path.join(root, f))));
  const targets = change.files.filter((f) => f.status !== 'deleted' && keep(f.file)).flatMap((f) => {
    const target = unread.has(f.file) ? null : whole(f.file);
    if (!target) unread.add(f.file);
    return target ? [{ ...target, whole: f.status === 'added', lines: f.added.map((l) => ({ line: l.line, text: l.text.slice(0, MAX_LINE) })) }] : [];
  });
  return { root, mode: 'diff', base: change.base, targets, unread: [...unread].sort() };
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
