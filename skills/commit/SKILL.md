---
name: commit
description: Proposes a commit message in the project's own convention (read from .tasks/workflow.md or inferred from git log), shows it with the exact file list and commits only after explicit approval. Never adds Co-Authored-By, "Generated with" or any other trailer, and never pushes, merges or amends unless asked. Use for "/commit", "$commit", "commit this", "commit the changes", "write a Conventional Commit", "commit message", "what should the commit say", or splitting changes into clean commits.
license: MIT
compatibility: Requires Node.js 20+ and git.
metadata:
  title: Commit in project style
  category: workflow
  invocation: manual
  tags: git, commit, conventions
  version: 0.4.0
---

# Commit

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Branch choice, a diff kept to the task, the message format, scopes from the profile, and good and bad messages side by side: [reference/rules.md](reference/rules.md). Read it when a commit is not obvious.

## 1. Convention

- `.tasks/workflow.md` has `Commit:` and `Commit example:` lines: they win. Next: `conventions.commitStyle` and `commitLanguage` in `.skribly/project.json`.
- Otherwise run `node scripts/convention.mjs` (path relative to this file). It prints the dominant pattern, language, casing, typical length and real examples, preferring the user's own commits. Mimic them exactly.

## 2. What goes in

- `git status --short`, `git diff --stat` and `git diff --cached --stat`. Read full diffs only where the stat is not enough to describe the change.
- Already staged files: commit exactly those unless the user says otherwise.
- Unrelated changes: propose separate commits (one line per commit: message + files). Never mix in `.env`, secrets, build output, `.tasks/` or stray debug files; point them out instead.

## 3. Message

- Subject: imperative, says what and why, within the project's usual length (72 chars if unsure).
- Task id: from STATE.md or the branch name when the convention includes one.
- Body only when the project uses bodies or the reason is not obvious.

## 4. Ask

```
<message>
Files: src/cart.ts, src/cart.test.ts
Commit? [Y/n/edit]
```

## 5. Commit (after yes)

`git add <listed files>` (never `-A` or `.`), then `git commit -m "<subject>"` (plus `-m "<body>"`). Print the short hash.
A hook rejects it: show its one-line reason, fix the cause, retry once. Never `--no-verify`.

## Never

- Trailers or footers: `Co-Authored-By`, `Generated with ...`, agent links, emoji signatures. `Signed-off-by` only if the project requires it, and then only the user's.
- Push, merge, rebase, tag, force, or `--amend` on a pushed commit, unless the user asks in this conversation.

Safety net: `agent-skills hooks install` adds a commit-msg hook that strips AI trailers even if a tool inserts them.
