#!/usr/bin/env node
/*
 * Delete guard for coding agents: a hook that reads the shell command an agent is about to run and, when it is a
 * dangerous delete, makes the agent ask the person instead of running it. Dangerous means a recursive or forced delete
 * of the file system root, the home folder (or a folder above it), a .git folder, anything outside the project, the
 * whole project, a path the guard cannot resolve (a variable, a command or process substitution, $'..' strings, input
 * from xargs, a relative path after a cd to an unknown folder), or a delete that takes BULK or more tracked files at
 * once (counted with git ls-files, also for find with a filter and -delete; a filter git cannot count by, such as
 * -mtime, counts every tracked file it may reach); also git clean with --force, a git alias defined on the command line, rsync
 * --delete into those places, deletes inside inline code (node -e, python -c and their like, including code that
 * starts a process whose command deletes) and the same commands nested in sh -c, eval, env -S, cmd /c or PowerShell
 * -Command and -EncodedCommand. Plain deletes of a few files inside the project pass.
 * It also asks before work or data is lost that no commit gives back: git reset --hard, checkout and restore of files,
 * switch --force, stash clear and drop, and worktree remove --force, only when git status shows changes that would be
 * lost, and with their number (a restored deleted file loses nothing); and, always, commands that delete Docker volumes,
 * drop or reset a database, or destroy infrastructure (DATA_LOSS). The state is read before the whole line runs.
 * The guard fails closed: an option of a delete command it does not know counts as recursive and forced, a wrapper
 * (sudo, env, nice, timeout, xargs and their like) is looked through with its option values, and an error during the
 * analysis asks. The command is split by a small POSIX-style tokenizer (quotes, backslash escapes, ; && || | and
 * newlines, redirects, cd and git -C); a word is also judged with its backslashes kept, for Windows paths. Nothing from
 * the command becomes a regular expression or is run; git is started by its absolute path through launch.mjs with the
 * arguments as an array. Paths are compared in their real, long form (fs.realpathSync.native, so a Windows 8.3 short
 * name such as RUNNER~1 and the long name Git prints are one folder; a path that does not exist yet is resolved from
 * its nearest existing parent) and, on Windows, without regard to case.
 * `agent-skills hooks install --agent-guard` copies this file and launch.mjs into .agents/hooks/ of a project and wires
 * it into each agent, which answers in that agent's own format: --agent claude, cursor, copilot and antigravity print an
 * "ask" decision (Cursor and Antigravity also print an explicit allow when the command passes, since Cursor's
 * failClosed treats no output as a failure); devin prints `decision: block` and exits 2; cline prints
 * `{"cancel": true}`; codex, gemini, kiro and augment (and no --agent) print the reason on stderr and exit 2. The
 * shell command is read from every documented input shape: tool_input.command, Copilot's toolArgs, Antigravity's
 * toolCall.args.CommandLine, Cline's preToolUse.parameters.command and Cursor's command.
 * Copilot and Devin also run the hooks of .claude/settings.json. When the Claude entry is run by one of them (told apart
 * by the input: no transcript_path, plus Copilot's timestamp or Devin's exec tool, prompt_id or DEVIN_PROJECT_DIR), it
 * stays silent if that agent's own entry is wired for its shell tool (Devin's matcher must cover `exec`), so the
 * person sees one prompt, and otherwise answers in that agent's format. The OpenCode plugin imports check() and throws
 * the reason. The project boundary comes from the workspace, not from a working folder the model chose: when
 * Antigravity's toolCall.args.Cwd sets the folder of the command, the project is the workspace path of the input or,
 * without one, the project this copy of the guard was installed into.
 * Fails closed: hook input that is empty, not JSON or not an object, a shell tool without a readable command, input
 * with neither a tool name nor a command (Cursor's shell event without its command, `{}`), and an error during the
 * analysis all ask (or block where the agent has no ask).
 * Usage: node delete-guard.mjs --agent <claude|codex|antigravity|gemini|cursor|copilot|devin|kiro|augment|cline>
 *          < hook-input.json
 *        node delete-guard.mjs --check "<command>" [--cwd <dir>]
 */

import { existsSync, readFileSync, realpathSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runSync } from './launch.mjs'

const self = fileURLToPath(import.meta.url)
const PROJECT_ROOT = path.resolve(path.dirname(self), '..', '..')

