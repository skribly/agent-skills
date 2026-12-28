/*
 * The small YAML reader trims the end of a line with trimEnd: `/\s+$/` rescanned a long run of blanks from every start
 * in it, and 100 KB took about 9 s. All five copies of the reader are checked.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { parseYaml as shared } from '../shared/scripts/yaml-lite.mjs'
import { parseYaml as apiTests } from '../skills/api-tests/scripts/yaml-lite.mjs'
import { parseYaml as ciSetup } from '../skills/ci-setup/scripts/yaml-lite.mjs'
import { parseYaml as docker } from '../skills/docker/scripts/yaml-lite.mjs'
import { parseYaml as i18n } from '../skills/i18n/scripts/yaml-lite.mjs'

const millis = (fn) => {
  const started = Date.now()
  fn()
  return Date.now() - started
}

describe('YAML lines trimmed in one pass', () => {
  for (const [name, parse] of [
    ['shared', shared],
    ['api-tests', apiTests],
    ['ci-setup', ciSetup],
    ['docker', docker],
    ['i18n', i18n]
  ]) {
    it(`${name}: reads 100 KB of blanks inside a line in well under a second`, () => {
      assert.ok(millis(() => parse(`a: b${' '.repeat(100_000)}c\n`)) < 1000)
    })

    it(`${name}: still reads values and drops trailing blanks`, () => {
      assert.deepEqual(parse('a: b   \nb: c\n'), { a: 'b', b: 'c' })
    })
  }
})
