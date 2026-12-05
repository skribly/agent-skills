/*
 * Cart fixture test for the test guard: two tests with strict matchers and one timeout.
 */
import { describe, expect, it } from 'vitest'
import { total } from '../src/cart.js'

describe('cart', () => {
  it('adds the prices', () => {
    expect(total([1, 2])).toBe(3)
    expect(total([])).toBe(0)
  })

  it('rounds to cents', { timeout: 2000 }, () => {
    expect(total([0.1, 0.2])).toEqual(0.3)
  })
})