export const BULK = 20
const DELETE_COMMANDS = new Set(['rm', 'remove-item', 'ri', 'del', 'erase', 'rd', 'rmdir', 'unlink', 'shred'])
const WINDOWS_DELETES = new Set(['del', 'erase', 'rd', 'rmdir'])
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'pwsh', 'powershell', 'cmd'])
const WRAPPER_VALUES = {
  sudo: ['-u', '-g', '-C', '-h', '-p', '-r', '-t', '-U', '-D', '-R', '-T'],
  doas: ['-u', '-C'],
  command: [],
  builtin: [],
  exec: ['-a'],
  nice: ['-n'],
  ionice: ['-c', '-n', '-p'],
  nohup: [],
  time: ['-f', '-o'],
  env: ['-u', '-C', '-S'],
  timeout: ['-k', '-s'],
  stdbuf: ['-i', '-o', '-e'],
  chronic: [],
  caffeinate: ['-t', '-w'],
  xargs: ['-n', '-L', '-P', '-I', '-d', '-a', '-s', '-E', '-l', '-i']
}
const INTERPRETERS = new Set(['node', 'nodejs', 'bun', 'deno', 'python', 'python3', 'perl', 'ruby', 'php', 'osascript'])
const INLINE_LETTERS = ['e', 'c', 'p', 'E', 'r']
const DELETE_CALLS = [
  'rmSync',
  'rmdirSync',
  'unlinkSync',
  'fs.rm(',
  '.rm(',
  'rimraf',
  'rmtree',
  'remove_tree',
  'os.remove',
  'os.unlink',
  'unlink(',
  'FileUtils.rm',
  'Remove-Item'
]
const SPAWN_CALLS = [
  'system(',
  'exec(',
  'execSync',
  'execFileSync',
  'spawn',
  'subprocess',
  'popen',
  'Popen',
  'child_process',
  'shell_exec',
  'passthru',
  'Process.Start',
  'Start-Process',
  'do shell script',
  '`',
  '%x'
]
const KNOWN_LONG = [
  '--verbose',
  '--interactive',
  '--dir',
  '--one-file-system',
  '--preserve-root',
  '--help',
  '--version',
  '--cached',
  '--quiet',
  '--dry-run',
  '--ignore-unmatch',
  '--sparse'
]
const KNOWN_SHORT = new Set(['f', 'i', 'I', 'r', 'R', 'd', 'v', 'n', 'q'])
const POWERSHELL_KNOWN = ['-verbose', '-whatif', '-confirm']
const POWERSHELL_VALUES = ['-erroraction', '-include', '-exclude', '-filter', '-credential', '-stream']
const WINDOWS_KNOWN = new Set(['/p', '/a'])
const FIND_FILTERS = new Set([
  ...['-name', '-iname', '-path', '-ipath', '-wholename', '-iwholename', '-regex', '-iregex', '-newer', '-mtime', '-mmin'],
  ...['-atime', '-amin', '-ctime', '-cmin', '-size', '-empty']
])
const FIND_NAMES = new Set(['-name', '-iname'])
const FIND_PATHS = new Set(['-path', '-ipath', '-wholename', '-iwholename'])
const GIT_VALUES = new Set(['--git-dir', '--work-tree', '--namespace', '--super-prefix', '--attr-source'])
const VOLUMES = 'deletes Docker volumes with the data in them'
const DATABASE = 'drops or empties a database'
const INFRASTRUCTURE = 'destroys infrastructure with the data in it'
const DATA_LOSS = [
  { words: ['docker podman', 'compose', 'down'], flag: /^(?:-[a-z]*v[a-z]*|--volumes)$/, what: VOLUMES },
  { words: ['docker-compose podman-compose', 'down'], flag: /^(?:-[a-z]*v[a-z]*|--volumes)$/, what: VOLUMES },
  { words: ['docker podman', 'volume', 'rm remove prune'], what: VOLUMES },
  { words: ['docker podman', 'system', 'prune'], flag: /^--volumes$/, what: VOLUMES },
  { words: ['dropdb'], what: DATABASE },
  { words: ['mysqladmin', 'drop'], what: DATABASE },
  { words: ['redis-cli', 'flushall flushdb'], what: DATABASE },
  { words: ['prisma', 'migrate', 'reset'], what: DATABASE },
  { words: ['prisma', 'db', 'push'], flag: /^--force-reset$/, what: DATABASE },
  { words: ['supabase', 'db', 'reset'], what: DATABASE },
  { words: ['artisan', 'migrate:fresh migrate:refresh migrate:reset db:wipe'], what: DATABASE },
  { words: ['rails rake', 'db:drop db:reset db:purge db:migrate:reset'], what: DATABASE },
  { words: ['manage.py', 'flush reset_db'], what: DATABASE },
  { words: ['sequelize sequelize-cli', 'db:drop'], what: DATABASE },
  { words: ['typeorm', 'schema:drop'], what: DATABASE },
  { words: ['terraform tofu terragrunt pulumi cdk', 'destroy'], what: INFRASTRUCTURE },
  { words: ['terraform tofu terragrunt', 'apply'], flag: /^--?destroy(?:=true)?$/, what: INFRASTRUCTURE }
].map(({ words, ...rest }) => ({ ...rest, words: words.map((names) => names.split(' ')) }))
const SQL_CLIENTS = new Set(['psql', 'mysql', 'mariadb', 'sqlite3', 'sqlcmd'])
const SQL_LOSS = /\b(?:drop\s+(?:database|schema|table)|truncate)\b/i
const SCRIPT_RUNNERS = new Set(['npm', 'pnpm', 'yarn', 'bun'])
const RUNNERS = new Set([
  ...['npx', 'bunx', 'npm', 'pnpm', 'yarn', 'bun', 'docker', 'podman', 'docker-compose', 'podman-compose', 'kubectl'],
  ...['php', 'sail', 'python', 'python3', 'poetry', 'uv', 'pipenv', 'bundle']
])
const DATA_NAMES = new Set([...DATA_LOSS.flatMap(({ words }) => words[0]), ...SQL_CLIENTS, ...RUNNERS])
const SHELL_TOOLS = new Set([
  'bash',
  'powershell',
  'shell',
  'run_shell_command',
  'run_command',
  'exec',
  'exec_command',
  'execute_bash',
  'execute_cmd',
  'execute_command',
  'launch-process',
  'local_shell',
  'shell_command',
  'terminal'
])
const SEPARATORS = new Set([';', '&', '|', '\n', '\r'])
const NAME_START = /[A-Za-z_]/
const NAME_CHAR = /[A-Za-z0-9_]/
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/
const DRIVE = /^[A-Za-z]:/
const SHORT_CLUSTER = /^-[A-Za-z]+$/
const MAX_DEPTH = 6
const MAX_WRAPPED_CANDIDATES = 64
const UNKNOWN = Symbol('unknown folder')

const WINDOWS = process.platform === 'win32'
const realOf = realpathSync.native ?? realpathSync

let realCache = null

const real = (p) => {
  if (realCache?.has(p)) return realCache.get(p)
  const found = resolveReal(p)
  realCache?.set(p, found)
  return found
}

const resolveReal = (p) => {
  const rest = []
  let at = p
  for (;;) {
    try {
      return path.join(realOf(at), ...rest)
    } catch {
      const up = path.dirname(at)
      if (up === at) return p
      rest.unshift(path.basename(at))
      at = up
    }
  }
}

const fold = (p) => (WINDOWS ? p.toLowerCase() : p)
const same = (a, b) => fold(a) === fold(b)

const inside = (child, parent) => {
  const rel = path.relative(fold(parent), fold(child))
  return rel !== '' && rel.split(path.sep)[0] !== '..' && !path.isAbsolute(rel)
}

const prefixOf = (full, given, min) => given.length >= min && full.startsWith(given)

function closing(text, start, open, close) {
  let depth = 1
  for (let i = start; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === open) depth++
    else if (text[i] === close && --depth === 0) return i
  }
  return text.length
}

function quoteEnd(text, start, quote) {
  for (let i = start; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === quote) return i
  }
  return text.length
}

