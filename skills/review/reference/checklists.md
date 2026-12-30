# Checklists by kind of change

`node scripts/diff-map.mjs` gives every file a kind. Open only the sections it names. Each line is a question to answer from the code; "probably" is not an answer.

## Contents

- migration, access, money: can lose data or let somebody in
- delivery, dependency, contract: can break others
- async, config, code, ui
- test, docs, other
- False alarms, and what a worked review looks like

## migration

- Does the version of the app that runs now still work after it? Does the new one work before it?
- Does it lock or rewrite a large table? Run `migration-lint.mjs` of the `db-migrations` skill.
- What does it do with rows that break the new rule (null, duplicate, orphan)? Is there a way back?

## access

- Is the check on the server, on this very route, and on the object (is it theirs), not only on the role?
- What happens for: no session, an expired one, another customer's id, a disabled user?
- Does a refusal leak whether the thing exists? Do logs and errors stay free of tokens and passwords?
- Are tokens random, stored hashed, single use, expired? Is comparison of secrets constant in time?

## money

- Whole minor units or decimals, never floats. Where is it rounded, and is the sum of the parts the total?
- Does the server compute the price, or trust one from the client?
- A double click, a retry, a webhook delivered twice: is money moved once?
- Currency, tax rate and price as they were at the time of the order, not as they are today?

## delivery

- Does it still build and start from an empty checkout? Is a new variable set everywhere it will run?
- Which permissions and secrets does the job get, and can a stranger's pull request reach them?
- What happens to requests while the old and the new version run together?

## dependency

- Is it needed, or is it ten lines? New one: the `vet-dependency` skill.
- Did the lock file change with the manifest, and only by what this change needs?
- Does a major version bump come with its breaking changes handled?

## contract

- Does an existing client still work: nothing removed, renamed, narrowed, newly required?
- Every documented answer is really given, and every given one documented? Lists have a limit?
- Does the consumer ignore fields it does not know? See `api-design` for a comparison of two versions.

## async

- Runs twice or out of order: same result? Crashes in the middle: what is left behind?
- Is there a limit to retries, a delay between them, and a place where failures end up and are seen?
- Does it read the state when it runs, or carry a copy that is old by then?

## config

- Is the default safe when the value is missing? Does a typo fail at the start and not at three in the morning?
- Is a secret in the file, even as an example?

## code

- For every condition: what happens exactly at the boundary, and one step beyond?
- For every call that can fail: who handles it, and what does the user see?
- For every `await` in a loop, shared variable or cache: what if two run at once?
- For every changed function: do all callers still agree? (`blast-radius`)
- Is a query, a file read or a request now inside a loop?

## ui

- Empty, loading, error, very long text, no permission: is there a state for each?
- Can it be used with the keyboard, and does every control have a name? At 320 px wide?
- Is untrusted text ever written as HTML? Are both languages complete?
- Is a click handled twice, and what does the back button do?

## test

- Would it fail without the change? (`prove-tests`) Does it assert the result, or only that nothing was thrown?
- Is an assertion weakened, a case removed, a snapshot rewritten? Then ask why, always.
- Does it depend on time, order, network or data left by another test?

## docs

- Do the commands and paths exist? Does the text describe the code after the change?

## other

- Binary or unknown file: where does it come from, may it be published, does it belong in git?

## False alarms

Drop a finding when: the type system or the framework makes the case impossible; the value is a constant of the program; the same pattern is used on purpose across the repository; it is a matter of taste the formatter does not enforce; it was there before the change (mention it once, apart, when it is serious).

## A worked example

The script's output on a small sample project, then what reading added to it:

```
$ node scripts/diff-map.mjs --base main
diff-map: 2 file(s), 8 changed line(s) against main
read in this order (kind = the section of reference/checklists.md):
 1. code       +3 -3  src/orders.mjs
 2. code       +1 -1  src/server.mjs
changed code without a changed test:
  src/orders.mjs  (its test: test/orders.test.mjs)
  src/server.mjs  (no test file with this name)
leftovers in added lines:
  [medium] src/server.mjs:6  empty-catch  the error disappears here: handle it, or say why it is safe to drop
```

Section code, "do all callers still agree?": `total` now returns an object, and `src/mail/receipt.mjs`, which is not in the diff, still prints it as a number. "Who handles it, and what does the user see?": the empty `catch` leaves the request without an answer. The script pointed at the line; the consequence is what the review adds.

```
[high] src/orders.mjs:3  total() returns an object now, src/mail/receipt.mjs:2 prints "[object Object]"  -> return the number, or change the receipt in the same commit
[high] src/server.mjs:6  an error in total() is swallowed and the client waits for ever  -> let it reach the error handler, answer 422 for a body without items
[med]  src/orders.mjs:1  no test for the new currency argument  -> a case in test/orders.test.mjs
Verdict: fix high first
```
