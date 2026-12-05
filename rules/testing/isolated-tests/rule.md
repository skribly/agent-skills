---
id: testing/isolated-tests
title: "Each test sets up its own data and passes alone, in any order."
severity: medium
applies: "*.spec.*, *.test.*, *_test.*, test_*.py, *Test.php, *Test.java"
review-only: "Whether tests share state shows only when they run alone or in another order."
skill: guide-tests
source: "Playwright docs, best practices, make tests as isolated as possible"
url: https://playwright.dev/docs/best-practices#make-tests-as-isolated-as-possible
since: 0.3.0
---

## Why

A test that relies on the one before it fails on its own, in parallel runs and after a reorder, and the failure points at the wrong test.

## Fix

Create what the test needs in its own setup (a factory, a fixture, a fresh browser context) and reset shared state after it.

## Examples

```ts
// bad: relies on the cart filled by the previous test
test('checkout', async () => { await checkout() })
// good
test('checkout', async () => { await addToCart('sku-1'); await checkout() })
```
