/*
 * The slice checker reads imports and re-exports in one pass through each file.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const source = readFileSync(new URL('../skills/slice/scripts/slice.mjs', import.meta.url), 'utf8')
const imports = new Function(
  `${source.slice(source.indexOf('const IMPORT_SPACE'), source.indexOf('const squash ='))}
return imports`
)()

const earlier = (text) => [...text.matchAll(/^\s*(?:import|export)\s[^'"]*?from\s+['"]([^'"]+)['"]/gm)].map((m) => m[1])

describe('imports read by the slice checker', () => {
  it('finds the same modules as the earlier pattern', () => {
    const parts = ['import ', 'export', ' ', '\n', '\r', '\u2028', 'from', "from '", '"', "'", '../a', 'x', 'from "b"']
    let seed = 148
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      assert.deepEqual(imports(text), earlier(text), JSON.stringify(text))
    }
    assert.deepEqual(imports('import {\n  a\n} from \'../a\'\nexport { b } from "./b"\n'), ['../a', './b'])
  })

  it('reads many unfinished imports once', () => {
    const started = Date.now()
    assert.deepEqual(imports('import x\n'.repeat(30000)), [])
    assert.deepEqual(imports(`${'\n'.repeat(100000)}import a from 'a'`), ['a'])
    assert.ok(Date.now() - started < 1000)
  })
})
