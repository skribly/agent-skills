# Comment rules with examples

The house rule: **every source file opens with one block comment that says what the file is for, and that block is the only comment in the file.** `check-comments.mjs` enforces it; `check-headers.mjs` checks the block exists. Everything below explains how to live with the rule, not how to get around it.

## 1. Why, not what

The code already says what it does. The header says what the file is for and why it exists; names, types and tests say the rest.

| Instead of a comment that says...      | Do this                                                    |
| -------------------------------------- | ---------------------------------------------------------- |
| what the next line does                | a clearer name: `const isExpired = now > expiresAt`        |
| what a block of lines does             | extract a function named after it: `applyDiscounts(cart)`  |
| what a value means                     | a named constant: `const RETRY_AFTER_MS = 2000`            |
| which inputs are allowed               | a type, an enum or a validation that fails loudly          |
| that a case must not break             | a test with the case in its name                           |
| why an odd choice was made             | one sentence in the header block, or the commit body       |

## 2. Does it earn its place?

Before a line of explanation goes anywhere, ask in order:

1. Would a better name, type or function make it unnecessary? Then change the code instead.
2. Is it about the whole file (its purpose, its inputs, a constraint every reader must know)? Then it belongs in the header block.
3. Is it about one change (why this fix, what was tried)? Then it belongs in the commit message or the pull request.
4. Is it a decision others will question later? Then it is an ADR (`adr` skill) or a page in `.docs/`.
5. Is it a task for later? Then it is an issue in the tracker, not a `TODO` in the code.

If none of these fits, the explanation was not needed.

## 3. The header block

```js
/*
 * Builds the cart totals shown at checkout: line prices, discounts and tax, all in integer cents.
 * Discounts apply before tax because the tax office requires it; the order of rules matters.
 * Usage: import { totals } from './totals.mjs'
 */
```

- One to five lines, English, plain sentences. What the file is for first, then the constraints a reader must know.
- A script adds its usage line. A test file says what it covers.
- Keep it true: a change that makes the header wrong updates the header in the same commit.

## 4. Forbidden kinds

- **Narration**: `// loop over the items`, `// return the result`, `// call the API`.
- **Commented-out code**: delete it; git keeps it.
- **History and authorship**: `// changed by X on <date>`, `// fixed bug #42`, `// old version below`. That is what `git log` and `git blame` are for.
- **Markers**: `TODO`, `FIXME`, `HACK`, `XXX`. Open an issue and leave the code clean.
- **Section banners**: `// ===== helpers =====`. Split the file or order it so the banner is not needed.
- **Apologies and moods**: `// sorry`, `// this is ugly but works`, `// don't touch`.
- **Agent leftovers**: `// added for the new feature`, `// as requested`, `// updated logic`, `// step 3 of the plan`.
- **Doc comments that repeat the signature**: `@param id the id`. Types already say it.

## 5. What is allowed besides the header

- Licence headers (`/*!`, `@license`, `@preserve`, `SPDX-License-Identifier`).
- Directives a tool reads: `@ts-expect-error` (with the reason after it), `eslint-disable-next-line <rule>`, `prettier-ignore`, coverage pragmas, JSX pragmas, `shellcheck disable=`, a JSDoc `@type` cast.
- Generated files keep whatever the generator writes; fix the generator, not the output.

## 6. The exception: prompts and system texts

Text that a model or a person reads at run time is content, not a comment: a system prompt, a tool description, an instruction template, an error message, a help text. It may be as long as it needs to be and may explain why. Keep it in a string, a template file or a Markdown file the code loads, never in a comment, so it is versioned, tested and shipped like any other content.

## 7. Before and after

Before:

```js
// get the user
const u = await db.get(id) // u is the user
// TODO: handle missing user
if (u) {
  // check if expired
  if (Date.now() > u.exp) return null
}
```

After (the file's header block already says what the module is for):

```js
const user = await users.find(id)
if (!user) throw new NotFound('user', id)
if (isExpired(user)) return null
```

The missing-user case became code, the expiry check became a function, and nothing needs explaining.
