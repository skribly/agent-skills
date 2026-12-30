---
name: release-notes
description: Drafts release notes and CHANGELOG entries from git history since the last tag, grouped into breaking changes, features, fixes, performance and other, written for users rather than developers, in the project's existing changelog style, with issue and PR references and never any AI attribution or trailers. Use for "/release-notes", "$release-notes", "write the changelog", "release notes for v2.3", "what changed since the last release", "update CHANGELOG.md".
license: MIT
compatibility: Requires Node.js 20+ and git.
metadata:
  title: Release notes
  category: docs
  tags: changelog, release, git, documentation
  version: 0.7.0
---

# Release notes

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

## 1. Collect (script)

`node scripts/changes.mjs [--since v1.2.0] [--to HEAD] [--all]` (path relative to this file) groups commits since the last tag into a Markdown draft: breaking changes (`!` or `BREAKING CHANGE:`), features, fixes, performance, documentation, dependencies, other. Conventional commits are parsed; free-form subjects are classified by their verb. `chore`, `ci`, `test` and `build` are hidden unless `--all`. Trailers are always dropped.

## 2. Match the project's style

- Read only the top of `CHANGELOG.md` (the latest entry) and any `RELEASE.md` or release template: heading format, version and date style, section names, link style, language.
- Version: ask, or derive from the changes (breaking: major, features: minor, fixes only: patch) and say it is a suggestion.

## 3. Rewrite for readers

- One line per user-visible change, in plain language, starting with what users get ("Export orders to CSV" not "add csv serializer").
- Merge commits that belong together (a feature and its follow-up fixes); drop internal noise (refactors, typos) unless the audience is developers.
- Breaking changes first, each with the migration step users must take.
- Keep references (`#123`, `ABC-12`) in the project's link format; credit contributors only if the project does.
- Never add "Generated with", co-author lines, agent names or emojis that the project does not use.

## 4. Deliver

- Show the draft. After approval: prepend it to `CHANGELOG.md` under the right heading (e.g. Keep a Changelog `## [1.3.0] - 2026-10-29`), or write `.skribly/tasks/<id>/RELEASE.md` for a GitHub or GitLab release.
- Publishing a release or tagging (`gh release create`, `git tag`) only when the user asks in this conversation.

## Report

The version, the draft (or the file it went into), commits deliberately left out, and anything that needs the user's wording (breaking-change guidance, marketing names).