export function tokenize(line, vars = {}) {
  const segments = []
  const inner = []
  let words = []
  let word = null
  let skipNext = false
  const cur = () => (word ??= { text: '', raw: '', glob: false, dynamic: false })
  const add = (text, raw = text) => {
    const w = cur()
    w.text += text
    w.raw += raw
  }
  const push = () => {
    if (word && skipNext) skipNext = false
    else if (word) words.push(word)
    word = null
  }
  const end = () => {
    push()
    skipNext = false
    if (words.length) segments.push(words)
    words = []
  }
  const variable = (name) => {
    if (Object.hasOwn(vars, name)) add(vars[name])
    else cur().dynamic = true
  }
  const expand = (i, quoted) => {
    const next = line[i + 1]
    if (next === '(') {
      const stop = closing(line, i + 2, '(', ')')
      inner.push(line.slice(i + 2, stop))
      cur().dynamic = true
      return stop
    }
    if (next === '{') {
      const stop = closing(line, i + 2, '{', '}')
      variable(line.slice(i + 2, stop))
      return stop
    }
    if (!quoted && (next === "'" || next === '"')) {
      const stop = quoteEnd(line, i + 2, next)
      cur().dynamic = true
      add(line.slice(i + 2, stop))
      return stop
    }
    if (next && NAME_START.test(next)) {
      let j = i + 1
      while (j < line.length && NAME_CHAR.test(line[j])) j++
      variable(line.slice(i + 1, j))
      return j - 1
    }
    if (next && '?#@*!$-0123456789'.includes(next)) {
      cur().dynamic = true
      return i + 1
    }
    add('$')
    return i
  }
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (c === '\\' && i + 1 < line.length) {
      if (line[i + 1] !== '\n') add(line[i + 1], `\\${line[i + 1]}`)
      i++
    } else if (c === "'") {
      const stop = line.indexOf("'", i + 1)
      const j = stop < 0 ? line.length : stop
      add(line.slice(i + 1, j))
      i = j
    } else if (c === '"') {
      const w = cur()
      let j = i + 1
      for (; j < line.length && line[j] !== '"'; j++) {
        if (line[j] === '\\' && j + 1 < line.length && '$`"\\\n'.includes(line[j + 1])) add(line[++j])
        else if (line[j] === '$') j = expand(j, true)
        else if (line[j] === '`') {
          const stop = line.indexOf('`', j + 1)
          inner.push(line.slice(j + 1, stop < 0 ? line.length : stop))
          w.dynamic = true
          j = stop < 0 ? line.length : stop
        } else add(line[j])
      }
      i = j
    } else if (c === '$') i = expand(i, false)
    else if (c === '`') {
      const stop = line.indexOf('`', i + 1)
      inner.push(line.slice(i + 1, stop < 0 ? line.length : stop))
      cur().dynamic = true
      i = stop < 0 ? line.length : stop
    } else if ((c === '<' || c === '>') && line[i + 1] === '(') {
      const stop = closing(line, i + 2, '(', ')')
      inner.push(line.slice(i + 2, stop))
      cur().dynamic = true
      i = stop
    } else if (c === '~' && !word && (i + 1 === line.length || '/ \t;&|'.includes(line[i + 1])) && vars.HOME) {
      add(vars.HOME, '~')
    } else if (c === ' ' || c === '\t') push()
    else if (c === '<' || c === '>' || (c === '&' && line[i + 1] === '>')) {
      if (word && !skipNext && /^\d+$/.test(word.text)) word = null
      push()
      while ('<>&|'.includes(line[i + 1] ?? ' ')) i++
      if (line[i] === '&' && /\d|-/.test(line[i + 1] ?? '')) i++
      else skipNext = true
    } else if (SEPARATORS.has(c)) {
      end()
      if ((c === '&' || c === '|') && line[i + 1] === c) i++
    } else if ((c === '(' || c === ')') && !word) end()
    else if (c === '{' && !word && ' \t\n'.includes(line[i + 1] ?? ' ')) end()
    else if (c === '}' && !word && ' \t\n;&|)'.includes(line[i + 1] ?? ' ')) end()
    else {
      if (c === '*' || c === '?' || c === '[') cur().glob = true
      add(c)
    }
  }
  end()
  return { segments, inner }
}

const commandName = (text) =>
  path.win32
    .basename(text)
    .toLowerCase()
    .replace(/\.(exe|cmd|bat)$/, '')

const plain = (text) => ({ text, raw: text, glob: false, dynamic: false })

function unwrap(words) {
  let i = 0
  let xargs = false
  let wrapped = false
  const extra = []
  while (i < words.length) {
    const t = words[i].text
    const name = commandName(t)
    if (ASSIGNMENT.test(t)) {
      i++
      continue
    }
    if (!Object.hasOwn(WRAPPER_VALUES, name)) break
    wrapped = true
    if (name === 'xargs') xargs = true
    const values = WRAPPER_VALUES[name]
    i++
    while (i < words.length) {
      const w = words[i].text
      if (w === '--') {
        i++
        break
      }
      if (ASSIGNMENT.test(w) && name === 'env') i++
      else if (w.startsWith('-')) {
        if (name === 'env' && (w === '-S' || w.startsWith('--split-string'))) {
          const value = w.includes('=') ? w.slice(w.indexOf('=') + 1) : (words[i + 1]?.text ?? '')
          extra.push(value)
        }
        i += values.includes(w) ? 2 : 1
      } else break
    }
    if (name === 'timeout' && i < words.length && /^\d/.test(words[i].text)) i++
  }
  return { words: words.slice(i), xargs, wrapped, extra }
}

