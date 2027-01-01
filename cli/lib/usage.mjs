/*
 * The command line of `agent-skills`: its options and its help. `parseArgs` turns the words after the command into
 * `{ _: [...], <option>: value }` and refuses an option no command knows, with the nearest known one, so a slip such
 * as `--dryrun` stops before anything is written instead of being ignored. With `{ command: true }` (guard) every word
 * but --project and --lang belongs to the shell command that is asked about. `wantsHelp` finds `--help` or `-h`
 * anywhere in them, `helpText` is the whole help of a language (cli/lang/<lang>/help.txt) and `commandHelp` the part
 * of it that is about one command, with its examples, or null for a command the help does not name.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fail } from './lang.mjs'
import { REPO } from './paths.mjs'

const VALUED = new Set(
  (
    'target targets scope project skills agents format mode agent model timeout server rebudget channel remote skill ' +
    'runs tech files severity skills-dir pack out paid lang'
  ).split(' ')
)
const SWITCHES = new Set(
  (
    'accept-risk agent-guard allow-checks check copy dry-run force gone json keep legacy-windsurf link list live ' +
    'markdown mcp merge mine no-call no-detect no-docs-index no-stdin portable-guard prune replace static technologies test-guard ' +
    'verbose work-record write'
  ).split(' ')
)
export const OPTIONS = [...VALUED, ...SWITCHES].sort()

const letters = (name) => name.toLowerCase().replace(/[^a-z]/g, '')

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
    row = next
  }
  return row[b.length]
}

export function nearestOption(name) {
  const typed = letters(name)
  if (typed.length < 2) return null
  const ranked = OPTIONS.map((option) => {
    const known = letters(option)
    return { option, far: known === typed ? 0 : known.startsWith(typed) ? 1 : distance(typed, known) }
  }).sort((a, b) => a.far - b.far)
  return ranked[0].far <= Math.max(1, Math.floor(typed.length / 4)) ? ranked[0].option : null
}

function refuse(typed) {
  const near = nearestOption(typed)
  return near ? fail('error.optionNear', { option: typed, near: `--${near}` }) : fail('error.option', { option: typed })
}

const OF_GUARD = new Set(['project', 'lang'])

export function parseArgs(argv, { command = false } = {}) {
  const opts = { _: [] }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    const [key, inline] = a.startsWith('--') ? a.slice(2).split(/=(.*)/s) : ['']
    if (command ? !OF_GUARD.has(key) : !a.startsWith('-') || a === '-') {
      opts._.push(a)
      continue
    }
    if (VALUED.has(key)) {
      const value = inline ?? argv[++i]
      if (value === undefined || value.startsWith('--')) throw fail('error.optionValue', { option: `--${key}` })
      opts[key] = value
    } else if (SWITCHES.has(key)) {
      opts[key] = inline ?? true
    } else throw refuse(a.startsWith('--') ? `--${key}` : a)
  }
  return opts
}

export const wantsHelp = (argv) => argv.some((a) => a === '--help' || a === '-h')

export function flagValue(argv, name) {
  const at = argv.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`))
  if (at < 0) return undefined
  return argv[at].includes('=') ? argv[at].split(/=(.*)/s)[1] : argv[at + 1]
}

export function helpText(lang, version = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8')).version) {
  return readFileSync(path.join(REPO, 'cli', 'lang', lang, 'help.txt'), 'utf8')
    .trimEnd()
    .replaceAll('{version}', version)
}

export function commandHelp(lang, command) {
  const lines = helpText(lang).split('\n')
  const isExample = (line) => /^ {2}(agent-skills|npx) /.test(line)
  const parts = []
  let current = null
  for (const line of lines) {
    if (!line.trim() || isExample(line)) current = null
    else if (/^ {2}[a-z]/.test(line)) {
      const names = line
        .trim()
        .match(/^[a-z-]+(?: \| [a-z-]+)*/)[0]
        .split(' | ')
      current = names.includes(command) ? [line] : null
      if (current) parts.push(current)
    } else if (current) current.push(line)
  }
  if (!parts.length) return null
  const examples = lines.filter((line) => isExample(line) && line.split(/\s+/).includes(command))
  return [...parts.map((part) => part.join('\n')), ...(examples.length ? ['', ...examples] : [])].join('\n')
}
