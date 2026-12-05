---
name: adr
description: Writes an architecture decision record in MADR 4.0.0 with the four fields Skribly requires (Confidence, Reopen when, Exit plan, Confirmation naming its fitness function), numbers it, keeps the index of the repository's .docs/adr folder, refuses to edit an accepted ADR and supersedes it with a link instead. Use for "/adr", "$adr", "write an ADR", "record this decision", "we chose X over Y", "supersede ADR 0007", before code that is costly to reverse lands.
license: MIT
compatibility: Requires Node.js 20+.
metadata:
  title: Architecture decision record
  category: docs
  tags: adr, madr, decisions, architecture
  version: 0.4.0
---

# ADR

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

When an ADR is required is set by the decision rule in the plan's `rules.md`; read it there. An ADR lands before the code that depends on it and stays about one page. Reply in the user's language; write the ADR in English.

## 0. Read the repository's own rules, never a copy

1. Folder: `.docs/adr/` of the repository you run in. Org-wide decisions belong in the core repository's `.docs/adr/`; a choice that binds one repository stays in its own folder. Ask once if it is unclear which.
2. Read `.docs/adr/template.md` (the repository's template) and `.docs/adr/README.md` (the index), then the two or three most recent ADRs as examples of tone and length. When the folder has no template the script falls back to a built-in MADR 4.0.0 minimal template that already carries the four fields.
3. If an MCP server of the project is connected (a docs or knowledge server), prefer it to look up related decisions; the folder stays the source of truth.

## 1. Is it a new decision?

- Search the index and `grep -ril "<keyword>" .docs/adr` for an ADR on the same subject. A match that is `accepted` is never edited: go to step 4.
- A match that is `proposed` is edited in place (run `node scripts/adr.mjs guard <file>` first; it exits 1 for any decided ADR). Path relative to this file.
- Not costly to reverse (a rename, a local refactor, a version bump within policy): say so and write no ADR.

## 2. Create it

`node scripts/adr.mjs new "<decision as a short statement>"` writes `NNNN-title-with-dashes.md` with status `proposed`, updates the index and prints the path. The number is the next free one; never pick it by hand.

## 3. Fill it in

Facts from the conversation and the code, cited by path; unknown means ask, never invent. Sections, in the template's order:

| Section | Content |
|---|---|
| Context and Problem Statement | the situation and the question, 2 to 3 sentences |
| Considered Options | at least two, including "do nothing" when real |
| Decision Outcome | the chosen option and the reason; Consequences as good and bad |
| Confidence | `high`, `medium` or `low`, then one sentence why |
| Reopen when | an observable trigger (a number, a date, a release), not "if needed" |
| Exit plan | the steps and cost to replace this choice, and what stays untouched |
| Confirmation | the fitness function that confirms it: a named check, test or CI job, with its path or command |

If no fitness function exists yet, name the one to write and the task that writes it. Remove every `TODO`. Keep it to one page.

## 4. Supersede an accepted ADR

Never edit the body of an accepted ADR. `node scripts/adr.mjs supersede <number> "<new decision>"` creates the new ADR with `Supersedes [ADR-NNNN](file)` and changes only the old file's status line to `superseded by ...`. Then fill the new one as in step 3, explaining what changed since.

## 5. Check and hand over

1. `node scripts/adr.mjs check` validates headings, the four fields, `Confidence` values and leftover `TODO` in decided ADRs. Fix and rerun; never weaken the check.
2. Status stays `proposed` until the owner or the people named in `decision-makers` agree. Set it to `accepted` only on their explicit yes, then run `check` again.
3. Do not commit unless asked (then use the `commit` skill; a docs-only commit follows the project's convention).

## Report

Say in at most 4 lines: the file path, the decision in one sentence, the confidence and the fitness function named, and what needs a human (acceptance, a missing check).