function deleteFlags(name, args) {
  const flags = { recursive: false, force: false, unknown: '', targets: [], noPreserveRoot: false }
  const windows = WINDOWS_DELETES.has(name)
  const powershell = name === 'remove-item' || name === 'ri'
  let options = true
  for (let i = 0; i < args.length; i++) {
    const w = args[i]
    const t = w.text
    const lower = t.toLowerCase()
    if (!options || t === '-' || !(t.startsWith('-') || (windows && /^\/[a-z]/i.test(t)))) {
      if (options && t === '--') options = false
      else flags.targets.push(w)
      continue
    }
    if (t === '--') {
      options = false
      continue
    }
    if (windows && t.startsWith('/')) {
      const opt = lower.slice(0, 2)
      if (opt === '/s') flags.recursive = true
      else if (opt === '/q' || opt === '/f') flags.force = true
      else if (!WINDOWS_KNOWN.has(opt)) flags.unknown = t
      continue
    }
    if (lower.startsWith('--')) {
      const name2 = lower.split('=')[0]
      if (prefixOf('--recursive', name2, 3)) flags.recursive = true
      else if (prefixOf('--force', name2, 3)) flags.force = true
      else if (prefixOf('--no-preserve-root', name2, 5)) flags.noPreserveRoot = true
      else if (!KNOWN_LONG.some((k) => prefixOf(k, name2, 4))) flags.unknown = t
      continue
    }
    if (prefixOf('-recurse', lower, 3)) flags.recursive = true
    else if (prefixOf('-force', lower, 3)) flags.force = true
    else if (prefixOf('-literalpath', lower, 3) || prefixOf('-path', lower, 3)) {
      if (args[i + 1]) flags.targets.push(args[++i])
    } else if (POWERSHELL_VALUES.some((k) => prefixOf(k, lower, 3))) i++
    else if (POWERSHELL_KNOWN.some((k) => prefixOf(k, lower, 3))) continue
    else if (powershell && SHORT_CLUSTER.test(t) && t.length > 2) flags.unknown = t
    else
      for (const ch of t.slice(1)) {
        if (ch === 'r' || ch === 'R') flags.recursive = true
        else if (ch === 'f') flags.force = true
        else if (!KNOWN_SHORT.has(ch)) flags.unknown = t
      }
  }
  return flags
}

function findDelete(args) {
  const roots = []
  let i = 0
  while (i < args.length && ['-H', '-L', '-P'].includes(args[i].text)) i++
  while (i < args.length && !/^[-(!]/.test(args[i].text)) roots.push(args[i++])
  const words = args.slice(i)
  const rest = words.map((w) => w.text)
  const exec = rest.findIndex((t) => ['-exec', '-execdir', '-ok', '-okdir'].includes(t))
  const isExec = exec >= 0 && DELETE_COMMANDS.has(commandName(rest[exec + 1] ?? ''))
  if (!rest.includes('-delete') && !isExec) return null
  const selective = rest.some((t) => FIND_FILTERS.has(t))
  const onlyEmpty = !isExec && rest.some((t, at) => t === '-type' && rest[at + 1] === 'd')
  return { roots: roots.length ? roots : [plain('.')], selective: selective || onlyEmpty, filters: onlyEmpty ? [] : findFilters(words) }
}

function findFilters(words) {
  const found = []
  let branch = null
  let isNegated = false
  const close = () => {
    if (branch?.isPrune) branch = null
    if (branch) found.push(branch.filter ?? { any: true })
    branch = null
  }
  for (let i = 0; i < words.length; i++) {
    const t = words[i].text
    if (t === '-o' || t === '-or' || t === ',') close()
    branch ??= {}
    if (t === '-prune') branch.isPrune = true
    if (t === '!' || t === '-not') isNegated = true
    else if (t !== '(' && t !== ')') {
      const value = words[i + 1]
      const isPath = FIND_PATHS.has(t)
      if (value && !value.dynamic && !isNegated && (isPath || FIND_NAMES.has(t)))
        branch.filter ??= { isPath, isAnyCase: t.startsWith('-i'), pattern: value.text }
      isNegated = false
    }
  }
  close()
  return found
}

const literalGlob = (text) => text.replace(/[*?[\]\\]/g, '\\$&')

function findSpecs(filters, rel, from) {
  const dir = rel === '.' ? '' : `${literalGlob(rel)}/`
  const specs = []
  for (const { any, isPath, isAnyCase, pattern } of filters) {
    const magic = isAnyCase ? 'icase,' : ''
    if (any) specs.push(`:(literal)${rel}`)
    else if (!isPath) specs.push(`:(${magic}glob)${dir}**/${pattern}`, `:(${magic}glob)${dir}**/${pattern}/**`)
    else if (pattern.startsWith('*')) specs.push(`:(${magic}top)${pattern}`, `:(${magic}top)${pattern.replace(/^\*+\/?/, '') || '*'}`)
    else specs.push(`:(${magic}top)${from ? `${literalGlob(from)}/` : ''}${pattern.replace(/^(?:\.\/)+/, '')}`)
  }
  return specs
}

function gitTracked(root, specs) {
  if (!specs.length) return 0
  const r = runSync('git', ['-C', root, 'ls-files', '-z', '--', ...specs], {
    cwd: root,
    project: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 20000,
    stdio: ['ignore', 'pipe', 'ignore']
  })
  if (r.error || r.status !== 0 || typeof r.stdout !== 'string') return BULK
  return r.stdout.split('\0').filter(Boolean).length
}

function gitLines(cwd, args) {
  const r = runSync('git', ['--no-optional-locks', '-c', 'core.fsmonitor=false', '-C', cwd, ...args], {
    cwd,
    project: cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 20000,
    stdio: ['ignore', 'pipe', 'ignore']
  })
  if (r.error || typeof r.stdout !== 'string') return null
  return r.status === 0 ? r.stdout.split(/[\0\n]/).filter(Boolean) : []
}

function unsavedFiles(cwd, specs, { isIndexLost = false, isUntrackedLost = false } = {}) {
  const lines = gitLines(cwd, ['status', '--porcelain', '-z', `--untracked-files=${isUntrackedLost ? 'all' : 'no'}`, '--', ...specs])
  if (!lines) return null
  let count = 0
  for (let i = 0; i < lines.length; i++) {
    const [index, folder] = lines[i]
    if ('RC'.includes(index) || 'RC'.includes(folder)) i++
    if (!(isIndexLost ? ' D' : ' DU').includes(folder) || (isIndexLost && !' D'.includes(index))) count++
  }
  return count
}

function gitRoot(cwd) {
  const r = runSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], {
    cwd,
    project: cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore']
  })
  return r.status === 0 && typeof r.stdout === 'string' && r.stdout.trim() ? real(path.resolve(r.stdout.trim())) : null
}

