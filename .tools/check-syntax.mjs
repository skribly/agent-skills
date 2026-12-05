#!/usr/bin/env node
/*
 * check-syntax.mjs: the `typecheck` of a plain JavaScript repository. There are no types to check, so it parses every
 * `.mjs`, `.cjs` and `.js` file Git tracks (outside node_modules and test/fixtures) with `node --check`, eight at a
 * time, and lists the files that do not parse with Node's message. Outside a Git checkout it walks the folder.
 * Usage: node .tools/check-syntax.mjs [--help]
 * Exit codes: 0 every file parses, 1 a file does not, 2 usage error. Zero dependencies, Node 20+.
 */
import { execFile, spawnSync } from 'node:child_process'
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SOURCE = /\.(?:mjs|cjs|js)$/
const SKIP = /(?:^|\/)(?:node_modules|test\/fixtures|\.git)(?:\/|$)/
const run = promisify(execFile)

const args = process.argv.slice(2)
if (args.includes('--help')) {
  process.stdout.write('check-syntax.mjs: parse every tracked .mjs, .cjs and .js file with `node --check`.\n')
  process.exit(0)
}
if (args.length > 0) {
  process.stderr.write(`check-syntax: unexpected arguments: ${args.join(' ')}\n`)
  process.exit(2)
}

function walk(dir, out = []) {
  for (const entry of readdirSync(path.join(REPO, dir), { withFileTypes: true })) {
    const rel = dir ? `${dir}/${entry.name}` : entry.name
    if (SKIP.test(rel)) continue
    if (entry.isDirectory()) walk(rel, out)
    else if (SOURCE.test(rel)) out.push(rel)
  }
  return out
}

const git = spawnSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
  cwd: REPO,
  encoding: 'utf8'
})
const files = (git.status === 0 ? git.stdout.split('\0') : walk(''))
  .filter((file) => SOURCE.test(file) && !SKIP.test(file))
  .toSorted()

const failures = []
let next = 0
async function worker() {
  while (next < files.length) {
    const file = files[next++]
    try {
      await run(process.execPath, ['--check', path.join(REPO, file)])
    } catch (error) {
      failures.push(`${file}\n${String(error.stderr ?? error.message).trim()}`)
    }
  }
}
await Promise.all(Array.from({ length: 8 }, worker))

if (failures.length > 0) {
  process.stderr.write(`${failures.toSorted().join('\n\n')}\ncheck-syntax: ${failures.length} file(s) do not parse\n`)
  process.exit(1)
}
process.stdout.write(`check-syntax: ${files.length} file(s) parse\n`)
