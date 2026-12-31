---
name: docs-sync
description: Checks that a change a user can see updated, in the same change, the Polish and English language files (same keys), the repository's .docs/, CHANGELOG.md and the matching docs.skribly.pl page, by the rule "Docs move with the code" read live from the plan's rules.md. Read-only, it reports what is missing and the agent adds it. Use for "/docs-sync", "$docs-sync", "did I update the docs", "check docs and translations before merge", "docs move with the code", "sync the docs with this change".
license: MIT
compatibility: Requires Node.js 20+ and git.
metadata:
  title: Docs move with the code
  category: docs
  tags: docs, changelog, i18n, translations, rules
  stacks: skribly
  version: 0.7.0
---

# Docs sync

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Reply in the user's language; write docs and changelog entries in English, user-facing text in the Polish and English language files.

## 0. Read the live rule, never a copy

1. Plan folder: `.docs/plan` of the repository, or `skriblyCore/.docs/plan` beside it. Pass `--plan <dir>` to the script when it is elsewhere.
2. `node scripts/docs-sync.mjs rule` (path relative to this file) prints the rule "Docs move with the code" of `rules.md` as it stands today, followed by the rule "Finished work leaves the TODO" when the plan has it. The plan wins over this file. Read the repository standard bullets beside it for the shape of `.docs/`, `CHANGELOG.md` and language files.
3. If an MCP server of the project is connected (docs, tracker), prefer it to find the docs page and the ticket of the change; the files stay the source of truth.

## 1. Check

`node scripts/docs-sync.mjs check --base develop --repo <dir>` looks at the diff against the base branch plus the working tree and prints one line per requirement (pass, FAIL, manual, n/a):

- a change is user-visible when it touches `src/`, `app/`, `pages/`, `components/`, `public/`, `cli/`, `bin/`, `skills/`, `packages/` or `apps/` outside tests and Markdown, or any language file; pass `--visible <regex>` for another layout. Nothing visible: nothing is required. The script cannot tell an internal rename from a visible change: any source file under those folders counts, so only a test, Markdown or a file outside them leaves nothing required;
- language files: both Polish and English changed, and each `pl`/`en` JSON pair holds exactly the same keys;
- `.docs/` changed, in the right subfolder of the topic;
- `CHANGELOG.md` has an entry under Unreleased;
- no file named TODO, ROADMAP or PLAN (Markdown or text) outside `.docs/`; the generated `.docs/TODO.md`, `.docs/plan/` and `.docs/archive/` are allowed, and inside `.docs/` a file beside `TODO.md` counts too. This line runs for every change, visible or not;
- `.docs/TODO.md` lists no step the plan marks as done (every task box of `steps/<id>.md`, or of its `-A` and `-B` halves, ticked); without a plan it is reported as manual, without a `.docs/TODO.md` as n/a;
- the docs page: reported as manual outside `skriblyDocs`. Open the matching page there (`src/content/docs` and its `/pl/` twin) and confirm it changed in the same merge.

## 2. Fix what failed

- Add the missing keys in both languages in the same commit as the text; Polish is written as Polish, not translated word for word.
- Update the page of `.docs/` that describes the behaviour, or add one in the right topic folder; keep it short and true to the code.
- Add the changelog line in the Keep a Changelog group (Added, Changed, Fixed, Removed).
- A stray TODO, ROADMAP or PLAN file: `git mv` it to `.docs/archive/` with the date in its name. A TODO that lists a finished step: run the generator of the plan (`node .tools/sync-todos.mjs` in core) instead of editing the generated part by hand.
- A fix is a normal commit on a short branch; a commit that changes only documentation ends its subject with `[skip ci]`.
- Never loosen the check or mark a requirement n/a by hand to pass it.

## Report

At most 5 lines: the result per requirement, what was added, and what is manual or waits for the docs repository.