function judgePath(text, w, strong, ctx, cwd, recursive, specs, selective = false) {
  let base = text
  let glob = false
  if (w.glob) {
    const first = Math.min(...['*', '?', '['].map((g) => (text.includes(g) ? text.indexOf(g) : text.length)))
    const slash = Math.max(text.lastIndexOf('/', first), text.lastIndexOf('\\', first))
    glob = true
    base = slash < 0 ? '.' : text.slice(0, slash) || '/'
  }
  if (DRIVE.test(base) && path.sep === '/')
    return strong ? `a recursive or forced delete outside the project (${w.raw || text})` : null
  if (cwd === UNKNOWN && !path.isAbsolute(base) && !DRIVE.test(base))
    return strong ? `a recursive or forced delete of ${text} after a cd to a folder the guard cannot resolve` : null
  const abs = real(path.resolve(cwd === UNKNOWN ? ctx.root : cwd, base))
  const parts = path.relative(ctx.root, abs).split(path.sep)
  if (strong) {
    if (path.parse(abs).root === abs) return 'a recursive or forced delete of the file system root'
    if (ctx.home && (same(abs, ctx.home) || inside(ctx.home, abs)))
      return `a recursive or forced delete of the home folder (${text})`
    if (parts.includes('.git') || path.basename(abs) === '.git') return `a recursive or forced delete of a .git folder (${text})`
    if (!same(abs, ctx.root) && !inside(abs, ctx.root)) return `a recursive or forced delete outside the project (${text})`
    if (same(abs, ctx.root) && !selective)
      return glob
        ? `a recursive or forced delete of everything in the project (${text})`
        : 'a recursive or forced delete of the whole project'
  }
  if (same(abs, ctx.root) || inside(abs, ctx.root)) {
    const rel = path.relative(ctx.root, abs).split(path.sep).join('/')
    if (glob) {
      const rest = text.slice(base === '.' ? 0 : base.length + 1).split('\\').join('/')
      specs.push(`:(glob)${rel ? `${rel}/` : ''}${rest}`)
      if (recursive) specs.push(`:(glob)${rel ? `${rel}/` : ''}${rest}/**`)
    } else specs.push(`:(literal)${rel || '.'}`)
  }
  return null
}

function judgeTargets(targets, { recursive, force, unknown, xargs, selective = false, filters }, ctx, cwd) {
  const strong = recursive || force || Boolean(unknown)
  if (xargs && (strong || targets.length === 0)) return 'a delete of paths read from xargs input'
  const specs = []
  for (const w of targets) {
    if (!w.text && !w.dynamic) continue
    if (w.dynamic) {
      if (strong) return `a recursive or forced delete of a path the guard cannot resolve ("${w.raw || w.text || '$…'}")`
      continue
    }
    const texts = [...new Set([w.text, w.raw].filter(Boolean))]
    for (const text of texts) {
      const hit = judgePath(text, w, strong, ctx, cwd, recursive, specs, selective)
      if (hit) return unknown && !recursive && !force ? `${hit} (the option ${unknown} is one the guard does not know)` : hit
    }
  }
  if (ctx.git && specs.length) {
    const literal = ':(literal)'
    const from = cwd === UNKNOWN ? '' : path.relative(ctx.root, cwd).split(path.sep).join('/')
    const counted = selective
      ? specs.flatMap((s) => (s.startsWith(literal) ? findSpecs(filters, s.slice(literal.length), from) : [s]))
      : specs
    const count = counted.length ? ctx.count([...new Set(counted)]) : 0
    const isUpperBound = selective && filters.some(({ any }) => any)
    if (count >= BULK) return `a delete of ${isUpperBound ? 'up to ' : ''}${count} tracked files at once`
  }
  return null
}

function shellFlag(name, args) {
  for (let i = 0; i < args.length; i++) {
    const lower = args[i].text.toLowerCase()
    if (name === 'cmd') {
      if (['/c', '/k', '/r'].includes(lower)) return { code: args.slice(i + 1).map((w) => w.text).join(' ') }
      continue
    }
    if (name === 'pwsh' || name === 'powershell') {
      if (lower === '-e' || lower === '-ec' || prefixOf('-encodedcommand', lower, 3)) {
        let decoded = ''
        try {
          decoded = Buffer.from(args[i + 1]?.text ?? '', 'base64').toString('utf16le')
        } catch {
          decoded = ''
        }
        return decoded ? { code: decoded } : { unknown: true }
      }
      if (prefixOf('-command', lower, 2) || lower === '/c')
        return { code: args.slice(i + 1).map((w) => w.text).join(' ') }
      continue
    }
    if (/^-[a-z]*c[a-z]*$/i.test(args[i].text)) return { code: args[i + 1]?.text ?? '' }
    if (lower === '--command') return { code: args[i + 1]?.text ?? '' }
  }
  return null
}

function inlineCode(args) {
  const codes = []
  for (let i = 0; i < args.length; i++) {
    const t = args[i].text
    if (t === 'eval' && i === 0) codes.push(args[i + 1]?.text ?? '')
    else if (t.startsWith('--eval=') || t.startsWith('--print=')) codes.push(t.slice(t.indexOf('=') + 1))
    else if (t === '--eval' || t === '--print') codes.push(args[i + 1]?.text ?? '')
    else if (SHORT_CLUSTER.test(t) && INLINE_LETTERS.some((l) => t.slice(1).includes(l))) codes.push(args[i + 1]?.text ?? '')
  }
  return codes
}

function literals(code) {
  const out = []
  for (let i = 0; i < code.length; i++) {
    const q = code[i]
    if (q !== '"' && q !== "'" && q !== '`') continue
    const stop = quoteEnd(code, i + 1, q)
    out.push(code.slice(i + 1, stop))
    i = stop
  }
  return out
}

function judgeCode(name, code, ctx, depth) {
  const call = DELETE_CALLS.find((c) => code.includes(c))
  if (call) return `a delete inside inline ${name} code (${call})`
  const spawn = SPAWN_CALLS.find((c) => code.includes(c))
  if (!spawn) return null
  for (const text of literals(code)) {
    if (DELETE_COMMANDS.has(commandName(text.trim().split(/\s+/)[0] ?? ''))) {
      const hit = analyze(text, { ...ctx }, depth + 1)
      if (hit) return `${hit}, started from inline ${name} code`
      if (!text.trim().includes(' ')) return `a delete command started from inline ${name} code (${text.trim()})`
    } else {
      const hit = analyze(text, { ...ctx }, depth + 1)
      if (hit) return `${hit}, started from inline ${name} code`
    }
  }
  return null
}

const filesOf = (count) => (count === null ? 'files the guard could not count' : count === 1 ? '1 file' : `${count} files`)

