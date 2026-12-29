# Specs

One file per task that needs a spec, written by the `spec` skill: implement-ready, split into phases, each phase with its own check. A spec is cut from a task of a plan in `.tasks/plans/`, from a tracker issue or from a request. The `task` skill works an approved spec phase by phase.

## Naming

`SPEC-<slug>.md`: the slug is the task's short English kebab-case name, such as `SPEC-cart-discounts.md`. The same slug names the task branch and the task folder (`.skribly/tasks/<slug>/`).

## What a spec contains

- The title, `Status:`, `Plan:` (the plan file and task number it came from, or `none`) and `Source:` (tracker id, plan task or request).
- `## Goal`: what changes for whom, and why, in one or two lines.
- `## Scope`: in and out. Anything not listed as in is out.
- `## Touches`: the files and modules that change, with what changes in each.
- `## Contracts`: inputs, outputs, API shapes, schema and config changes; `none` when nothing crosses a boundary.
- `## Phases`: `### Phase <n>: <name>`, its steps as checkboxes, and one `Check:` line with the exact command or the observable result. Each phase leaves the project working.
- `## Done when`, `## Risks` (each with its fallback) and `## Questions` (each with who answers).

`node scripts/spec.mjs check <file>` (in the `spec` skill) reports a missing section, a phase without a check and placeholders left in an approved spec.

## Life cycle

`Status:` is one of `draft` (written for approval, no code yet), `approved` (the person agreed; work may start), `done` (every phase checked and the person agreed) and `archived` (kept for the record in `archive/` here, or as `.docs/archive/<date>-<slug>-spec.md` when the team wants it in git). A spec changes after approval only with the person's OK, and the change is noted under `## Questions` with its answer.
