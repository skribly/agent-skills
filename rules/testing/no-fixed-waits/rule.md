---
id: testing/no-fixed-waits
title: "An end-to-end test waits for a state, never for a fixed number of milliseconds."
severity: medium
applies: "*.spec.*, *.test.*, **/e2e/**, **/cypress/**"
check: '\b(waitForTimeout|cy\.wait)\(\s*\d+'
skill: e2e-tests
source: "Playwright docs, page.waitForTimeout"
url: https://playwright.dev/docs/api/class-page#page-wait-for-timeout
since: 0.3.0
---

## Why

The docs say tests that wait for time are inherently flaky: too short fails on a slow runner, too long makes every run slower.

## Fix

Use web-first assertions (`await expect(locator).toBeVisible()`), wait for the response or URL the step causes, and let auto-waiting actions do the rest.

## Examples

```ts
// bad
await page.click('text=Save')
await page.waitForTimeout(2000)
// good
await page.getByRole('button', { name: 'Save' }).click()
await expect(page.getByText('Saved')).toBeVisible()
```
