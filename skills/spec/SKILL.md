---
name: spec
description: Writes an implement-ready spec for one task as .tasks/specs/SPEC-slug.md - goal, scope in and out, the files and contracts it touches, and phases that each leave the project working and end with an exact check - from a plan task, a tracker issue or a request, then waits for approval. The plan skill hands its tasks here and the task skill works an approved spec phase by phase. Use for "/spec", "$spec", "write a spec", "spec this task", "cut task 2 of the plan into a spec", "how exactly do we build this". Not for "implementing an approved spec" (the task skill does) or "a Playwright spec".
license: MIT
compatibility: Requires Node.js 20+ for the spec script.
metadata:
  title: Implement-ready spec
  category: workflow
  tags: spec, phases, planning, checks
  version: 0.7.0
---

# Spec

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once. Reply in the user's language; write the spec in English unless the profile says otherwise.

## When

- A task of a plan (`.tasks/plans/<slug>.md`) that needs more than a few lines of thought, or a task that is large or unclear.
- Not for a fix of one to three files: the `task` skill's short analysis is enough. Not for an epic: the `plan` skill splits it first.

## Input

| Argument                 | Source                                                               |
| ------------------------ | -------------------------------------------------------------------- |
| `<plan slug> <n>`        | task `n` of `.tasks/plans/<plan slug>.md`; `Plan:` links back to it  |
| a tracker id             | the issue, fetched by the `task` skill's `tasks fetch <id>`          |
| free text                | the request; `Source: request`                                       |
| `<slug> check` / `list`  | only run the script (below)                                          |

## Steps

1. Read only what the spec needs: the plan task, the issue, the modules it names. Grep before opening files; read line ranges.
2. Ask at most three questions, only those whose answer changes the spec. The rest goes under `## Questions`.
3. `node scripts/spec.mjs new <slug> --title "<title>" [--plan ".tasks/plans/<plan>.md task <n>"] [--source <ref>]` (path relative to this file). It writes `.tasks/specs/SPEC-<slug>.md` from [templates/SPEC.md](templates/SPEC.md) and the folder's README ([templates/specs-README.md](templates/specs-README.md)) when missing, and never overwrites.
4. Fill it:
   - **Goal** in one or two lines; **Scope** in and out (what is not in is out).
   - **Touches**: files and modules that exist, each with what changes; mark guesses with `(?)`.
   - **Contracts**: inputs, outputs, API shapes (`api-design`), schema (`data-modeling`), config; `none` when nothing crosses a boundary.
   - **Phases**: 2 to 7, in order. Each phase leaves the project working (tests pass, nothing half-wired) and ends with one `Check:` line: the exact command with its expected result, or the observable result a person can see. A phase that cannot be checked is split until it can.
   - **Done when**, **Risks** (each with its fallback), **Questions** (each with who answers).
5. `node scripts/spec.mjs check <slug>` until it prints `ok`; answer each `hint:` line (a vague check, a path that does not exist) or say why it stays. About one screen per phase. How to cut phases and write checks, with a finished spec: [reference/phases.md](reference/phases.md).
6. Show it and wait for the user's OK. On yes: `node scripts/spec.mjs status <slug> approved` (it refuses while a check or a placeholder is missing).
7. Hand over: `/task <slug> go` works the approved spec phase by phase (branch, stages, the phase's check, the `gate-convention` gate, commit after OK). The plan's task line gets `Spec: .tasks/specs/SPEC-<slug>.md`.

## Life cycle

`draft` -> `approved` (the person) -> `done` (every phase ticked and checked, the person agrees) -> `archived`. A change after approval needs the person's OK and is recorded under `## Questions` with its answer. `node scripts/spec.mjs list` shows every spec with its status and finished phases.

## Rules

- No code and no branch in this skill. No estimates unless asked (the `estimate` skill).
- Name only files, commands and modules that exist; never invent an API.
- `.tasks/` stays out of git; a spec the team wants kept goes to `.docs/archive/<date>-<slug>-spec.md` on purpose.

## Report

The spec path, the phases with their checks in one line each, the open questions, then `Approve? [Y/edit]`.
