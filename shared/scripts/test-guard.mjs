#!/usr/bin/env node
/*
 * Test guard for coding agents: a PreToolUse hook that reads a file edit or a shell command an agent is about to run
 * and, when it would make an existing test pass by changing the test instead of the code, makes the agent ask the
 * person. It enforces the rule of the test-loop skill. A test file is named by its path inside the project (the folder
 * this copy was installed into, else the working folder): a *.test.*, *.spec.* or *.cy.* file, a code file under a
 * test, tests, spec, __tests__ or e2e folder, test_*.py, *_test.go, *_spec.rb, *Test.php and their like, a stored
 * snapshot (*.snap, __snapshots__/, *.golden) or a test runner config such as vitest.config.ts; nothing under
 * node_modules, dist, build or vendor. An edit of an existing test file stops when it removes an assertion (expect,
 * assert, should, t.Error and their like, also by commenting it out), weakens one (a strict matcher such as toBe or
 * assert.strictEqual replaced by a loose one such as toBeTruthy, expect.any or assert.ok), adds .skip, .skipIf, .only,
 * .todo, .fixme, .fails, xit, fit, skip(), skip: true, @pytest.mark.skip, #[ignore] and their like, raises a timeout
 * (above the largest one it had, above 5000 ms where it had none, or to 0, which turns it off; also the third argument
 * of it()), or changes a stored snapshot other than by adding to it. A shell command stops when it updates snapshots
 * (--updateSnapshot, -u or --update for a test runner, --update-snapshots, --snapshot-update, cargo insta accept or
 * --accept, UPDATE_SNAPSHOTS=1) or touches a test file or a folder that holds tests: deletes it (rm, git rm, unlink,
 * del, truncate), moves or copies it (mv, git mv, cp and their PowerShell names; every operand counts, so renaming a
 * test asks too), overwrites it (>, tee, Set-Content) or rewrites it in place (sed -i, perl -i). A find with an action
 * (-delete, -exec, -execdir, -ok, -okdir, -fprint, -fprint0, -fprintf, -fls) asks when a root holds tests, whatever
 * its -name or -path filters say. Such a command fed by xargs asks when the working folder holds tests. A glob counts
 * every test under the folder it starts in; a path with $, a backquote or ~user, a find root that is a glob, a find
 * or wrapper option the guard does not know (env, sudo, xargs, timeout, nice, npx and their like are read with their
 * own option lists), a folder that cannot be read or one with more than 20000 entries to look through asks. sh -c,
 * bash -c and eval are read inside, and cd, git -C, env -C and sudo -D move the working folder. git checkout and git
 * restore of tests (staged or not), git checkout with -- or an option that discards changes, git switch with such an
 * option and git reset --hard where the working folder holds tests, and git clean there (even -n) ask too. New
 * test files, new tests, new assertions and every edit of a file that is not a test pass.
 * The edit is read from every shape the wired agents send: Claude Code's Edit (old_string, new_string), MultiEdit
 * (edits) and Write (content, compared with the file on disk), Gemini CLI's replace and write_file, GitHub Copilot's
 * edit and create (toolArgs with path, old_str, new_str, file_text), and a Codex apply_patch body (*** Begin Patch to
 * *** End Patch, with its Update, Add, Delete File and Move to lines) in the patch tool or in a shell command, whose
 * other commands are checked too; every patch block and every patch of a tool input is judged. Words are split the way
 * a POSIX shell does (a backslash outside quotes escapes the next character, inside double quotes only $ ` " \ and a
 * newline), and a command with a backslash is also read with Windows separators. When in doubt the guard asks.
 * Answers in the agent's own format: --agent claude and copilot print an "ask" decision; devin prints
 * `decision: block` and exits 2; codex, gemini (and no --agent) print the reason on stderr and exit 2. When Copilot or
 * Devin runs the Claude entry (no transcript_path, plus Copilot's timestamp or Devin's exec tool, prompt_id or
 * DEVIN_PROJECT_DIR), it stays silent if Copilot's own entry holds the guard, and otherwise answers in that agent's
 * format. Fails closed: hook input that is empty, not JSON or not an object, an edit tool without a readable path, and
 * an error during the analysis all ask. Nothing from the input is run or becomes a regular expression.
 * `agent-skills hooks install --test-guard` copies this file into .agents/hooks/ of a project and wires it.
 * Usage: node test-guard.mjs --agent <claude|codex|gemini|copilot|devin> < hook-input.json
 *        node test-guard.mjs --check "<command>" [--cwd <dir>]
 */

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const self = fileURLToPath(import.meta.url)
const PROJECT_ROOT = path.resolve(path.dirname(self), '..', '..')

export const DEFAULT_TIMEOUT = 5000
const PREFIX = 'agent-skills test guard: '
const ASK = 'Fix the code instead, or ask the person whether the test may change this way.'
export const UNREADABLE = `${PREFIX}the hook input could not be read. Ask the person to confirm the change or to make it themselves.`
const BEGIN = '*** Begin Patch'
const END = '*** End Patch'

