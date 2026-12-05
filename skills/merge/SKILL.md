---
name: merge
description: Finishes a branch whose work is done - checks it is clean and green, brings in the latest integration branch, merges it into the integration branch (develop by default) the way the project does it (a merge commit, or a squash where the project squashes), pushes, and removes the branch and its worktree, local and remote, only after the user agrees. Never touches the release branch and never force pushes. Use for "/merge", "$merge", "merge this into develop", "finish the branch", "clean up the worktree".
license: MIT
compatibility: Requires git.
metadata:
  title: Finish a branch into develop
  category: workflow
  invocation: manual
  tags: git, merge, branch, worktree
  version: 0.4.0
---

# Merge

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

## Steps

1. **Ready?** `git status --short` is empty, the branch is pushed, and the checks pass (`test-loop`). If not, stop and say what is missing.
2. **Which way?** The integration branch and merge style come from `.tasks/workflow.md`, then the profile, then the repository's history (`git log --merges --oneline -5 <base>`). Default: a `--no-ff` merge into `develop`. A project that squashes gets one commit with a Conventional Commit message.
3. **Update first**: `git fetch` and merge the latest base into the branch; resolve conflicts with the user, never by taking one side blindly; run the checks again.
4. **Show** the commits and the diff stat that will land, and wait for "ok".
5. **Merge and push** the base. Never push to the release branch (`main` where `develop` exists) from this skill: a release is the `release` skill's job.
6. **Clean up after a second ok**: delete the branch locally and on the remote, and remove its worktree (`git worktree remove`) when the work lived in one. Delete `node_modules` and build output inside that worktree first only if it is not removed.

## Rules

Never force push, never `reset --hard` a shared branch, never delete a branch with commits that are not on the base (`git branch --no-merged`).
