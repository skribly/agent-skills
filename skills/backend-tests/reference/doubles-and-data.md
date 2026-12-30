# Doubles, data, time and concurrency

## Contents

- Which double
- Data
- Time, randomness, ids
- Concurrency
- What the smells mean

## Which double

Use the real thing until it is slow, not yours, or cannot be made to fail. Then the weakest double that does the job.

| Need | Use | Watch for |
| --- | --- | --- |
| the database | the real engine in a test database, rolled back | another engine "because it is faster" hides types, locks and constraints |
| an HTTP service | a fake at the network layer that serves recorded answers | also test its timeout, its 500 and a body that is not what you expect |
| mail, queue, storage | the framework's fake; assert what was sent | not how often an inner method was called |
| your own class | the real one | a mock of your own code repeats the implementation and stays green when it breaks |
| the clock, random numbers | pass them in | |

A test that checks only that a mock was called proves that the code is written as it is written. Assert the result, or what left the system.

One contract test per external service, run apart from the suite, tells you when its real answers change.

## Data

- A factory with valid defaults; the test names only the fields it is about. The reader sees why the case is special.
- Make the expected value by hand (`10`), never with the code under test or the same formula.
- Two customers in every test of access: with one, a missing filter is invisible.
- Awkward values on purpose: an accent, an apostrophe, a zero, a NULL, a date on a clock change.
- No shared fixture that grows: the test that needs one more row breaks ten others.

## Time, randomness, ids

- Freeze the clock at a fixed moment in a named zone. Cases that find bugs: the last day of a month, 29 February, the hour that exists twice.
- Seed random data and print the seed on failure.
- Ids: assert that one exists and is unique, not that it is 1.

## Concurrency

A race needs two connections: a test inside one transaction cannot show it. Two real clients, a barrier just before the write, then assert the state (one row, the balance, one winner), not the order. Repeat it: one green run proves little (`flaky.mjs` of the `debug` skill gives the number).

## What the smells mean

```
$ node scripts/test-smells.mjs --all
test-smells: 1 test file(s) [all], 3 finding(s)
high   test/orders.test.mjs:7  no-assertion  nothing is asserted: it only proves that the code did not throw
medium test/orders.test.mjs:8  sleep  a fixed sleep: too short on a slow machine, wasted on a fast one; wait for the condition
medium test/orders.test.mjs:11  skipped  skipped with no reason: name the issue, or delete it
```

| Rule | Usually | Fine when |
| --- | --- | --- |
| no-assertion | the check was forgotten | "does not throw" is the promise: then say so with the framework's own assertion |
| sleep | somebody guessed | the code under test measures time, and the clock cannot be passed in |
| skipped | broken and forgotten | an issue is named and somebody owns it |
| focused | the rest of the suite did not run | never in a commit |
| real host | red without a network, slow with one | the separate contract test |
