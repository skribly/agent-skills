---
name: release
description: Walks the project's release checklist (changelogs, dependency updates, contract versioning, registry, vendor sync, tags and releases, the weekly routine) and runs read-only repository checks before a release - develop clean, package.json and VERSION in step, CHANGELOG entry present, tag free. It never tags or publishes; the person who cuts the release does. Not for bumping a version, merging into main or publishing a package. Use for "/release", "$release", "prepare the release", "release train 0.3", "is this ready to release", "run the weekly routine".
license: MIT
compatibility: Requires Node.js 20+ and git.
metadata:
  title: Release checklist
  category: workflow
  invocation: manual
  tags: release, changelog, train, versions, tags
  stacks: skribly
  version: 0.7.0
---

# Release

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Reply in the user's language; write changelogs and notes in English.

## 0. Read the live checklist, never a copy

1. Plan folder: `.docs/plan` of the repository, or `skriblyCore/.docs/plan` beside it. Pass `--plan <dir>` to the script when it is elsewhere.
2. `node scripts/release.mjs checklist` (path relative to this file) prints section 9.3 of `release-train.md` as it stands today, each item with its text. Walk it item by item; the plan wins over this file.
3. Read the versions rule of 9.1 for the train in hand.
4. If an MCP server of the project is connected (docs, tracker, GitHub), prefer it to look up the docs page of the version, open issues and CI status; the files and `gh` stay the source of truth.

## 1. Check the repository

`node scripts/release.mjs check <version> --repo <dir>` is read-only and prints pass or FAIL per line:

- `develop` or a `train/*` branch is checked out, never `main`; the tree is clean.
- `package.json` and `VERSION` agree (when both exist).
- `CHANGELOG.md` has `## [<version>]` or a filled `## [Unreleased]`.
- The tag `v<version>` does not exist yet; a tag is never moved.
- `main` is an ancestor of `develop` (a hotfix on `main` was merged back).

Fix what fails in a short branch (`chore/<slug>`) merged into `develop`; never loosen the check.

## 2. Walk the rest

- Changelog: the entry follows Keep a Changelog; the train note and the docs page of the version exist (docs move with the code, `rules.md`). A train does not ship while docs.skribly.pl lacks an entry for the released version.
- Run the repository's full gate (`npm run check` or the profile's command) and report its real output once.
- Versions and tags come from the train script named in the checklist, not by hand. This skill never edits a `version` field, never runs `git tag` and never merges into `main`.
- Publishing, registry settings, tokens, GitHub Releases on public repositories and DNS are the owner's. Record each as blocked with the exact command or click path.
- The weekly routine is the last item of the checklist: do its steps in order and list what changed.

## Report

At most 6 lines: the version, each check with its result, which checklist items are done and which wait, what is blocked on the owner with the exact command.
