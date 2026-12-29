/*
 * The slice checker reads organisation arguments of authorization and transaction calls in one pass.
 */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { describe, it } from 'node:test'

const source = readFileSync(new URL('../skills/slice/scripts/slice.mjs', import.meta.url), 'utf8')
const { transactionArgument, authorizationArgument } = new Function(
  `${source.slice(source.indexOf('const isCallSpace'), source.indexOf('const squash ='))}
return { transactionArgument, authorizationArgument }`
)()

describe('organisation arguments in slices', () => {
  it('returns the same arguments as the earlier patterns', () => {
    assert.ok(source.includes('authorizationArgument(logic)'))
    assert.ok(source.includes('transactionArgument(logic)'))
    const parts = ['.auth.require(', '.db.tx(', ', {', ',', '{', '}', 'orgId', ':', ' ', 'x', '\n', ', {orgId:']
    let seed = 162
    const random = (count) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    const oldAuth = /\.auth\.require\(\s*[^,]+,\s*\{\s*orgId\s*(?::\s*([^,}]+?))?\s*[,}]/
    const oldTx = /\.db\.tx\(\s*([^,]+?)\s*,/
    for (let count = 0; count < 10000; count += 1) {
      let text = ''
      const length = random(12)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)]
      const auth = text.match(oldAuth)
      const tx = text.match(oldTx)
      assert.deepEqual(authorizationArgument(text), auth ? Array.from(auth) : null, JSON.stringify(text))
      assert.deepEqual(transactionArgument(text), tx ? Array.from(tx) : null, JSON.stringify(text))
    }
    for (const text of [
      '.auth.require(scope, { orgId })',
      '.auth.require(scope, { orgId: x })',
      '.auth.require(scope, { orgId:  })',
      '.auth.require(scope, { orgId:})',
      '.db.tx(   , x)',
      '.db.tx( x , y)'
    ]) {
      const auth = text.match(oldAuth)
      const tx = text.match(oldTx)
      assert.deepEqual(authorizationArgument(text), auth ? Array.from(auth) : null, JSON.stringify(text))
      assert.deepEqual(transactionArgument(text), tx ? Array.from(tx) : null, JSON.stringify(text))
    }
  })

  it('reads many repeated unfinished calls quickly', () => {
    const started = Date.now()
    assert.equal(authorizationArgument('.auth.require('.repeat(50000) + ', x'), null)
    assert.equal(transactionArgument('.db.tx('.repeat(50000)), null)
    assert.deepEqual(transactionArgument(`.db.tx(${' '.repeat(50000)},`), [`.db.tx(${' '.repeat(50000)},`, ' '])
    assert.ok(Date.now() - started < 1000)
  })
})
