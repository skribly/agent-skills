---
name: tracker-write
description: Drafts the texts a developer posts to others, for their approval before anything is sent - a new issue, a comment on an issue (progress, a question, an estimate, a hand-off), a pull or merge request description, a review reply. Built from the task files, the diff and the checks, short and in the reader's language, with nothing posted until the user says so. Use for "/tracker-write", "$tracker-write", "draft a comment", "write the PR description", "open an issue for this".
license: MIT
compatibility: Requires git; posting uses gh, glab or the tracker's own CLI.
metadata:
  title: Draft tracker and review texts
  category: workflow
  invocation: manual
  tags: tracker, issue, comment, pull request
  version: 0.6.0
---

# Tracker write

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

## Steps

1. Ask or infer what to write and for whom: a client or PM (plain words, no code), a reviewer (what changed and how to check), a teammate (the hand-off).
2. Gather only the facts you need: the files of `.skribly/tasks/<id>/` (older: `.tasks/<id>/`), `git diff <base>...HEAD --stat`, the check results, the tracker's last comments.
3. Draft it in the `writing` skill's style:
   - **Issue**: title, what happens, what should happen, steps or context, acceptance criteria.
   - **Comment**: the news first (done, blocked, question), then the details, then what you need from them.
   - **Pull request**: why, what changed (bullets by area), how to test, risks, screenshots for UI.
4. Show the draft and where it would go. Wait for "ok" or edits.
5. Post only after "ok", with the project's tool (`gh`, `glab`, the tracker's CLI or API that the `task` skill uses). Never post on your own; never include secrets, internal hosts or personal data.
