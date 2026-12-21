/*
 * Starts an outside program (git, gh, npm, pnpm, yarn, composer, pip-audit, hadolint and their like) by its absolute
 * path, so a file planted in a repository (npm.cmd, git.exe) is never started in place of the real tool.
 * findProgram walks PATH, and PATHEXT on Windows, itself: it skips every entry that is empty, relative or inside the
 * project folder (the working folder and `project`; not when that folder is the home folder or a drive root) and never
 * looks in the working folder. On Windows only .com, .exe, .bat and .cmd files are taken; a .cmd or .bat file needs
 * the command interpreter, so cmd.exe is started by its absolute path under %SystemRoot% with /d /s /c and the quoted
 * path, with NoDefaultCurrentDirectoryInExePath=1 added to the caller's environment so that a bare `node` inside an npm
 * shim is not taken from the working folder; the path or an argument with & | ^ % ! < > " or a line break is refused
 * instead of escaped.
 * runSync returns what spawnSync returns and starts nothing when the program is missing (error.code ENOENT) or an
 * argument is refused (error.code EUNSAFEARG); runFile is the execFileSync form that throws. shellCommand prepares a
 * command line that is meant for a shell (test-loop squeeze): on Windows the first word is resolved the same way (PATH
 * entries below the project folder, such as node_modules/.bin, are kept there; the folder itself is not) and cmd.exe is told not to search the working
 * folder; on POSIX the empty and relative PATH entries are dropped from the child's PATH.
 * revArgs puts --end-of-options before revisions that come from a caller or a profile (git 2.24, rev-parse 2.30); on
 * an older git it refuses a revision that begins with a hyphen. platform, env and spawn can be passed in for tests.
 */

