---
name: review
description: Reviews your own uncommitted changes or branch diff before committing, looking for bugs, missed edge cases, security slips, dead or debug code, convention breaks and missing tests, and reports findings first, ordered by severity, each with file:line and a concrete fix. A pull request mode reviews a whole branch against develop through every gate and writes a draft review that waits for approval. Read-only unless asked to fix. Use for "/review", "$review", "review my changes", "check the diff before I commit", "self-review", "look over what I changed", "anything wrong with this?", "/review pr", "review the whole branch", "review this pull request".
license: MIT
compatibility: Requires Node.js 20+ for the lessons script.
metadata:
  title: Self-review before commit
  category: quality
  tags: review, diff, bugs, conventions
  version: 0.6.0
---

# Review

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## Scope

- Default: uncommitted changes (`git diff HEAD --stat`) plus branch commits (`git diff <base>...HEAD --stat`). Base: `.tasks/workflow.md`, else `conventions.defaultBranch` in the profile, else `origin/HEAD`.
- An argument (file, directory, commit range) narrows it.
- `pr [<base>]`: the whole branch against `develop` (or the given base) through every gate, as a draft review for approval: [reference/pr-mode.md](reference/pr-mode.md).
- Read the diff file by file (`git diff <base> -- <file>`), then only the code needed to judge it: callers, types, the function around the hunk. Grep before opening whole files.
- Lessons: `node scripts/lessons.mjs for-diff --base <base>` prints only the lessons for the changed files; check the diff against them.
- Rules: with the agent-skills CLI at hand, `agent-skills rules --check --files <changed files>` prints each rule hit with file, line and source; else read the rule files `rules --write` put in the project. Report hits as findings.
- Active task: check the diff against the acceptance criteria in SPEC.md or TASK.md of `.skribly/tasks/<id>/` (older: `.tasks/<id>/`).

## Look for, in this order

1. **Correctness**: logic and conditions, off-by-one, null/undefined, missing await, error paths, races, broken contracts with callers, wrong data shapes.
2. **Missed cases**: empty, huge or malformed input, permissions, i18n, time zones, mobile and keyboard for UI, backward compatibility, migrations.
3. **Security**: injection, unescaped output, secrets, missing authorization, unsafe deserialization. Deeper pass: `security-audit` skill.
4. **Leftovers**: debug logging, commented-out code, new TODOs, unused imports, variables or functions, unreachable branches, stray files.
5. **Conventions**: naming, structure and patterns used elsewhere in this repo; rules in AGENTS.md or CLAUDE.md.
6. **Tests**: changed behaviour without a test, in a project that has tests.

## Output: findings first

```
[high] src/cart.ts:88  total ignores discounts when qty is 0  -> reuse computeTotal(items) as in checkout.ts:40
[med]  src/api/user.ts:31  no authorization check on PATCH  -> add requireOwner(req) like orders.ts:22
[low]  src/cart.ts:12  console.log left in  -> remove
Verdict: fix high first
```

- Verdict is one of: `ready to commit`, `fix high first`, `needs a decision: <what>`.
- Unsure? Mark `(?)` and say what would confirm it.
- Findings file: pipe the findings lines and the verdict to `node scripts/findings.mjs write --skill review --base <base>`; it writes `.skribly/findings/review.json`, which Skribly Agent shows next to the diff.
- No praise, no summary of the diff. Nothing found: one line saying so and what you checked.
- Do not change code unless the user asks; then fix only the accepted findings.

## Learn

Confirmed something reusable about this project here (a command that works, a convention, a pitfall)? Propose it as one line; only after the user agrees run `node scripts/lessons.mjs add --source review --kind command|convention|pitfall "<lesson>"` (see the `learn` skill). Never secrets.