function gitLoss(sub, rest, cwd) {
  const dashes = rest.findIndex((w) => w.text === '--')
  const before = dashes < 0 ? rest : rest.slice(0, dashes)
  const after = dashes < 0 ? [] : rest.slice(dashes + 1)
  const options = []
  const names = []
  for (let i = 0; i < before.length; i++) {
    const t = before[i].text
    if (!t.startsWith('-') || t === '-') names.push(before[i])
    else {
      options.push(t)
      if (sub === 'restore' && ['-s', '--source'].includes(t)) i++
    }
  }
  const has = (long, short) =>
    options.some((t) => prefixOf(long, t.split('=')[0], 5) || (short && SHORT_CLUSTER.test(t) && t.includes(short)))
  const lost = (specs, how, folder = cwd) => {
    const what = `git ${sub}${sub === 'worktree' ? ' remove --force' : ''}`
    if (folder === UNKNOWN) return `${what} in a folder the guard cannot resolve, where unsaved changes may be lost`
    const count = unsavedFiles(folder, specs.some((w) => w.dynamic) ? [] : specs.map((w) => w.text), how)
    return count === 0 ? null : `${what} would lose changes in ${filesOf(count)} that no commit holds`
  }
  const everything = { isIndexLost: true }
  if (sub === 'reset') return has('--hard') || has('--merge') ? lost([], everything) : null
  if (sub === 'switch') return has('--force', 'f') || has('--discard-changes') ? lost([], everything) : null
  if (sub === 'restore') {
    const isStaged = has('--staged', 'S')
    if (has('--patch', 'p') || (isStaged && !has('--worktree', 'W'))) return null
    return lost([...names, ...after], { isIndexLost: isStaged })
  }
  if (sub === 'checkout') {
    if (has('--patch', 'p')) return null
    const isNew = options.some((t) => /^-[bB]$/.test(t) || prefixOf('--orphan', t, 5))
    const isRef = (w) => {
      if (w.dynamic || cwd === UNKNOWN) return !w.glob && w.text !== '.'
      return gitLines(cwd, ['rev-parse', '--verify', '--quiet', `${w.text}^{commit}`])?.length !== 0
    }
    const hasTree = dashes < 0 ? names.length > 1 && isRef(names[0]) : names.length > 0
    const paths = isNew ? [] : dashes < 0 ? names.slice(hasTree ? 1 : 0) : after
    const isBranch = dashes < 0 && !hasTree && paths.length === 1 && isRef(paths[0])
    if (!paths.length || isBranch) return has('--force', 'f') ? lost([], everything) : null
    return lost(paths, { isIndexLost: hasTree })
  }
  if (sub === 'worktree') {
    if (names[0]?.text !== 'remove' || !names[1] || !has('--force', 'f')) return null
    const isKnown = !names[1].dynamic && (cwd !== UNKNOWN || path.isAbsolute(names[1].text))
    const folder = isKnown ? path.resolve(cwd === UNKNOWN ? '/' : cwd, names[1].text) : UNKNOWN
    return isKnown && !existsSync(folder) ? null : lost([], { isIndexLost: true, isUntrackedLost: true }, folder)
  }
  if (sub === 'stash' && ['clear', 'drop'].includes(names[0]?.text)) {
    const saved = cwd === UNKNOWN ? null : gitLines(cwd, ['stash', 'list', '--format=%H'])
    if (saved && !saved.length) return null
    const isAll = names[0].text === 'clear' && saved?.length !== 1
    return `git stash ${names[0].text} deletes ${isAll ? `${saved?.length ?? 'the'} saved stashes` : 'a saved stash'} for good`
  }
  return null
}

function scriptLoss(texts) {
  const names = texts.slice(1).filter((t) => !t.startsWith('-'))
  const script = ['run', 'run-script'].includes(names[0]) ? names[1] : names[0]
  const parts = (script ?? '').toLowerCase().split(/[:_-]/)
  const isDatabase = parts.some((part) => ['db', 'database'].includes(part))
  return isDatabase && parts.some((part) => ['reset', 'drop', 'wipe', 'fresh', 'nuke'].includes(part)) ? script : null
}

function lossAt(texts) {
  const name = commandName(texts[0])
  if (SQL_CLIENTS.has(name) && texts.some((t) => SQL_LOSS.test(t))) return `a ${name} command that ${DATABASE}`
  const script = SCRIPT_RUNNERS.has(name) ? scriptLoss(texts) : null
  if (script) return `the script ${script}, whose name says it ${DATABASE}`
  for (const { words, flag, what } of DATA_LOSS) {
    if (!words[0].includes(name) || (flag && !texts.some((t) => flag.test(t)))) continue
    const said = [name]
    for (const t of texts.slice(1)) if (words[said.length]?.includes(t.toLowerCase())) said.push(t)
    if (said.length === words.length) return `${said.join(' ')}, which ${what}`
  }
  return null
}

function dataLoss(words) {
  const texts = words.map((w) => w.text)
  if (!DATA_NAMES.has(commandName(texts[0])) || texts.some((t) => ['--help', '--dry-run'].includes(t))) return null
  const isRunner = RUNNERS.has(commandName(texts[0]))
  let tried = 0
  for (let i = 0; i < (isRunner ? texts.length : 1) && tried < MAX_WRAPPED_CANDIDATES; i++) {
    const name = commandName(texts[i])
    if (i > 0 && SHELLS.has(name)) {
      const code = shellFlag(name, words.slice(i + 1))?.code
      const inner = code ? tokenize(code).segments.map((part) => unwrap(part).words) : []
      return inner.filter((part) => part.length).reduce((hit, part) => hit ?? dataLoss(part), null)
    }
    if (!DATA_NAMES.has(name)) continue
    tried++
    const hit = lossAt(texts.slice(i))
    if (hit) return hit
  }
  return null
}

const INTERESTING = (name) =>
  DELETE_COMMANDS.has(name) ||
  DATA_NAMES.has(name) ||
  SHELLS.has(name) ||
  INTERPRETERS.has(name.replace(/\d+(\.\d+)*$/, '')) ||
  ['find', 'git', 'rsync', 'eval'].includes(name)

function analyzeSegment(raw, ctx, depth) {
  const { words, xargs, wrapped, extra } = unwrap(raw)
  for (const code of extra) {
    const hit = analyze(code, ctx, depth + 1)
    if (hit) return hit
  }
  if (!words.length) return null
  const hit = analyzeCommand(words, xargs, ctx, depth)
  if (hit || !wrapped) return hit
  let tried = 0
  for (let j = 1; j < words.length; j++) {
    if (!INTERESTING(commandName(words[j].text))) continue
    if (++tried > MAX_WRAPPED_CANDIDATES) return 'a wrapped command with more parts than the guard reads'
    const later = analyzeCommand(words.slice(j), xargs, ctx, depth)
    if (later) return later
  }
  return null
}

