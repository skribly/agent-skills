---
name: debug
description: Finds the root cause of a bug before changing code by reproducing it, narrowing it down with targeted logs, bisecting or a minimal case, confirming the cause with evidence, then applying the smallest fix and proving it with the same reproduction. Use for "/debug", "$debug", "why does this happen", "this is broken", "find the bug", "it worked yesterday", "find the root cause", "this test is flaky on CI", stack traces or regressions.
license: MIT
compatibility: Requires Node.js 20+ for the lessons and repro-loop scripts.
metadata:
  title: Root-cause debugging
  category: quality
  tags: bugs, debugging, bisect, regression
  version: 0.4.0
---

# Debug

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## 1. Reproduce

Exact steps or command, expected vs actual. Turn it into a command or a failing test when you can. Cannot reproduce: gather facts first (versions, environment, input data, logs, since when) instead of theorising.

Repro loop: `node scripts/repro-loop.mjs run -- <command> [args]` runs it and keeps the history in `.tasks/repro/`; rerun `run` (no command needed) after each change: it says reproduces, passes, same or changed output. What only a person can see: add `--confirm "<what to look at>"`; exit 3 means ask the person, then record the reply with `answer yes|no`. A person at a terminal can use `watch -- <command>` instead.

## 2. Read the evidence

The full error and the top stack frames in project code (skip framework frames). Grep the exact message text. Check what changed recently: `git log --oneline -15 -- <path>`, `git log -S "<code>"`.

## 3. Narrow down

- Write at most 3 hypotheses; test the cheapest one first.
- Tools: a targeted log or debugger at the boundary, minimal input, toggling config or feature flags, `git bisect run <command>` for regressions.
- Logs: print the actual values, run, read, then remove the logs.

## 4. Confirm the cause

State it with evidence, e.g. "`total` is NaN because `qty` arrives as the string "2" from the form (src/cart.ts:42, logged value)". Anything unproven stays labelled as a hypothesis.

## 5. Fix the cause, not the symptom

- Smallest change at the source. No try/catch to silence errors, no special case for the failing input, no retries hiding a race.
- Grep other callers of the same path; they may share the bug.

## 6. Prove it

Run the same reproduction (`repro-loop.mjs run`): it must pass now, and be confirmed when it needs a person. Add a regression test if the project has tests. Remove temporary logs.

Three hypotheses ruled out without progress: STOP, list what you ruled out and how, and ask.

Report in 4 lines: **Cause**, **Evidence**, **Fix**, **Verified by**.

## Learn

Confirmed something reusable about this project here (a command that works, a convention, a pitfall)? Propose it as one line; only after the user agrees run `node scripts/lessons.mjs add --source debug --kind command|convention|pitfall "<lesson>"` (see the `learn` skill). Never secrets.
