---
name: gate-convention
description: A review gate for the project's own conventions - collects the rules of AGENTS.md (and nested ones above the changed files), CLAUDE.md and the conventions of .skribly/project.json into a numbered checklist, checks the diff against each rule and reports findings first, each with file line, the rule it breaks and its source, and a concrete fix. Not a bug hunt (review) or a security pass (security-audit). Read-only unless asked to fix. Use for "/gate-convention", "$gate-convention", "check the conventions", "does this follow AGENTS.md", "convention gate", after each phase of a spec and before a commit.
license: MIT
compatibility: Requires Node.js 20+ for the rules script and git.
metadata:
  title: Convention gate
  category: quality
  tags: review, conventions, agents-md, gate
  version: 0.4.0
---

# Gate: conventions

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their conventions and lessons are part of the gate. No profile: suggest the `project` skill once.

This gate checks only what the project itself wrote down. Bugs belong to the `review` skill, security to `security-audit`, design to `design-review`, machine-written leftovers to `deslop`.

## 1. Collect the rules

1. Changed files: `git diff --name-only <base>...HEAD` plus `git diff --name-only HEAD` (base: `.tasks/workflow.md`, else `conventions.defaultBranch`, else `origin/HEAD`). An argument (file, folder, range) narrows it.
2. `node scripts/rules.mjs <changed files...>` (path relative to this file) prints the checklist `R1  AGENTS.md:31  <rule>`: the bullets of the rule sections of the root AGENTS.md and of every nested AGENTS.md above a changed file, CLAUDE.md when it is more than a pointer, and the profile's conventions.
3. Lessons for these files: `node scripts/lessons.mjs for-diff --base <base>` prints only the scoped lessons that match them (see the `learn` skill); a convention or pitfall lesson counts as a rule.
4. No rule found: say so in one line and check only against the patterns of the code around the change.

## 2. Check the diff against each rule

- Read the diff file by file (`git diff <base> -- <file>`), only the added and changed lines and the code they need.
- A rule applies only where its words say it does; never stretch a rule to cover a taste.
- Typical rules: naming and language of identifiers, folder layout, which module may import which, comment and header rules, error and logging style, config and environment variables, test location, commit and branch style, files never to edit by hand (generated files, copies).
- Rules that conflict: the nearer AGENTS.md wins over the root one, the profile's hand-set notes over detection; name the conflict as a finding of its own.

## 3. Output: findings first

```
[high] src/api/orders.ts:14  imports from src/db directly  -> R4 AGENTS.md:22 "routes reach the database through services"; call orderService.find
[med]  src/cart/total.ts:3   comment outside the header block  -> R9 AGENTS.md:31; move the reason into the header or delete it
[low]  skills.json          edited by hand  -> R12 AGENTS.md:40 "generated, never edit"; run npm run manifest
Verdict: fix high first
```

- Severity: `high` breaks a rule marked as never or must, or one a check enforces; `med` breaks a stated convention; `low` style the rule names but nothing enforces.
- Every finding cites the rule id and its source. A suspected break you cannot confirm gets `(?)` and what would confirm it.
- Verdict: `follows the conventions`, `fix high first`, or `needs a decision: <rule conflict>`.
- No praise, no summary of the diff. Do not change code unless the user asks; then fix only the accepted findings.

## 4. When a rule keeps breaking

The same rule broken twice in a session: propose a guard (a lint rule, a test, a check) through the `correct` skill, or a scoped lesson through `learn`.
