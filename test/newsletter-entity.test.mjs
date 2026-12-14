/*
 * decode (skills/newsletter/scripts/collect.mjs) turns named HTML entities of a feed into characters through a plain
 * object, ENTITIES. An entity named like a property of Object.prototype, such as `&constructor;`, is not an entity and
 * must stay as written, as any other unknown entity does.
 */
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { decode } from '../skills/newsletter/scripts/collect.mjs'

test('decode turns known entities into characters and keeps unknown ones', () => {
  assert.equal(decode('a &amp; b &lt;c&gt; &nbsp;'), 'a & b <c>  ')
  assert.equal(decode('&unknown; &#65;'), '&unknown; A')
})

test('decode keeps an entity named like a property of Object.prototype', () => {
  for (const name of ['constructor', '__proto__', 'hasOwnProperty', 'valueOf']) {
    assert.equal(decode(`x &${name}; y`), `x &${name}; y`)
  }
})
