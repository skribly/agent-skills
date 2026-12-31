# A pipeline that is slow, or red at random

## Contents

- Measure
- What makes it shorter
- What only looks faster
- Red at random

## Measure

Three finished runs or more: one run is an accident.

```
$ gh run view <id> --json jobs > run.json
$ node scripts/ci-timing.mjs run.json
ci-timing: 1 run(s): waited 7m 05s, machine time 7m 00s in 2 job(s)
  6m 00s  test  (setup 45s)
            5m 10s  npm test
               45s  npm ci
  1m 00s  lint  (setup 40s)
               40s  npm ci
               15s  npm run lint
advice: test alone decides the wait: split it (test shards), or run only the affected part on a pull request
advice: the jobs run one after another: drop the `needs` (or stages) that nothing depends on
```

The wait is what people feel; the machine time is what is paid for. Here everybody waits for `test`, and `lint` spends 40 of its 60 seconds on setup: speeding up the linter would save nothing.

## What makes it shorter

In this order; stop when the wait is short enough.

1. **Do not run it.** Cancel the runs of a commit that has been replaced; skip the code jobs when only text changed (a required check must still report: use a job that decides, not a path filter that leaves the check waiting for ever).
2. **Run side by side.** Drop a `needs` that nothing depends on. Lint need not finish before the tests start.
3. **Install less often.** Cache the download folder of the package manager, keyed on the lock file. A job of a few seconds joins another one: its setup costs more than its work.
4. **Split the slow job.** Test shards, cut by time and not by the number of files. After about four, setup eats the gain.
5. **Run what the change touches** on a pull request, everything on the main branch.
6. **Fix the slowest tests**: sleeps, a database made anew for every file, one browser test per form field.
7. **A bigger machine**, last: it costs on every run. Ask first.

## What only looks faster

- caching the installed folder across lock files: it hides a missing dependency
- turning off the slow test: write down what is not tested any more, and ask
- `continue-on-error`, or a check that is no longer required: red is information

## Red at random

- `ci-timing.mjs` lists a job that failed and passed on a retry. That is a bug with a rate, not bad luck: `flaky.mjs` of the `debug` skill measures it.
- Red only here: run it with the settings of the runner (`CI=1`, two workers, the time zone UTC, a case-sensitive file system).
- The network: pin what is downloaded, retry the download and nothing else, no live service in the tests.
- "It was fine yesterday" with no change: something is not pinned (an image, an action, the runner, a tool installed without a version).
- Never retry a whole test job automatically without a list of what was retried: the rate grows unseen.
