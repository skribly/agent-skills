# Browser tests that stay few and stay green

## Contents

- What belongs here
- Page objects, and when not
- Sign-in and roles
- Data
- Waiting
- Network
- A worked example
- What the smells mean

## What belongs here

| Question | Level |
| --- | --- |
| is the discount computed right? | unit |
| does the route refuse another customer? | backend or API test |
| does the component show the error it gets? | component |
| can a person find, buy and pay? | browser |

One browser test per flow that would hurt to lose, plus one for its most likely failure. Ten variations of a form belong one level down.

## Page objects, and when not

A helper pays from the third use. Give it verbs of the user (`checkout.payByCard()`), not of the page (`clickButton3()`); assertions stay in the test. For a page used once, locators in the test read better.

Locators, best first: role with name, label, visible text, test id. If only a layout selector works, the element has no accessible name: that is a finding for `wcag-audit`, and fixing it fixes the test.

## Sign-in and roles

Sign in once per role in a setup project and save the state; each test starts from the file. Keep one test that signs in through the form. Never commit the state file: it holds a session.

## Data

- Create through the API what the test needs, with a unique name; assert on that name, not on "the first row".
- Parallel workers: an account per worker, or data that belongs to nobody else.
- Clean up by making the test independent of leftovers, not by a final step that is skipped on failure.

## Waiting

Assert the state the user waits for: it retries by itself. For what has no visible sign, `expect.poll` on the API, or `waitForResponse` started before the click. Never a fixed sleep; not `networkidle` either: one poll or a chat widget keeps it from ever being idle.

## Network

- Stub third parties always; your own backend only for what is hard to cause (a 500, ten seconds of silence).
- A stub that drifts from the real answer keeps a broken page green: take it from the API document or a recorded answer.

## A worked example

```ts
test('a declined card keeps the basket', async ({ page, request }) => {
  const product = await createProduct(request, { name: `Tea ${test.info().testId}`, price: 1200 })
  await page.route('**/payments', (route) => route.fulfill({ status: 402, json: { code: 'card_declined' } }))
  await page.goto(`/products/${product.id}`)
  await page.getByRole('button', { name: 'Add to basket' }).click()
  await page.getByRole('link', { name: 'Checkout' }).click()
  await page.getByRole('button', { name: 'Pay' }).click()
  await expect(page.getByRole('alert')).toContainText('declined')
  await expect(page.getByRole('listitem').filter({ hasText: product.name })).toBeVisible()
})
```

Why it holds: its own product, a stub only for the payment, no sleep, and it asserts what the customer sees and what is still there.

## What the smells mean

| Rule of `test-smells.mjs` | Do |
| --- | --- |
| an assertion without `await` | add it: the test passes before the page is checked |
| sleep, `networkidle` | wait for the condition |
| a layout selector | role, label or text |
| a forced click | something covers the element for the user too: find it |
| focused or skipped | remove, or name the issue |