function analyzeCommand(words, xargs, ctx, depth) {
  const name = commandName(words[0].text)
  const args = words.slice(1)
  if (name === 'cd' || name === 'pushd' || name === 'set-location' || name === 'sl' || name === 'chdir') {
    const target = args.find((w) => !w.text.startsWith('-') || w.text === '-')
    if (!target) ctx.cwd = ctx.home || UNKNOWN
    else if (target.dynamic || target.text === '-' || ctx.cwd === UNKNOWN && !path.isAbsolute(target.text)) ctx.cwd = UNKNOWN
    else ctx.cwd = real(path.resolve(ctx.cwd, target.text))
    return null
  }
  if (name === 'popd') {
    ctx.cwd = UNKNOWN
    return null
  }
  if (name === 'eval') return analyze(args.map((w) => w.text).join(' '), ctx, depth + 1)
  if (SHELLS.has(name)) {
    const flag = shellFlag(name, args)
    if (flag?.unknown) return `an encoded ${name} command the guard cannot read`
    return flag ? analyze(flag.code, { ...ctx }, depth + 1) : null
  }
  const loss = dataLoss(words)
  if (loss) return loss
  const base = name.replace(/\d+(\.\d+)*$/, '')
  if (INTERPRETERS.has(base)) {
    for (const code of inlineCode(args)) {
      const hit = judgeCode(name, code, ctx, depth)
      if (hit) return hit
    }
    return null
  }
  if (name === 'git') {
    let i = 0
    let cwd = ctx.cwd
    while (i < args.length && args[i].text.startsWith('-')) {
      const t = args[i].text
      if (t === '-C' && args[i + 1]) {
        const dir = args[i + 1]
        cwd = dir.dynamic || (cwd === UNKNOWN && !path.isAbsolute(dir.text)) ? UNKNOWN : real(path.resolve(cwd, dir.text))
        i += 2
      } else if (t === '-c' || t.startsWith('-c')) {
        const value = t === '-c' ? (args[i + 1]?.text ?? '') : t.slice(2)
        if (value.toLowerCase().startsWith('alias.')) return 'a git alias defined on the command line, which the guard cannot read'
        i += t === '-c' ? 2 : 1
      } else if (t.startsWith('--config-env')) return 'a git setting taken from the environment, which the guard cannot read'
      else if (GIT_VALUES.has(t.split('=')[0])) {
        cwd = UNKNOWN
        i += t.includes('=') ? 1 : 2
      } else i++
    }
    const sub = args[i]?.text
    const rest = args.slice(i + 1)
    if (sub === 'clean') {
      const texts = rest.map((w) => w.text)
      const dry = texts.some((t) => t === '--dry-run' || (/^-[a-z]+$/i.test(t) && t.includes('n')))
      const forced = texts.some((t) => prefixOf('--force', t, 3) || (/^-[a-z]+$/i.test(t) && t.includes('f')))
      return forced && !dry ? 'git clean --force removes untracked files (local settings, secrets, builds) for good' : null
    }
    if (sub === 'rm') {
      if (rest.some((w) => w.text === '--cached')) return null
      const flags = deleteFlags('rm', rest)
      return judgeTargets(flags.targets, { ...flags, xargs }, ctx, cwd)
    }
    return sub ? gitLoss(sub, rest, cwd) : null
  }
  if (name === 'find') {
    const found = findDelete(args)
    if (!found) return null
    return judgeTargets(found.roots, { ...found, recursive: true, force: true, xargs }, ctx, ctx.cwd)
  }
  if (name === 'rsync' && args.some((w) => w.text.startsWith('--del'))) {
    const dest = args.filter((w) => !w.text.startsWith('-')).pop()
    if (!dest || (dest.text.includes(':') && !DRIVE.test(dest.text))) return null
    return judgeTargets([dest], { recursive: true, force: true, xargs }, ctx, ctx.cwd)
  }
  if (DELETE_COMMANDS.has(name)) {
    const flags = deleteFlags(name, args)
    if (flags.noPreserveRoot) return 'rm --no-preserve-root'
    return judgeTargets(flags.targets, { ...flags, xargs }, ctx, ctx.cwd)
  }
  return null
}

export function analyze(command, ctx, depth = 0) {
  if (typeof command !== 'string' || !command.trim()) return null
  if (depth > MAX_DEPTH) return 'a command nested deeper than the guard reads'
  if (depth === 0 && !realCache) {
    realCache = new Map()
    try {
      return analyze(command, ctx, depth)
    } finally {
      realCache = null
    }
  }
  const { segments, inner } = tokenize(command, ctx.vars)
  for (const code of inner) {
    const hit = analyze(code, { ...ctx }, depth + 1)
    if (hit) return hit
  }
  for (const words of segments) {
    const hit = analyzeSegment(words, ctx, depth)
    if (hit) return hit
  }
  return null
}

export function context({ cwd = process.cwd(), env = process.env, count, anchor } = {}) {
  const here = real(path.resolve(cwd))
  const homeText = env.HOME || env.USERPROFILE || os.homedir()
  const home = homeText ? real(path.resolve(homeText)) : ''
  const base = anchor ? real(path.resolve(anchor)) : here
  const top = gitRoot(base)
  const root = top || base
  return {
    root,
    cwd: here,
    home,
    git: Boolean(top),
    count: count || ((specs) => gitTracked(root, specs)),
    vars: { HOME: home, USERPROFILE: home, PWD: here }
  }
}

