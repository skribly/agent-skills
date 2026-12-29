/*
 * The documentation drift check removes comments from shell lines in linear time.
 */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { scan } from '../skills/project-docs/scripts/drift.mjs'

const source = readFileSync(new URL('../skills/project-docs/scripts/drift.mjs', import.meta.url), 'utf8')
const start = source.indexOf('const DRIFT_LINE_END')
const end = source.indexOf('export function scan(', start)
if (start < 0 || end < 0) throw new Error('Could not read the documentation comment reader')
const withoutCommandComment = new Function(`${source.slice(start, end)}\nreturn withoutCommandComment`)()

describe('comments in documented shell commands', () => {
  it('removes the same comments as the earlier pattern', () => {
    const parts = ['a', '#', ' ', '\t', '\n', '\r', '\u2028', '\u2029', '\u00a0']
    let seed = 133
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      assert.equal(withoutCommandComment(text), text.replace(/\s#.*$/, ''), JSON.stringify(text))
    }
  })

  it('reads a long documented command with many comments in linear time', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'drift-comments-'))
    try {
      mkdirSync(path.join(root, '.docs'))
      writeFileSync(path.join(root, 'package.json'), JSON.stringify({ scripts: { build: 'node build.mjs' } }))
      const long = `${' # comment'.repeat(100_000)}\u2028`
      writeFileSync(
        path.join(root, 'AGENTS.md'),
        ['```sh', 'npm run missing # npm run ignored', `npm run absent ${long}`, '```', ''].join('\n')
      )
      const started = Date.now()
      const findings = scan(root, 'AGENTS.md')
      assert.deepEqual(
        findings.map((finding) => finding.value),
        ['npm run missing', 'npm run absent']
      )
      assert.ok(Date.now() - started < 1000)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
