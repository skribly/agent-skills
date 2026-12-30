---
name: review
description: Reviews your own uncommitted changes or branch diff before committing, looking for bugs, missed edge cases, security slips, dead or debug code, convention breaks and missing tests, and reports findings first, ordered by severity, each with file:line and a concrete fix. A pull request mode reviews a whole branch against develop through every gate and writes a draft review that waits for approval. Read-only unless asked to fix. Use for "/review", "$review", "review my changes", "check the diff before I commit", "self-review", "look over what I changed", "anything wrong with this?", "/review pr", "review the whole branch", "review this pull request".
license: MIT
compatibility: Requires Node.js 20+ and git for the scripts.
metadata:
  title: Self-review before commit
  category: quality
  tags: review, diff, bugs, conventions
  version: 0.6.0
---

# Review

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## Scope

- Default: uncommitted changes plus branch commits. Base: `.tasks/workflow.md`, else `conventions.defaultBranch` in the profile, else `origin/HEAD`. An argument (file, directory, commit range) narrows it.
- `pr [<base>]`: the whole branch against `develop` (or the given base) through every gate, as a draft review for approval: [reference/pr-mode.md](reference/pr-mode.md).
- `node scripts/diff-map.mjs [--base <ref>]` prints the files in reading order with the kind of each change, the leftovers in added lines, and changed code without a changed test. Read in that order: `git diff <base> -- <file>`, then only the code needed to judge it (callers, types, the function around the hunk).
- Lessons: `node scripts/lessons.mjs for-diff --base <base>` prints only the lessons for the changed files; check the diff against them.
- Rules: with the agent-skills CLI at hand, `agent-skills rules --check --files <changed files>`; else read the rule files `rules --write` put in the project. Report hits as findings.
- Active task: check the diff against the acceptance criteria in SPEC.md or TASK.md of `.skribly/tasks/<id>/` (older: `.tasks/<id>/`).

## Look for, in this order

For each kind diff-map names, open that section of [reference/checklists.md](reference/checklists.md); then for every file:

1. **Correctness**: conditions, off-by-one, null/undefined, missing await, error paths, races, broken contracts with callers.
2. **Missed cases**: empty, huge or malformed input, permissions, i18n, time zones, mobile and keyboard for UI, old data.
3. **Security**: injection, unescaped output, secrets, missing authorization. Deeper pass: `security-audit` skill.
4. **Leftovers** and **Conventions**: dead code; naming, structure and patterns of this repo; AGENTS.md or CLAUDE.md.
5. **Tests**: changed behaviour without a test, in a project that has tests.

Before you write a finding, try to prove it wrong: name the input that breaks it and follow it through the code. No such input: drop it, or mark it `(?)` with what would confirm it.

## Output: findings first

```
[high] src/cart.ts:88  total ignores discounts when qty is 0  -> reuse computeTotal(items) as in checkout.ts:40
[med]  src/api/user.ts:31  no authorization check on PATCH  -> add requireOwner(req) like orders.ts:22
[low]  src/cart.ts:12  console.log left in  -> remove
Verdict: fix high first
```

- high: wrong result, lost data, a hole, a broken caller. med: a real case mishandled. low: the rest.
- Verdict is one of: `ready to commit`, `fix high first`, `needs a decision: <what>`.
- Findings file: pipe the findings lines and the verdict to `node scripts/findings.mjs write --skill review --base <base>`; it writes `.skribly/findings/review.json`.
- No praise, no summary of the diff. Nothing found: one line saying so and what you checked. Do not change code unless asked; then fix only the accepted findings.

## Learn

Something reusable confirmed? Propose one line; only after the user agrees run `node scripts/lessons.mjs add --source review --kind command|convention|pitfall "<lesson>"` (see the `learn` skill). Never secrets.
