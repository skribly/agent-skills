---
name: orchestrate
description: Splits a large job into independent sub-tasks and runs them in parallel with subagents (Claude Code Agent/Task tool, Codex, Cursor or OpenCode agents, or separate sessions) using self-contained briefs and explicit file ownership so they never edit the same files, then merges and verifies the results. Use for "/orchestrate", "$orchestrate", "parallelize this", "split it into subtasks", "use subagents", "do it in parallel", "audits of many pages", or jobs spanning many independent areas such as multi-module migrations, bulk refactors or audits of many pages. Not for "running tests in parallel".
license: MIT
compatibility: No scripts; needs only an agent that reads Agent Skills.
metadata:
  title: Parallel subagents
  category: workflow
  tags: subagents, parallel, planning, worktrees
  loads: reference/brief.md
  version: 0.7.0
---

# Orchestrate

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Every subagent pays for its own context. Parallelise only work that is truly independent (different files or modules, no pending shared design decision). Under ~3 files, or a strictly sequential chain: do it yourself.

## 1. Plan (show it before launching)

Write `.skribly/tasks/<id>/PLAN.md`, or show it inline when small:

| # | Sub-task | Owns (may edit) | Reads | Done when | After |
|---|---|---|---|---|---|

- Each file or glob has exactly one owner. Shared files (package manifests, lockfiles, barrel/index files, routes, i18n catalogs, migrations, CHANGELOG) belong to you; subagents list the changes they need there instead of editing.
- 2-5 sub-tasks per wave; dependent work goes to the next wave.
- Ask `Launch N agents? [Y/n]` unless the user already said go.

## 2. Briefs

A brief is the subagent's only context. Use [reference/brief.md](reference/brief.md): goal, owned files, files to read first, the 3-5 convention lines that matter (pasted, not "follow conventions"), constraints, how to verify, report format.

## 3. Launch

- Claude Code: several Agent/Task tool calls in one message so they run concurrently. Read-only research goes to an Explore-type agent.
- Codex, Cursor, OpenCode, Gemini: use the built-in subagent or background-agent feature if your version has one; otherwise one non-interactive run per brief (for example `codex exec "<brief>"`) in its own worktree.
- No subagents at all: run the briefs one by one yourself, saving STATE.md and clearing context between them.
- Parallel code edits: give each sub-task its own git worktree (`git worktree add ../<repo>-wt-<n> -b <branch>-<n>`) unless ownership is strictly disjoint.

## 4. Merge and verify

1. Read the reports, not the transcripts. Check ownership was respected: `git diff --name-only` per worktree or branch against the plan.
2. Bring the branches together (`git merge --no-ff` or cherry-pick, locally) and apply the shared-file changes yourself, once.
3. Run checks for the union of changes (`test-loop` skill). Conflicts or failures: fix them yourself or launch one narrow follow-up brief. Never relaunch a whole wave.
4. Record each sub-task's outcome in STATE.md and report: done, failed, needs a decision. Remove worktrees you created (`git worktree remove`).