const quoteArg = (a) => (/[\s'"\\$`;&|<>()*?[\]{}~#!]/.test(a) || a === '' ? `'${a.split("'").join("'\\''")}'` : a)

export function check(command, options = {}) {
  const text = Array.isArray(command) ? command.map((a) => quoteArg(String(a))).join(' ') : String(command ?? '')
  let hit
  try {
    hit = analyze(text, context(options))
  } catch (error) {
    hit = `the command could not be checked (${error?.message ?? error})`
  }
  return hit ? `agent-skills delete guard: ${hit}. Ask the person to confirm it or to run it themselves.` : null
}

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const readable = (v) => typeof v === 'string' || Array.isArray(v)
export const UNREADABLE = 'agent-skills delete guard: the hook input could not be read. Ask the person to confirm the command or to run it themselves.'

function argsOf(value) {
  if (typeof value !== 'string') return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}

function pick(args, keys) {
  if (readable(args)) return args
  if (!isObject(args)) return args === undefined || args === null ? null : args
  for (const key of keys) if (args[key] !== undefined && args[key] !== null) return args[key]
  return null
}

export function toolOf(input) {
  if (!isObject(input)) return ''
  const name = isObject(input.toolCall)
    ? input.toolCall.name
    : isObject(input.preToolUse)
      ? input.preToolUse.toolName
      : (input.tool_name ?? input.toolName ?? input.tool)
  return String(name ?? '').toLowerCase()
}

export function commandOf(input) {
  if (!isObject(input)) return null
  if (isObject(input.toolCall)) return pick(argsOf(input.toolCall.args), ['CommandLine', 'commandLine', 'command'])
  if (isObject(input.preToolUse)) return pick(argsOf(input.preToolUse.parameters), ['command'])
  if (input.tool_input !== undefined) return pick(argsOf(input.tool_input), ['command', 'cmd'])
  if (input.toolArgs !== undefined) return pick(argsOf(input.toolArgs), ['command'])
  return input.command ?? null
}

const firstOf = (list) => (Array.isArray(list) && typeof list[0] === 'string' ? list[0] : undefined)
const workspaceOf = (input) =>
  [input?.cwd, firstOf(input?.workspacePaths), firstOf(input?.workspace_roots), firstOf(input?.workspaceRoots)].find(
    (c) => typeof c === 'string' && c
  )
const modelCwd = (input) => {
  const args = isObject(input?.toolCall) ? argsOf(input.toolCall.args) : undefined
  return isObject(args) && typeof args.Cwd === 'string' && args.Cwd ? args.Cwd : undefined
}

export function cwdOf(input, fallback = process.cwd()) {
  return modelCwd(input) || workspaceOf(input) || fallback
}

export function anchorOf(input, installedRoot = PROJECT_ROOT) {
  if (!modelCwd(input)) return undefined
  return workspaceOf(input) || installedRoot
}

const OWN_ENTRIES = {
  copilot: { file: '.github/hooks/agent-skills-delete-guard.json', list: (d) => d.hooks?.preToolUse, tool: null },
  devin: { file: '.devin/hooks.v1.json', list: (d) => d.PreToolUse, tool: 'exec' }
}

export function matcherCovers(matcher, tool) {
  if (matcher === undefined || matcher === null || matcher === '' || matcher === '*') return true
  if (typeof matcher !== 'string') return false
  try {
    return new RegExp(`^(?:${matcher})$`).test(tool)
  } catch {
    return false
  }
}

export function readerOf(agent, input, env = {}) {
  if (agent !== 'claude' || !isObject(input) || input.transcript_path !== undefined) return agent
  if (input.tool_name === 'exec' || input.prompt_id !== undefined || env.DEVIN_PROJECT_DIR) return 'devin'
  if (input.timestamp !== undefined) return 'copilot'
  return agent
}

export function ownEntryWired(root, reader) {
  const own = OWN_ENTRIES[reader]
  if (!own || !root) return false
  try {
    const list = own.list(JSON.parse(readFileSync(path.join(root, own.file), 'utf8')))
    return (
      Array.isArray(list) &&
      list.some(
        (e) =>
          isObject(e) &&
          JSON.stringify(e).includes('delete-guard.mjs') &&
          (own.tool === null || matcherCovers(e.matcher, own.tool))
      )
    )
  } catch {
    return false
  }
}

const json = (value, code = 0, stderr = '') => ({ code, stdout: JSON.stringify(value), stderr })
const silent = () => ({ code: 0, stdout: '', stderr: '' })

export function respond(agent, reason) {
  if (agent === 'cursor')
    return json(reason ? { permission: 'ask', user_message: reason, agent_message: reason } : { permission: 'allow' })
  if (agent === 'antigravity') return json(reason ? { decision: 'ask', reason } : { decision: 'allow' })
  if (agent === 'cline') return json(reason ? { cancel: true, errorMessage: reason } : { cancel: false })
  if (!reason) return silent()
  if (agent === 'claude')
    return json({
      hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: reason }
    })
  if (agent === 'copilot') return json({ permissionDecision: 'ask', permissionDecisionReason: reason })
  if (agent === 'devin') return json({ decision: 'block', reason }, 2, reason)
  return { code: 2, stdout: '', stderr: reason }
}

export function main(
  argv = process.argv.slice(2),
  { stdin = () => readFileSync(0, 'utf8'), env = process.env, root = PROJECT_ROOT } = {}
) {
  const value = (flag) => {
    const i = argv.indexOf(flag)
    return i >= 0 ? argv[i + 1] : undefined
  }
  const agent = value('--agent') || ''
  const direct = value('--check')
  if (direct !== undefined) {
    const reason = check(direct, { cwd: value('--cwd') || process.cwd(), env })
    return reason ? { code: 2, stdout: '', stderr: reason } : { code: 0, stdout: 'ok: no dangerous delete', stderr: '' }
  }
  let input
  try {
    input = JSON.parse(String(stdin() ?? '').replace(/^﻿/, ''))
  } catch {
    return respond(agent, UNREADABLE)
  }
  if (!isObject(input)) return respond(agent, UNREADABLE)
  const reader = readerOf(agent, input, env)
  if (reader !== agent && ownEntryWired(root, reader)) return silent()
  const command = commandOf(input)
  if (command === null || command === undefined) {
    const tool = toolOf(input)
    return respond(reader, !tool || SHELL_TOOLS.has(tool) ? UNREADABLE : null)
  }
  if (!readable(command)) return respond(reader, UNREADABLE)
  return respond(reader, check(command, { cwd: cwdOf(input), env, anchor: anchorOf(input, root) }))
}

const entry = process.argv[1] ? real(path.resolve(process.argv[1])) : ''
if (entry && same(entry, real(self))) {
  let r
  try {
    r = main()
  } catch (error) {
    r = respond(
      process.argv.includes('--agent') ? process.argv[process.argv.indexOf('--agent') + 1] : '',
      `agent-skills delete guard: the command could not be checked (${error?.message ?? error}). Ask the person to confirm it or to run it themselves.`
    )
  }
  if (r.stdout) process.stdout.write(`${r.stdout}\n`)
  if (r.stderr) process.stderr.write(`${r.stderr}\n`)
  process.exitCode = r.code
}
