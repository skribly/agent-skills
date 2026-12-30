# A failure that comes and goes

"It passed when I ran it again" is a fact about luck. Work with a rate.

## 1. Measure

```
$ node scripts/flaky.mjs --runs 12 -- sh flaky.sh
flaky: 3 of 12 run(s) failed (25%)
to believe a fix: 11 green runs in a row (95% confidence at this rate)
failure 1: 3 time(s), exit 1, first in run 4
  Error: timeout waiting for row
```

Two different failures in the list are two bugs: take the more frequent one. No failure at all: the script prints the highest rate that is still possible; raise it with load instead of more patience (parallel workers, a slower CPU, a random test order, the CI settings).

## 2. Find what differs between a red and a green run

| It fails | Look for | Fix |
| --- | --- | --- |
| only next to other tests | state left behind: a row, a file, an environment variable, a mocked clock | each test makes and removes its own state |
| only in a certain order | a test that needs an earlier one; find it by halving the list of tests that run before | break the dependency, do not fix the order |
| only in parallel | a shared user, port, file or table | a unique name or port per worker |
| under load | a fixed sleep, a timeout close to the normal time | wait for the condition, with a generous limit |
| near midnight, at the end of a month | "today" read twice, a local time zone | pass the clock in; fix it in the test |
| only on CI | fewer cores, another locale, no network, another file-name case | run it with the same settings locally |
| with a random value in the message | unseeded random data | log the seed, replay with it |

## 3. Wait for a condition, not for time

A sleep is wrong twice: too short on a slow machine, wasted on a fast one. Poll the thing you wait for (the row exists, the job is done, the element is visible) with an upper limit, and fail with a message that says what was still missing.

## 4. Prove the fix

Run the number of green runs the script asked for, with the settings that made it fail. Fewer proves nothing: with a failure in 1 of 4 runs, 5 green runs happen by luck about one time in four.

Not fixable today: quarantine it with an issue id and an owner, and say so in the report. Never raise a retry count as the fix.
