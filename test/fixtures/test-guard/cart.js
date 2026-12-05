/*
 * Cart fixture source for the test guard: an edit here is never a test edit.
 */
export const total = (prices) => Math.round(prices.reduce((a, b) => a + b, 0) * 100) / 100