import { spawnSync as nodeSpawnSync } from 'node:child_process';
import { accessSync, constants, realpathSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RUNNABLE = ['.com', '.exe', '.bat', '.cmd'];
const CMD_UNSAFE = /[&|^%!<>"\r\n\0]/;
const BARE = /^[A-Za-z0-9][\w.+-]*$/;
const CMD_BUILTINS = new Set(['assoc', 'break', 'call', 'cd', 'chdir', 'cls', 'color', 'copy', 'date', 'del', 'dir', 'echo', 'endlocal', 'erase', 'exit', 'for', 'ftype', 'goto', 'if', 'md', 'mkdir', 'mklink', 'move', 'path', 'pause', 'popd', 'prompt', 'pushd', 'rd', 'rem', 'ren', 'rename', 'rmdir', 'set', 'setlocal', 'shift', 'start', 'time', 'title', 'type', 'ver', 'verify', 'vol']);

const fail = (code, message) => Object.assign(new Error(message), { code });

export function envValue(env, name, platform = process.platform) {
  if (platform !== 'win32') return env?.[name];
  const key = Object.keys(env || {}).find((k) => k.toUpperCase() === name.toUpperCase());
  return key === undefined ? undefined : env[key];
}

const winAbsolute = (p) => /^[A-Za-z]:[\\/]/.test(p) || /^\\\\[^\\]/.test(p);
const absoluteEntry = (entry) => path.isAbsolute(entry) && (process.platform !== 'win32' || winAbsolute(entry));
const canonical = (p) => {
  try { return realpathSync.native(p); } catch { return path.resolve(p); }
};
const forms = (p) => [...new Set([path.resolve(p), canonical(p)])];

function projectRoots(cwd, project, env) {
  const homes = new Set([os.homedir(), env?.HOME, env?.USERPROFILE].filter(Boolean).flatMap(forms).map((p) => p.toLowerCase()));
  return [cwd ?? process.cwd(), ...[].concat(project ?? [])].filter(Boolean).flatMap(forms)
    .filter((root) => path.dirname(root) !== root && !homes.has(root.toLowerCase()));
}

function inside(dir, roots, win, exact = false) {
  const fold = (p) => (win ? p.toLowerCase() : p);
  return forms(dir).some((d) => roots.some((root) => {
    const rel = path.relative(fold(root), fold(d));
    return rel === '' || (!exact && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
  }));
}

export function pathEntries({ platform = process.platform, env = process.env, cwd, project, projectEntries = false } = {}) {
  const win = platform === 'win32';
  const roots = projectRoots(cwd, project, env);
  const searched = [];
  const skipped = [];
  for (const raw of String(envValue(env, 'PATH', platform) || '').split(win ? ';' : ':')) {
    const entry = win ? raw.replace(/^"(.*)"$/, '$1') : raw;
    if (!entry.trim()) skipped.push({ entry, why: 'empty' });
    else if (!absoluteEntry(entry)) skipped.push({ entry, why: 'relative' });
    else if (inside(entry, roots, win, projectEntries)) skipped.push({ entry, why: projectEntries ? 'the project folder' : 'inside the project' });
    else searched.push(entry);
  }
  return { searched, skipped };
}

function candidates(name, platform, env) {
  if (platform !== 'win32') return [name];
  const own = path.extname(name).toLowerCase();
  if (RUNNABLE.includes(own)) return [name];
  const listed = String(envValue(env, 'PATHEXT', platform) || '').split(';').map((e) => e.trim().toLowerCase()).filter((e) => RUNNABLE.includes(e));
  return (listed.length ? listed : RUNNABLE).map((ext) => `${name}${ext}`);
}

function runnable(file, platform) {
  try {
    if (!statSync(file).isFile()) return false;
    if (platform === 'win32') return RUNNABLE.includes(path.extname(file).toLowerCase());
    accessSync(file, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

export function findProgram(name, { platform = process.platform, env = process.env, cwd, project, projectEntries = false } = {}) {
  if (!BARE.test(String(name))) return path.isAbsolute(String(name)) && runnable(name, platform) ? name : null;
  const { searched } = pathEntries({ platform, env, cwd, project, projectEntries });
  for (const dir of searched) {
    for (const c of candidates(name, platform, env)) {
      const file = path.join(dir, c);
      if (runnable(file, platform)) return file;
    }
  }
  return null;
}

const cmdQuote = (arg) => (arg === '' || /[\s,;=()]/.test(arg) ? `"${arg.replace(/(\\+)$/, '$1$1')}"` : arg);

function cmdExe(env, platform) {
  const root = envValue(env, 'SystemRoot', platform);
  return root && winAbsolute(root) ? path.win32.join(root, 'System32', 'cmd.exe') : null;
}

export function prepare(name, args = [], { platform = process.platform, env = process.env, cwd, project, projectEntries = false } = {}) {
  const file = findProgram(name, { platform, env, cwd, project, projectEntries });
  if (!file) return { error: fail('ENOENT', `${name} is missing: not found on PATH (the working folder and the empty, relative and in-project PATH entries are not searched)`) };
  const list = args.map(String);
  if (platform !== 'win32' || !/\.(cmd|bat)$/i.test(file)) return { file, args: list, options: { shell: false } };
  const bad = [file, ...list].find((a) => CMD_UNSAFE.test(a));
  if (bad !== undefined) return { error: fail('EUNSAFEARG', `refused: ${JSON.stringify(bad)} would reach cmd.exe for ${path.basename(file)} with a character it reads (& | ^ % ! < > " or a line break)`) };
  const shell = cmdExe(env, platform);
  if (!shell) return { error: fail('ENOENT', `${name} is a ${path.extname(file)} file and SystemRoot is not an absolute folder, so cmd.exe cannot be found`) };
  const line = [`"${file}"`, ...list.map(cmdQuote)].join(' ');
  const childEnv = { ...env, NoDefaultCurrentDirectoryInExePath: '1' };
  return { file: shell, args: ['/d', '/s', '/c', `"${line}"`], options: { shell: false, windowsVerbatimArguments: true, env: childEnv } };
}

function failed(error, encoding) {
  const empty = encoding && encoding !== 'buffer' ? '' : Buffer.alloc(0);
  return { pid: 0, output: [null, empty, empty], stdout: empty, stderr: empty, status: null, signal: null, error };
}

export function runSync(name, args = [], options = {}) {
  const { platform = process.platform, spawn = nodeSpawnSync, project, projectEntries, ...rest } = options;
  const plan = prepare(name, args, { platform, env: rest.env || process.env, cwd: rest.cwd, project, projectEntries });
  if (plan.error) return failed(plan.error, rest.encoding);
  return spawn(plan.file, plan.args, { ...rest, ...plan.options });
}

export function runFile(name, args = [], options = {}) {
  const r = runSync(name, args, options);
  if (r.error) throw r.error;
  if (r.status !== 0) throw Object.assign(new Error(`${name} ${args[0] ?? ''} exited with ${r.status ?? r.signal}`), { status: r.status, signal: r.signal, stdout: r.stdout, stderr: r.stderr });
  return r.stdout;
}

export function shellCommand(line, { platform = process.platform, env = process.env, cwd } = {}) {
  const child = { ...env };
  if (platform !== 'win32') {
    const key = 'PATH';
    if (typeof child[key] === 'string') child[key] = child[key].split(':').filter((e) => e && path.isAbsolute(e)).join(':');
    return { line, shell: true, env: child };
  }
  const shell = cmdExe(env, platform);
  if (!shell) return { error: fail('ENOENT', 'SystemRoot is not an absolute folder, so cmd.exe cannot be found') };
  child.NoDefaultCurrentDirectoryInExePath = '1';
  const m = String(line).match(/^(\s*)([A-Za-z0-9][\w.+-]*)(?=[\s&|<>()]|$)/);
  if (!m || CMD_BUILTINS.has(m[2].toLowerCase())) return { line, shell, env: child };
  const file = findProgram(m[2], { platform, env, cwd, projectEntries: true });
  if (file) {
    if (CMD_UNSAFE.test(file)) return { error: fail('EUNSAFEARG', `refused: the path of ${m[2]} (${file}) holds a character cmd.exe reads`) };
    return { line: `${m[1]}"${file}"${line.slice(m[0].length)}`, shell, env: child };
  }
  const here = [m[2], ...candidates(m[2], platform, env)].map((c) => path.join(cwd ?? process.cwd(), c)).find((f) => runnable(f, platform));
  if (here) return { error: fail('ENOENT', `${m[2]} is not on PATH and would start ${here} from the working folder; write .\\${m[2]} if that is what you mean`) };
  return { line, shell, env: child };
}

let cachedVersion;

export function gitVersion(options = {}) {
  if (cachedVersion !== undefined && !options.spawn) return cachedVersion;
  const r = runSync('git', ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], ...options });
  const m = !r.error && r.status === 0 && String(r.stdout).match(/(\d+)\.(\d+)/);
  const version = m ? [Number(m[1]), Number(m[2])] : null;
  if (!options.spawn) cachedVersion = version;
  return version;
}

export function revArgs(revs, { command = '', version } = {}) {
  const v = typeof version === 'string' ? version.split('.').map(Number) : version === undefined ? gitVersion() : version;
  const need = command === 'rev-parse' ? [2, 30] : [2, 24];
  if (v && (v[0] > need[0] || (v[0] === need[0] && v[1] >= need[1]))) return ['--end-of-options', ...revs];
  const bad = revs.find((r) => String(r).startsWith('-'));
  if (bad !== undefined) throw fail('EUNSAFEARG', `refused: the revision ${JSON.stringify(bad)} begins with a hyphen and git ${v ? v.join('.') : '(version unknown)'} is older than ${need.join('.')}, so it would be read as an option`);
  return [...revs];
}