const CODE = /\.(?:[cm]?[jt]sx?|py|go|rb|php|java|kt|kts|cs|rs|swift|dart|exs?|scala|clj|lua|sh)$/i
const FOLDER = /(^|\/)(__tests__|__specs__|tests?|specs?|e2e)\//i
const SNAPSHOT = /(\.snap|\.golden)$|(^|\/)__snapshots__\//i
const SKIPPED_FOLDERS = /(^|\/)(node_modules|dist|build|vendor|\.git)\//
const TEST_FILES = [
  /\.(test|spec|e2e|e2e-spec|cy)\.[cm]?[jt]sx?$/i,
  /(^|\/)test_[^/]+\.py$/,
  /_test\.(py|go)$/,
  /_spec\.rb$/,
  /(Test|Tests|IT)\.(php|java|kt|cs)$/,
  /(^|\/)(vitest|jest|playwright|cypress|karma|ava|wdio)\.config\.[cm]?[jt]s$/i,
  /(^|\/)(\.mocharc(\.[a-z]+)?|phpunit\.xml(\.dist)?|pytest\.ini)$/i
]

const ASSERTIONS = [
  /\b(?:expect(?:TypeOf|Type|\.soft|\.poll)?\s*\(|assert\w*\s*[!(.]|t\.(?:Errorf?|Fatalf?)\s*\(|require\.[A-Z]\w*\s*\()/g,
  /\.should\b|\bshould\s*\(/g,
  /^[ \t]*assert[ \t]+(?![=(.])/gm
]
const STRICT = [
  /\.(?:toBe|toEqual|toStrictEqual|toHaveLength|toHaveBeenCalledWith|toHaveBeenCalledTimes|toMatch|toContain|toContainEqual|toHaveProperty|toMatchObject|toMatchSnapshot|toMatchInlineSnapshot)\s*\(/g,
  /\.toThrow(?:Error)?\s*\(\s*[^)\s]/g,
  /\bassert\.(?:strictEqual|deepStrictEqual|equal|deepEqual|match|throws|rejects)\s*\(/g,
  /\bassert(?:Equals|Same|Identical|Count|Throws|Contains|StringContainsString)\s*\(/g,
  /\bassert_eq!|\bself\.assert(?:Equal|Is|In|Raises|Count)\w*\s*\(/g
]
const LOOSE = [
  /\.(?:toBeTruthy|toBeFalsy|toBeDefined|toHaveBeenCalled|toThrow|toThrowError)\s*\(\s*\)/g,
  /\bexpect\.any(?:thing)?\s*\(/g,
  /\.toBeGreaterThan(?:OrEqual)?\s*\(\s*-?0\s*\)/g,
  /\bassert(?:\.ok)?\s*\(/g,
  /\bassert(?:True|False|NotNull|NotEmpty)\s*\(|\bself\.assert(?:True|False|IsNotNone)\s*\(/g
]
const SKIPS = [
  /\b(?:it|test|describe|context|suite|specify|bench)\.(?:skip\w*|only|todo|fixme|fails)\b/g,
  /\b(?:xit|xtest|xdescribe|xcontext|xspecify|fit|fdescribe|fcontext)\s*\(/g,
  /\bskip\s*\(/g,
  /\b(?:skip|only|todo)\s*:\s*(?:true|['"`])/g,
  /@pytest\.mark\.(?:skip|skipif|xfail)\b|@unittest\.skip\w*/g,
  /\bmarkTest(?:Skipped|Incomplete)\s*\(|@group\s+skip\b|#\[ignore\b|@(?:Disabled|Ignore)\b|\bt\.Skip(?:f|Now)?\s*\(/g
]
const TIMEOUTS = [
  /\b(?:timeout|testTimeout|hookTimeout|teardownTimeout|setTimeout|defaultTimeout)\s*[:=(]\s*(\d[\d_]*(?:\.\d+)?(?:e\d+)?)(?:\s*\*\s*(\d[\d_]*))?/gi,
  /\}\s*,\s*(\d[\d_]{3,}(?:e\d+)?)(?:\s*\*\s*(\d[\d_]*))?\s*\)/g
]

const EDIT_TOOLS = new Set([
  'edit',
  'multiedit',
  'replace',
  'str_replace',
  'str_replace_editor',
  'str_replace_based_edit_tool',
  'edit_file'
])
const WRITE_TOOLS = new Set(['write', 'write_file', 'create', 'create_file'])
const PATCH_TOOLS = new Set(['apply_patch', 'applypatch'])
const SHELL_TOOLS = new Set([
  'bash',
  'powershell',
  'shell',
  'run_shell_command',
  'run_command',
  'exec',
  'exec_command',
  'local_shell',
  'shell_command',
  'terminal'
])
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'pwsh', 'powershell'])
const RUNNERS = new Set(['jest', 'vitest', 'playwright', 'ava', 'cypress', 'mocha'])
const MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun', 'go', 'deno', 'cargo'])
const SNAPSHOT_FLAGS = /^--(?:updateSnapshots?|update-snapshots?|snapshot-update|test-update-snapshots)(?:=.*)?$/i
const UPDATE_FLAGS = new Set(['-u', '-update', '--update'])
const SNAPSHOT_ENV = /^(?:UPDATE_SNAPSHOTS?|SNAPSHOT_UPDATE|INSTA_UPDATE|UPDATE_GOLDEN)=(?!0$|false$|no$|$)/i
const DELETES = new Set(['rm', 'unlink', 'del', 'erase', 'remove-item', 'ri', 'shred', 'rmdir', 'rd'])
const MOVES = new Set([
  'mv',
  'move',
  'move-item',
  'mi',
  'ren',
  'rename',
  'rename-item',
  'rni',
  'cp',
  'copy',
  'copy-item',
  'cpi'
])
const REWRITES = new Set(['truncate', 'set-content', 'sc', 'out-file', 'clear-content', 'clc'])
const IN_PLACE = new Set(['sed', 'gsed', 'perl'])
const GLOB = /[*?[{]/
const UNRESOLVED = /[$`]|^~[^/\\]/
const MAX_DEPTH = 4
export const MAX_ENTRIES = 20000

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const slash = (p) => String(p).split('\\').join('/')

export function isTestFile(name) {
  const p = slash(name)
  if (SKIPPED_FOLDERS.test(p)) return false
  if (SNAPSHOT.test(p)) return true
  if (FOLDER.test(p) && CODE.test(p)) return true
  return TEST_FILES.some((r) => r.test(p))
}

const inside = (child, parent) => {
  const rel = path.relative(parent, child)
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel)
}
const nameOf = (full, ctx) => {
  for (const base of [ctx.root, ctx.cwd]) {
    if (base && full === base) return '.'
    if (base && inside(full, base)) return slash(path.relative(base, full))
  }
  return slash(full)
}
const kindOf = (file) => {
  try {
    const s = statSync(file)
    return s.isFile() ? 'file' : s.isDirectory() ? 'dir' : ''
  } catch {
    return ''
  }
}
function realish(p) {
  try {
    return realpathSync(p)
  } catch {
    const parent = path.dirname(p)
    return parent === p ? p : path.join(realish(parent), path.basename(p))
  }
}
const home = (word) => (word === '~' || /^~[/\\]/.test(word) ? path.join(homedir(), word.slice(1)) : word)
const resolved = (file, ctx) => realish(path.resolve(ctx.cwd, home(String(file))))
const testFileAt = (full, ctx) => kindOf(full) === 'file' && isTestFile(nameOf(full, ctx))

function holdsTests(dir, ctx) {
  if (SKIPPED_FOLDERS.test(`${nameOf(dir, ctx)}/`)) return false
  const limit = ctx.maxEntries ?? MAX_ENTRIES
  const queue = [dir]
  let seen = 0
  while (queue.length) {
    const here = queue.shift()
    let entries
    try {
      entries = readdirSync(here, { withFileTypes: true })
    } catch {
      return 'a folder the guard cannot read'
    }
    for (const e of entries) {
      if (e.isDirectory() && SKIPPED_FOLDERS.test(`${e.name}/`)) continue
      if (++seen > limit) return 'too many files to check'
      const full = path.join(here, e.name)
      if (e.isDirectory()) queue.push(full)
      else if (isTestFile(nameOf(full, ctx))) return true
    }
  }
  return false
}

function testsAt(word, ctx) {
  if (UNRESOLVED.test(word)) return 'a path the guard cannot resolve'
  const full = resolved(word, ctx)
  if (GLOB.test(word)) {
    if (isTestFile(nameOf(full, ctx))) return true
    const cut = slash(word).slice(0, slash(word).search(GLOB))
    const dir = resolved(cut.slice(0, cut.lastIndexOf('/') + 1) || '.', ctx)
    return kindOf(dir) === 'dir' && holdsTests(dir, ctx)
  }
  const kind = kindOf(full)
  return (kind === 'file' && isTestFile(nameOf(full, ctx))) || (kind === 'dir' && holdsTests(full, ctx))
}

function firstTests(list, ctx) {
  for (const word of list) {
    const found = testsAt(word, ctx)
    if (found) return { word, why: found === true ? null : found }
  }
  return null
}

const commentLine = /^\s*(?:\/\/|\/\*|\*|<!--|#(?!\[))/
const active = (text) =>
  String(text ?? '')
    .split('\n')
    .filter((line) => !commentLine.test(line))
    .join('\n')

const matches = (patterns, text) => patterns.flatMap((r) => text.match(new RegExp(r.source, r.flags)) ?? [])
const count = (patterns, text) => matches(patterns, text).length

function added(patterns, before, after) {
  const seen = new Map()
  for (const m of matches(patterns, before)) seen.set(m, (seen.get(m) ?? 0) + 1)
  for (const m of matches(patterns, after)) {
    const left = seen.get(m) ?? 0
    if (left === 0) return m.trim()
    seen.set(m, left - 1)
  }
  return null
}

const number = (text) => Number(String(text).split('_').join(''))
function timeouts(text) {
  const out = []
  for (const r of TIMEOUTS)
    for (const m of text.matchAll(new RegExp(r.source, r.flags))) {
      const value = number(m[1]) * (m[2] ? number(m[2]) : 1)
      out.push(value === 0 ? Infinity : value)
    }
  return out
}

export function judgeChange(before, after, name = '') {
  if (SNAPSHOT.test(slash(name))) {
    const was = String(before ?? '').trim()
    return was && !String(after ?? '').includes(was) ? 'changes a stored snapshot instead of the code' : null
  }
  const b = active(before)
  const a = active(after)
  const lost = count(ASSERTIONS, b) - count(ASSERTIONS, a)
  if (lost > 0) return `removes ${lost === 1 ? 'an assertion' : `${lost} assertions`}`
  const strict = count(STRICT, a) - count(STRICT, b)
  if (count(LOOSE, a) > count(LOOSE, b) && (strict < 0 || (lost === 0 && strict === 0)))
    return 'weakens an assertion (a strict matcher replaced by a loose one)'
  const skip = added(SKIPS, b, a)
  if (skip) return `adds ${skip}, which skips tests or runs only some of them`
  const was = timeouts(b)
  const now = Math.max(0, ...timeouts(a))
  const limit = was.length ? Math.max(...was) : DEFAULT_TIMEOUT
  if (now > limit)
    return now === Infinity
      ? 'turns a timeout off (0)'
      : `raises a timeout to ${now} (it was ${was.length ? limit : 'the default'})`
  return null
}

export function parsePatch(text) {
  const files = []
  let current = null
  for (const line of String(text).split('\n')) {
    if (line.startsWith(END)) break
    const head = line.match(/^\*\*\* (Update|Add|Delete) File: (.+)$/)
    if (head) {
      current = { path: head[2].trim(), kind: head[1].toLowerCase(), before: [], after: [], moveTo: null }
      files.push(current)
      continue
    }
    const move = line.match(/^\*\*\* Move to: (.+)$/)
    if (move && current) {
      current.moveTo = move[1].trim()
      continue
    }
    if (!current || line.startsWith('*** ') || line.startsWith('@@')) continue
    if (line.startsWith('-')) current.before.push(line.slice(1))
    else if (line.startsWith('+')) current.after.push(line.slice(1))
  }
  return files.map((f) => ({ ...f, before: f.before.join('\n'), after: f.after.join('\n') }))
}

function judgeFile(file, before, after, ctx) {
  const full = resolved(file, ctx)
  if (!testFileAt(full, ctx)) return null
  const name = nameOf(full, ctx)
  const hit = judgeChange(before, after, name)
  return hit ? `this edit of ${name} ${hit}` : null
}

function judgePatch(text, ctx) {
  for (const f of parsePatch(text)) {
    const full = resolved(f.path, ctx)
    if (!testFileAt(full, ctx)) continue
    const name = nameOf(full, ctx)
    if (f.kind === 'delete') return `this patch deletes the test file ${name}`
    if (f.moveTo && !isTestFile(nameOf(resolved(f.moveTo, ctx), ctx)))
      return `this patch moves the test file ${name} out of the tests`
    const hit = judgeChange(f.kind === 'add' ? readFileSync(full, 'utf8') : f.before, f.after, name)
    if (hit) return `this patch of ${name} ${hit}`
  }
  return null
}

const DOUBLE_ESCAPES = new Set(['$', '`', '"', '\\', '\n'])

export function split(command) {
  const segments = []
  let words = []
  let word = null
  const push = () => {
    if (word !== null) words.push(word)
    word = null
  }
  const end = () => {
    push()
    if (words.length) segments.push(words)
    words = []
  }
  const text = String(command)
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (c === '\\') {
      if (i + 1 < text.length && text[i + 1] !== '\n') word = (word ?? '') + text[i + 1]
      i++
    } else if (c === "'") {
      const stop = text.indexOf("'", i + 1)
      const j = stop < 0 ? text.length : stop
      word = (word ?? '') + text.slice(i + 1, j)
      i = j
    } else if (c === '"') {
      let j = i + 1
      let part = ''
      for (; j < text.length && text[j] !== '"'; j++) {
        if (text[j] === '\\' && DOUBLE_ESCAPES.has(text[j + 1])) {
          if (text[j + 1] !== '\n') part += text[j + 1]
          j++
        } else part += text[j]
      }
      word = (word ?? '') + part
      i = j
    } else if (c === ' ' || c === '\t') push()
    else if (c === '>' || c === '<') {
      if (word !== null && /^\d$/.test(word)) word = null
      push()
      let op = c
      while (text[i + 1] === c) op += text[++i]
      if (text[i + 1] === '&' || text[i + 1] === '|') i++
      words.push(op)
    } else if (c === ';' || c === '&' || c === '|' || c === '\n' || c === '(' || c === ')') end()
    else word = (word ?? '') + c
  }
  end()
  return segments
}

const base = (word) =>
  path.win32
    .basename(slash(word))
    .toLowerCase()
    .replace(/\.(exe|cmd|bat|js|mjs|cjs)$/, '')

const FIND_ACTIONS = new Set([
  '-delete',
  '-exec',
  '-execdir',
  '-ok',
  '-okdir',
  '-fprint',
  '-fprint0',
  '-fprintf',
  '-fls'
])

const FIND_LEADING = /^-(?:[HLP]|O\d*)$/
const FIND_PRIMARIES = new Set(
  (
    '-name -iname -path -ipath -wholename -iwholename -regex -iregex -regextype -type -xtype -maxdepth -mindepth ' +
    '-mtime -mmin -atime -amin -ctime -cmin -used -newer -anewer -cnewer -size -empty -user -group -uid -gid -nouser ' +
    '-nogroup -perm -links -inum -samefile -lname -ilname -fstype -readable -writable -executable -print -print0 ' +
    '-printf -ls -prune -quit -depth -d -follow -xdev -mount -noleaf -daystart -ignore_readdir_race ' +
    '-noignore_readdir_race -not -and -or -a -o -true -false -delete -exec -execdir -ok -okdir -fprint -fprint0 ' +
    '-fprintf -fls'
  ).split(' ')
)

function judgeFind(args, ctx, fromInput) {
  const action = args.find((w) => FIND_ACTIONS.has(w.toLowerCase()))
  if (!action) return null
  const what = `this command runs find ${action}`
  if (args.some((w) => w.toLowerCase().startsWith('-files0-from'))) return `${what} on files the guard cannot list`
  let i = 0
  for (; i < args.length; i++) {
    const w = args[i]
    if (w === '--') {
      i++
      break
    }
    if (w === '-D') i++
    else if (!FIND_LEADING.test(w)) break
  }
  const start = args[i] ?? ''
  if (start.startsWith('-') && !FIND_PRIMARIES.has(start) && !/^-newer[a-z]{2}$/i.test(start))
    return `${what} with an option the guard cannot read (${start})`
  const roots = []
  while (i < args.length && !/^[-(!]/.test(args[i])) roots.push(args[i++])
  if (fromInput) roots.push('.')
  for (const root of roots.length ? roots : ['.']) {
    if (GLOB.test(root) || UNRESOLVED.test(root)) return `${what} under ${root}, a path the guard cannot resolve`
    const found = testsAt(root, ctx)
    const shown = fromInput && root === '.' && roots.length ? 'the folders xargs gives it' : root
    if (found === true) return `${what} under ${shown}, which holds tests`
    if (found) return `${what} under ${shown}, which the guard cannot check (${found})`
  }
  return null
}

function operandsOf(args, targets = false) {
  const out = []
  let options = true
  for (const w of args) {
    if (!options || !w.startsWith('-') || w === '-') out.push(w)
    else if (w === '--') options = false
    else if (targets && w.startsWith('--target-directory=')) out.push(w.slice(w.indexOf('=') + 1))
    else if (targets && /^-t./.test(w)) out.push(w.slice(2))
  }
  return out
}

function inPlaceFiles(args) {
  const files = []
  let script = !args.some((w) => /^-[A-Za-z0-9]*[ef]$/.test(w) || /^--(?:expression|file)\b/.test(w))
  for (let i = 0; i < args.length; i++) {
    const w = args[i]
    if (w.startsWith('-') && w !== '-') {
      if (/^-[A-Za-z0-9]*[ef]$/.test(w) || w === '--expression' || w === '--file') i++
    } else if (script) script = false
    else files.push(w)
  }
  return files
}

function gitCommand(args, ctx) {
  let here = ctx
  let k = 0
  while (k < args.length && args[k].startsWith('-')) {
    if (args[k] === '-C') {
      const dir = args[k + 1] ?? '.'
      if (UNRESOLVED.test(dir)) return { sub: null, unsure: dir, args: [], here }
      here = { ...here, cwd: resolved(dir, here) }
      k += 2
    } else if (['-c', '--git-dir', '--work-tree', '--namespace'].includes(args[k])) k += 2
    else k++
  }
  return { sub: args[k] ?? '', args: args.slice(k + 1), here }
}

const GIT_SAFE = {
  checkout: new Set(['-b', '-B', '--orphan', '-q', '--quiet', '-t', '--track', '--no-track', '--detach']),
  switch: new Set(['-c', '-C', '--create', '--force-create', '-d', '--detach', '-q', '--quiet', '-t', '--track']),
  reset: new Set(['-q', '--quiet', '--soft', '--mixed', '--no-refresh'])
}

function gitPaths(args, whole = false) {
  if (args.some((w) => w.startsWith('--pathspec-from-file'))) return ['$pathspec']
  const out = args.filter((w) => w !== '--' && !w.startsWith('-'))
  return whole && !out.length ? ['.'] : out
}

const WRAPPING = {
  env: { flags: '-i --ignore-environment -0 --null -v --debug', values: '-u --unset', cwd: '-C --chdir' },
  sudo: {
    flags:
      '-A --askpass -b --background -E --preserve-env -H --set-home -k --reset-timestamp -n --non-interactive -P --preserve-groups -S --stdin',
    values:
      '-u --user -g --group -U --other-user -h --host -p --prompt -C --close-from -r --role -t --type -T --command-timeout',
    cwd: '-D --chdir'
  },
  xargs: {
    flags: '-0 --null -r --no-run-if-empty -t --verbose -p --interactive -x --exit -o --open-tty',
    values:
      '-I --replace -L --max-lines -n --max-args -P --max-procs -s --max-chars -d --delimiter -E --eof -a --arg-file',
    attached: '-i -l -e'
  },
  timeout: {
    flags: '--foreground -v --verbose -p --preserve-status',
    values: '-s --signal -k --kill-after',
    positional: 1
  },
  nice: { flags: '', values: '-n --adjustment', numeric: true },
  command: { flags: '-p -v -V', values: '' },
  exec: { flags: '-c -l', values: '-a' },
  npx: { flags: '-y --yes --no --no-install --ignore-existing -q --quiet', values: '-p --package' },
  bunx: { flags: '--bun -y --yes', values: '-p --package' },
  pnpx: { flags: '-y --yes', values: '-p --package' }
}
const SPECS = Object.fromEntries(
  Object.entries(WRAPPING).map(([name, spec]) => [
    name,
    {
      ...spec,
      ...Object.fromEntries(
        ['flags', 'values', 'cwd', 'attached'].map((k) => [k, new Set((spec[k] ?? '').split(' ').filter(Boolean))])
      )
    }
  ])
)

function unwrap(plain, names, ctx) {
  let at = 0
  let fromInput = false
  let here = ctx
  const odd = (name, w) => ({ unsure: `this command runs ${name} with an option the guard cannot read (${w})` })
  while (at < plain.length) {
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(plain[at])) {
      at++
      continue
    }
    const name = names[at]
    const spec = SPECS[name]
    if (!spec) break
    fromInput ||= name === 'xargs'
    let positional = spec.positional ?? 0
    for (at++; at < plain.length; at++) {
      const w = plain[at]
      if (w === '--') {
        at++
        break
      }
      if (!w.startsWith('-') || w === '-') {
        if (positional > 0) positional--
        else if (!(name === 'env' && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w))) break
        continue
      }
      if (spec.numeric && /^-\d+$/.test(w)) continue
      const eq = w.indexOf('=')
      let option = eq > 0 && w.startsWith('--') ? w.slice(0, eq) : w
      let value = eq > 0 && w.startsWith('--') ? w.slice(eq + 1) : null
      if (!w.startsWith('--') && w.length > 2) {
        const head = w.slice(0, 2)
        if (spec.values.has(head) || spec.cwd.has(head) || spec.attached.has(head)) [option, value] = [head, w.slice(2)]
        else if ([...w.slice(1)].every((c) => spec.flags.has(`-${c}`))) continue
        else return odd(name, w)
      }
      if (spec.attached.has(option)) continue
      if (spec.flags.has(option) && value === null) continue
      if (!spec.values.has(option) && !spec.cwd.has(option)) return odd(name, w)
      if (value === null) value = plain[++at]
      if (value === undefined) return odd(name, w)
      if (spec.cwd.has(option)) {
        if (UNRESOLVED.test(value)) return odd(name, w)
        here = { ...here, cwd: resolved(value, here) }
      }
    }
  }
  return { at, fromInput, here }
}

function judgeSegment(words, ctx, depth) {
  const env = words.find((w) => SNAPSHOT_ENV.test(w))
  if (env) return `this command updates snapshots (${env}) instead of fixing the code`
  const flag = words.find((w) => SNAPSHOT_FLAGS.test(w))
  if (flag) return `this command updates snapshots (${flag}) instead of fixing the code`
  const verdict = (verb, hit, at = ctx) => {
    if (!hit) return null
    const where = nameOf(resolved(hit.word, at), at)
    return hit.why
      ? `this command ${verb} ${where}, which the guard cannot check (${hit.why})`
      : `this command ${verb} the tests in ${where}`
  }
  for (let i = 0; i < words.length - 1; i++)
    if (words[i] === '>') {
      const hit = verdict('overwrites', firstTests([words[i + 1]], ctx))
      if (hit) return hit
    }
  const plain = words.filter((w, i) => !/^[<>]+$/.test(w) && !/^[<>]+$/.test(words[i - 1] ?? ''))
  const names = plain.map(base)
  const wrapped = unwrap(plain, names, ctx)
  if (wrapped.unsure) return wrapped.unsure
  const { at, fromInput } = wrapped
  let here = wrapped.here
  const name = names[at] ?? ''
  const args = plain.slice(at + 1)
  if (name === 'eval') return checkCommand(args.join(' '), here, depth + 1)
  if (SHELLS.has(name)) {
    const flagAt = args.findIndex((w) => /^-[a-z]*c[a-z]*$/i.test(w) || /^-command$/i.test(w))
    return flagAt >= 0 ? checkCommand(args.slice(flagAt + 1).join(' '), here, depth + 1) : null
  }
  const script = names.slice(at + 1).filter((n) => n !== 'run' && !n.startsWith('-'))[0] ?? ''
  const runsTests = RUNNERS.has(name) || (MANAGERS.has(name) && (script === 'test' || script.startsWith('test:')))
  const update = args.find((w) => UPDATE_FLAGS.has(w))
  if (update && runsTests) return `this command updates snapshots (${update}) instead of fixing the code`
  if (
    name === 'cargo' &&
    script === 'insta' &&
    (['accept', 'review'].includes(names[at + 2]) || args.includes('--accept'))
  )
    return 'this command accepts snapshots (cargo insta)'
  if (name === 'find') return judgeFind(args, here, fromInput)
  let verb = null
  let files = []
  if (name === 'git') {
    const git = gitCommand(args, here)
    if (git.sub === null) return `this command runs git in ${git.unsure}, a path the guard cannot resolve`
    here = git.here
    if (git.sub === 'rm' && !git.args.includes('--cached')) [verb, files] = ['deletes', operandsOf(git.args)]
    if (git.sub === 'mv') [verb, files] = ['moves', operandsOf(git.args)]
    if (git.sub === 'restore') [verb, files] = ['restores', gitPaths(git.args, true)]
    if (git.sub === 'clean') [verb, files] = ['deletes', ['.', ...gitPaths(git.args)]]
    if (['checkout', 'switch', 'reset'].includes(git.sub)) {
      const safe = GIT_SAFE[git.sub]
      const risky = git.args.some((w) => w.startsWith('-') && !safe.has(w))
      ;[verb, files] = ['restores', [...(git.sub === 'checkout' ? gitPaths(git.args) : []), ...(risky ? ['.'] : [])]]
    }
  } else if (DELETES.has(name)) [verb, files] = ['deletes', operandsOf(args)]
  else if (MOVES.has(name)) [verb, files] = ['moves or copies', operandsOf(args, true)]
  else if (REWRITES.has(name)) [verb, files] = ['rewrites', operandsOf(args)]
  else if (name === 'tee' && !args.includes('-a') && !args.includes('--append'))
    [verb, files] = ['overwrites', operandsOf(args)]
  else if (IN_PLACE.has(name) && args.some((w) => /^-[A-Za-z0-9]*i/.test(w) || w.startsWith('--in-place')))
    [verb, files] = ['rewrites', inPlaceFiles(args)]
  if (!verb) return null
  if (fromInput) {
    const found = holdsTests(here.cwd, here)
    if (found === true) return `this command ${verb} files it reads from xargs, in a folder that holds tests`
    if (found) return `this command ${verb} files it reads from xargs, which the guard cannot check (${found})`
  }
  return verdict(verb, firstTests(files, here), here)
}

const contextOf = ({ cwd = process.cwd(), root, maxEntries } = {}) => ({
  maxEntries,
  cwd: realish(path.resolve(cwd)),
  root: root ? realish(path.resolve(root)) : null
})

export function checkCommand(command, options = {}, depth = 0) {
  const ctx = options.cwd !== undefined && options.root !== undefined ? options : contextOf(options)
  if (depth > MAX_DEPTH) return 'nests commands deeper than the guard reads'
  let text = Array.isArray(command) ? command.map(String).join(' ') : String(command ?? '')
  for (let at = text.indexOf(BEGIN); at >= 0; at = text.indexOf(BEGIN)) {
    const stop = text.indexOf(END, at)
    const hit = judgePatch(text.slice(at, stop < 0 ? text.length : stop), ctx)
    if (hit) return hit
    text = `${text.slice(0, at)}\n${stop < 0 ? '' : text.slice(stop + END.length)}`
  }
  const posix = judgeCommands(text, ctx, depth)
  if (posix || !text.includes('\\')) return posix
  return judgeCommands(text.split('\\').join('/'), ctx, depth)
}

function judgeCommands(text, ctx, depth) {
  let here = ctx
  for (const words of split(text)) {
    if (['cd', 'pushd', 'chdir', 'set-location'].includes(base(words[0])) && words[1] && !words[1].startsWith('-')) {
      here = { ...here, cwd: realish(path.resolve(here.cwd, words[1])) }
      continue
    }
    const hit = judgeSegment(words, here, depth)
    if (hit) return hit
  }
  return null
}

const reason = (hit) => (hit ? `${PREFIX}${hit}. ${ASK}` : null)

export function check(command, options = {}) {
  try {
    return reason(checkCommand(command, contextOf(options)))
  } catch (error) {
    return `${PREFIX}the command could not be checked (${error?.message ?? error}). ${ASK}`
  }
}

function argsOf(value) {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

const first = (object, keys) => {
  for (const key of keys) if (typeof object?.[key] === 'string') return object[key]
  return undefined
}
const PATH_KEYS = ['file_path', 'filePath', 'path', 'absolute_path', 'target_file']
const OLD_KEYS = ['old_string', 'oldString', 'old_str', 'old_text']
const NEW_KEYS = ['new_string', 'newString', 'new_str', 'new_text']
const CONTENT_KEYS = ['content', 'file_text', 'text', 'contents']

export function toolOf(input) {
  if (!isObject(input)) return ''
  return String(input.tool_name ?? input.toolName ?? input.tool ?? '').toLowerCase()
}

export function argsOfInput(input) {
  if (!isObject(input)) return undefined
  if (input.tool_input !== undefined) return argsOf(input.tool_input)
  if (input.toolArgs !== undefined) return argsOf(input.toolArgs)
  return input.command === undefined ? undefined : { command: input.command }
}

function patchesIn(args, depth = 0) {
  if (typeof args === 'string') return args.includes(BEGIN) ? [args] : []
  if (depth > MAX_DEPTH) return []
  if (Array.isArray(args)) return args.flatMap((v) => patchesIn(v, depth + 1))
  if (!isObject(args)) return []
  return Object.values(args).flatMap((v) => patchesIn(v, depth + 1))
}

export function judgeInput(input, options = {}) {
  const ctx = contextOf(options)
  const tool = toolOf(input)
  const args = argsOfInput(input)
  if (EDIT_TOOLS.has(tool) || WRITE_TOOLS.has(tool)) {
    const file = first(args, PATH_KEYS)
    if (!file) return 'the edit names no file the guard can read'
    const full = resolved(file, ctx)
    const mode = tool === 'str_replace_editor' || tool === 'str_replace_based_edit_tool' ? args?.command : null
    if (WRITE_TOOLS.has(tool) || mode === 'create') {
      if (!testFileAt(full, ctx)) return null
      return judgeFile(file, readFileSync(full, 'utf8'), first(args, CONTENT_KEYS) ?? '', ctx)
    }
    if (Array.isArray(args?.edits)) {
      const before = args.edits.map((e) => first(e, OLD_KEYS) ?? '').join('\n')
      const after = args.edits.map((e) => first(e, NEW_KEYS) ?? '').join('\n')
      return judgeFile(file, before, after, ctx)
    }
    return judgeFile(file, first(args, OLD_KEYS) ?? '', first(args, NEW_KEYS) ?? '', ctx)
  }
  if (PATCH_TOOLS.has(tool)) {
    const patches = patchesIn(args)
    return patches.length ? checkCommand(patches.join('\n'), ctx) : 'the patch could not be read'
  }
  const command = isObject(args) ? (args.command ?? args.cmd) : args
  if (SHELL_TOOLS.has(tool) || (!tool && command !== undefined)) {
    if (typeof command !== 'string' && !Array.isArray(command)) return 'the shell command could not be read'
    return checkCommand(command, ctx)
  }
  return null
}

const real = (p) => {
  try {
    return realpathSync(p)
  } catch {
    return p
  }
}

export function readerOf(agent, input, env = {}) {
  if (agent !== 'claude' || !isObject(input) || input.transcript_path !== undefined) return agent
  if (input.tool_name === 'exec' || input.prompt_id !== undefined || env.DEVIN_PROJECT_DIR) return 'devin'
  if (input.timestamp !== undefined) return 'copilot'
  return agent
}

export function copilotWired(root) {
  try {
    const data = JSON.parse(readFileSync(path.join(root, '.github/hooks/agent-skills-test-guard.json'), 'utf8'))
    return Array.isArray(data.hooks?.preToolUse) && JSON.stringify(data.hooks.preToolUse).includes('test-guard.mjs')
  } catch {
    return false
  }
}

const silent = () => ({ code: 0, stdout: '', stderr: '' })

export function respond(agent, text) {
  if (!text) return silent()
  if (agent === 'claude')
    return {
      code: 0,
      stdout: JSON.stringify({
        hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: text }
      }),
      stderr: ''
    }
  if (agent === 'copilot')
    return {
      code: 0,
      stdout: JSON.stringify({ permissionDecision: 'ask', permissionDecisionReason: text }),
      stderr: ''
    }
  if (agent === 'devin') return { code: 2, stdout: JSON.stringify({ decision: 'block', reason: text }), stderr: text }
  return { code: 2, stdout: '', stderr: text }
}

export function main(
  argv = process.argv.slice(2),
  { stdin = () => readFileSync(0, 'utf8'), env = process.env, root = PROJECT_ROOT, cwd = process.cwd() } = {}
) {
  const value = (flag) => {
    const i = argv.indexOf(flag)
    return i >= 0 ? argv[i + 1] : undefined
  }
  const agent = value('--agent') || ''
  const direct = value('--check')
  if (direct !== undefined) {
    const text = check(direct, { cwd: value('--cwd') || cwd })
    return text ? { code: 2, stdout: '', stderr: text } : { code: 0, stdout: 'ok: no weakened test', stderr: '' }
  }
  let input
  try {
    input = JSON.parse(String(stdin() ?? '').replace(/^\uFEFF/, ''))
  } catch {
    return respond(agent, UNREADABLE)
  }
  if (!isObject(input)) return respond(agent, UNREADABLE)
  const reader = readerOf(agent, input, env)
  if (reader === 'copilot' && agent !== reader && copilotWired(root)) return silent()
  const where = typeof input.cwd === 'string' && input.cwd && existsSync(input.cwd) ? input.cwd : cwd
  let hit
  try {
    hit = judgeInput(input, { cwd: where, root })
  } catch (error) {
    hit = `the change could not be checked (${error?.message ?? error})`
  }
  return respond(reader, reason(hit))
}

const entry = process.argv[1] ? real(path.resolve(process.argv[1])) : ''
if (entry && entry === real(self)) {
  let r
  try {
    r = main()
  } catch (error) {
    const i = process.argv.indexOf('--agent')
    r = respond(
      i >= 0 ? process.argv[i + 1] : '',
      `${PREFIX}the change could not be checked (${error?.message ?? error}). ${ASK}`
    )
  }
  if (r.stdout) process.stdout.write(`${r.stdout}\n`)
  if (r.stderr) process.stderr.write(`${r.stderr}\n`)
  process.exitCode = r.code
}
