/*
 * The repository map reads environment variable names from sample files in one pass.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const source = readFileSync(new URL('../skills/project-docs/scripts/repo-map.mjs', import.meta.url), 'utf8')
const start = source.indexOf('const ENV_LINE_END')
const end = source.indexOf('export function summarise(', start)
if (start < 0 || end < 0) throw new Error('Could not read the environment name reader')
const envNames = new Function(`${source.slice(start, end)}
return envNames`)()

const earlier = (text) => [...text.matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*=/gm)].map((m) => m[1])

describe('environment names in the repository map', () => {
  it('reads the same names as the earlier pattern', () => {
    const parts = ['A', 'B', '1', '_', 'a', '=', ' ', '\t', '\n', '\r', '\u2028', '\u2029', '#']
    let seed = 137
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      assert.deepEqual(envNames(text), earlier(text), JSON.stringify(text))
    }
    assert.deepEqual(envNames('FIRST=1\n  SECOND = 2\n# THIRD=3'), ['FIRST', 'SECOND'])
    assert.equal(source.includes('envNames(readText(path.join(root, envFile)))'), true)
  })

  it('reads a sample file with many blank lines in one pass', () => {
    const text = `${'\n'.repeat(150_000)}LAST=1\n`
    const started = Date.now()
    assert.deepEqual(envNames(text), ['LAST'])
    assert.ok(Date.now() - started < 1000)
  })
})
