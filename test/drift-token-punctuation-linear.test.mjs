/*
 * The drift check removes quotes and punctuation around documented paths by reading from both ends.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const BARE_FILE = /^[A-Za-z0-9_][\w.-]*\.(?:json|md|mjs|cjs|js|ts|tsx|yml|yaml|toml|lock|sh|php|py)$/
const source = readFileSync(new URL('../cli/lib/drift.mjs', import.meta.url), 'utf8')
const candidate = new Function(
  'BARE_FILE',
  `${source.slice(source.indexOf('const TOKEN_START'), source.indexOf('function sibling('))}
return candidate`
)(BARE_FILE)

function earlier(token) {
  if (token.includes('(')) return null
  let s = token.replace(/^["'[]+|[)"'\],.;:!?]+$/g, '')
  if (!s || /^[-~/@$#]/.test(s) || /^\.[^/]*$/.test(s)) return null
  if (s.startsWith('./')) s = s.slice(2)
  const hole = s.search(/[<*{[$]/)
  if (hole >= 0) s = s.slice(0, s.lastIndexOf('/', hole) + 1)
  if (!s || s.includes('..') || /:\/\/|[=|>&,\s]/.test(s)) return null
  if (hole >= 0) return { value: s }
  if (s.includes('/')) return { value: s }
  if (BARE_FILE.test(s) && !/^[A-Z][a-z]+\.(?:js|ts|py)$/.test(s)) return { value: s }
  return null
}

describe('punctuation around drift check tokens', () => {
  it('reads the same paths as the earlier pattern', () => {
    const parts = ['a', '/', '.', '"', "'", '[', ']', ')', ',', ';', ':', '!', '?', '.md']
    let seed = 120
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      assert.deepEqual(candidate(text), earlier(text), JSON.stringify(text))
    }
    assert.deepEqual(candidate('"src/index.js"],'), { value: 'src/index.js' })
  })

  it('reads a long token with many punctuation marks in one pass', () => {
    const token = `src/${'!'.repeat(100_000)}file`
    const started = Date.now()
    const result = candidate(`["${token}"];`)
    assert.equal(result?.value === token, true)
    assert.ok(Date.now() - started < 1000)
  })
})
