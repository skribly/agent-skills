---
name: debug
description: Finds the root cause of a bug before changing code by reproducing it, narrowing it down with targeted logs, bisecting or a minimal case, confirming the cause with evidence, then applying the smallest fix and proving it with the same reproduction. Use for "/debug", "$debug", "why does this happen", "this is broken", "find the bug", "it worked yesterday", "find the root cause", "this test is flaky on CI", stack traces or regressions.
license: MIT
compatibility: Requires Node.js 20+ and git for the scripts.
metadata:
  title: Root-cause debugging
  category: quality
  tags: bugs, debugging, bisect, regression
  version: 0.7.0
---

# Debug

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## 1. Reproduce

Exact steps or command, expected vs actual. Turn it into a command or a failing test when you can. Cannot reproduce: gather facts first (versions, environment, input data, logs, since when) instead of theorising.

- Every time: `node scripts/repro-loop.mjs run -- <command> [args]` keeps the history in `.tasks/repro/`; rerun `run` after each change: it says reproduces, passes, same or changed output. What only a person can see: add `--confirm "<what to look at>"`; exit 3 means ask the person, then record the reply with `answer yes|no`.
- Now and then: `node scripts/flaky.mjs --runs 20 -- <command>` measures the failure rate and says how many green runs prove a fix; causes in [reference/flaky.md](reference/flaky.md).

## 2. Read the evidence

`node scripts/trace.mjs <file with the trace>` (or stdin) prints the error, the frames of this project with their source line, and the commit that last changed each. Grep the exact message; `git log -S "<code>"` for when a line came or went.

## 3. Narrow down

At most 3 hypotheses, the cheapest test first, one change at a time.

| You know | Do |
|---|---|
| it worked at a commit | `git bisect run <command>` |
| the input that fails | halve it until every part left is needed |
| a wrong value, not where it is born | log it at each boundary, walk back to the first wrong one |
| works there, fails here | diff versions, environment, data, clock and locale |
| none of these | the symptom table: [reference/by-symptom.md](reference/by-symptom.md) |

## 4. Confirm the cause

State it with evidence, e.g. "`total` is NaN because `qty` arrives as the string "2" from the form (src/cart.ts:42, logged value)". It must explain every symptom, and switching it off and on must switch the bug. Anything unproven stays labelled as a hypothesis.

## 5. Fix the cause, not the symptom

Smallest change at the source: no try/catch to silence errors, no special case for the failing input, no retries hiding a race. Grep other callers of the same path; they may share the bug.

## 6. Prove it

The same reproduction must pass now. Add a regression test that is red without the fix. Remove temporary logs.

Three hypotheses ruled out without progress: STOP, list what you ruled out and how, and ask. Production is down: the `incident` skill first (mitigate, then find the cause).

Report in 4 lines: **Cause**, **Evidence**, **Fix**, **Verified by** ([a worked example](reference/example.md)).

## Learn

Something reusable confirmed (a command, a convention, a pitfall)? Propose one line; only after the user agrees run `node scripts/lessons.mjs add --source debug --kind command|convention|pitfall "<lesson>"` (see the `learn` skill). Never secrets.
