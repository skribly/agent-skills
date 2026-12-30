/*
 * The changed lines of a branch, for the scripts that judge a change instead of a whole repository. baseRef picks the
 * branch to compare with (the caller's, then conventions.defaultBranch of .skribly/project.json, then origin/HEAD, then
 * the usual names). changesOf compares the working tree with the fork point of that branch, so committed, staged and
 * unstaged work count once, and adds untracked files as wholly new. parseDiff follows the line counts of each hunk
 * header, so a changed line that itself starts with "+++" or "---" is never taken for a file header. targetsOf is the
 * file choice the scripts share: the paths given, --all for every tracked file, else the change. Files over 1 MB and
 * binary files are left out. Shared by several skills (copied by `agent-skills manifest --write`; edit
 * shared/scripts/diff-lines.mjs, never a copy).
 */
import { readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { revArgs, runFile } from './launch.mjs';

export const MAX_BYTES = 1024 * 1024;
export const MAX_LINE = 2000;
const SKIP = /(^|\/)(node_modules|vendor|\.git|dist|build|\.next|\.nuxt|target|\.venv|venv|__pycache__|coverage)\//;
const BRANCH = /^[A-Za-z0-9._][A-Za-z0-9._/-]*$/;

export const slash = (file) => file.split(path.sep).join('/');

export function git(args, cwd) {
  return runFile('git', ['-c', 'core.quotePath=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 });
}

const attempt = (work, fallback) => {
  try { return work(); } catch { return fallback; }
};

export function repoRoot(cwd = process.cwd()) {
  return attempt(() => realpathSync(git(['rev-parse', '--show-toplevel'], cwd).trim()), null);
}

export function readText(full) {
  return attempt(() => {
    const stat = statSync(full);
    if (!stat.isFile() || stat.size > MAX_BYTES) return null;
    const buffer = readFileSync(full);
    return buffer.subarray(0, 8000).includes(0) ? null : buffer.toString('utf8');
  }, null);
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

export function parseDiff(diff) {
  const files = [];
  let file = null;
  let oldLeft = 0;
  let newLeft = 0;
  let oldLine = 0;
  let newLine = 0;
  const name = (raw) => raw.replace(/\t$/, '').replace(/^"|"$/g, '').replace(/^[ab]\//, '');
  for (const raw of diff.split('\n')) {
    if (oldLeft > 0 || newLeft > 0) {
      const mark = raw[0];
      if (mark === '+') { file.added.push({ line: newLine, text: raw.slice(1) }); newLine += 1; newLeft -= 1; continue; }
      if (mark === '-') { file.removed.push({ line: oldLine, text: raw.slice(1) }); oldLine += 1; oldLeft -= 1; continue; }
      if (mark === ' ' || raw === '') { oldLine += 1; newLine += 1; oldLeft -= 1; newLeft -= 1; continue; }
      if (mark === '\\') continue;
    }
    if (raw.startsWith('diff --git ')) {
      file = { file: '', from: '', status: 'modified', added: [], removed: [] };
      files.push(file);
    } else if (!file) continue;
    else if (raw.startsWith('new file mode')) file.status = 'added';
    else if (raw.startsWith('deleted file mode')) file.status = 'deleted';
    else if (raw.startsWith('rename from ')) { file.status = 'renamed'; file.from = name(raw.slice(12)); }
    else if (raw.startsWith('rename to ')) file.file = name(raw.slice(10));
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
  return files.map((f) => ({ ...f, file: f.file || f.from, from: f.from || f.file })).filter((f) => f.file);
}

export function forkPoint(root, base) {
  return attempt(() => git(['merge-base', ...revArgs([base, 'HEAD'], { command: 'merge-base' })], root).trim(), '') || 'HEAD';
}

export function changesOf(root, { base, renames = true } = {}) {
  const ref = baseRef(root, base);
  const from = forkPoint(root, ref);
  const diff = attempt(() => git(['diff', '-U0', '--no-color', '--no-ext-diff', renames ? '-M' : '--no-renames', from, '--'], root), '');
  const files = parseDiff(diff);
  for (const file of attempt(() => git(['ls-files', '-z', '--others', '--exclude-standard'], root).split('\0'), []).filter(Boolean)) {
    const text = readText(path.join(root, file));
    if (text === null) continue;
    files.push({ file, from: file, status: 'added', added: text.replace(/\n$/, '').split('\n').map((t, i) => ({ line: i + 1, text: t })), removed: [] });
  }
  return { base: ref, from, files };
}

export function oldText(root, from, file) {
  return attempt(() => git(['show', `${from}:${file}`], root), null);
}

export function trackedFiles(root) {
  const listed = attempt(() => git(['ls-files', '-z', '--cached', '--others', '--exclude-standard'], root).split('\0').filter(Boolean), null);
  if (listed) return [...new Set(listed)].filter((f) => !SKIP.test(f));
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
    return { root, mode: all ? 'all' : 'paths', base: null, targets: [...new Set(chosen)].filter(keep).map(whole).filter(Boolean) };
  }
  if (!repoRoot(cwd)) throw new Error('not a git repository: pass file paths');
  const change = changesOf(root, { base });
  const targets = change.files.filter((f) => f.status !== 'deleted' && keep(f.file)).flatMap((f) => {
    const target = whole(f.file);
    return target ? [{ ...target, whole: f.status === 'added', lines: f.added.map((l) => ({ line: l.line, text: l.text.slice(0, MAX_LINE) })) }] : [];
  });
  return { root, mode: 'diff', base: change.base, targets };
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
