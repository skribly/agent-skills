/*
 * Tracker adapters of the task skill remove final slashes from their addresses by reading from the end.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'
import { withoutFinalSlashes } from '../skills/task/scripts/lib/text.mjs'

const ADAPTERS = [
  ['github', 'api', 'GITHUB_API_URL'],
  ['gitlab', 'base', 'GITLAB_URL'],
  ['jira', 'base', 'JIRA_URL'],
  ['redmine', 'base', 'REDMINE_URL'],
  ['skribly', 'base', 'SKRIBLY_TRACKER_URL']
]

describe('slashes in tracker adapter addresses', () => {
  it('removes the same final slashes as the earlier pattern in every adapter', () => {
    for (const [adapter, fn, key] of ADAPTERS) {
      const source = readFileSync(new URL(`../skills/task/scripts/trackers/${adapter}.mjs`, import.meta.url), 'utf8')
      const line = source.split('\n').find((l) => l.startsWith(`const ${fn} = (c) => withoutFinalSlashes(`))
      assert.ok(line, adapter)
      const read = new Function('withoutFinalSlashes', `${line}\nreturn ${fn};`)(withoutFinalSlashes)
      for (const value of [
        'https://example.test',
        'https://example.test/',
        'https://example.test///',
        'https://example.test//x///',
        '//',
        ''
      ]) {
        const result = read({ [key]: value })
        if (value) assert.equal(result, value.replace(/\/+$/, ''), adapter)
        else {
          const earlier = new Function(
            'trimEarlier',
            `${line.replace('withoutFinalSlashes(', 'trimEarlier(')}\nreturn ${fn};`
          )((text) => text.replace(/\/+$/, ''))
          assert.equal(result, earlier({}), adapter)
        }
      }
      const long = `https://example.test${'/'.repeat(100_000)}x`
      const started = Date.now()
      assert.ok(read({ [key]: `${long}///` }) === long, adapter)
      assert.ok(Date.now() - started < 1000, adapter)
    }
  })
})
