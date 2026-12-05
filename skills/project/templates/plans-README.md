# Plans

One file per large initiative (an epic, a new module, a migration), written by the `plan` skill. A plan says what the initiative is for and splits it into small tasks; each task that needs more than a few lines of thought gets its own spec in `.tasks/specs/`.

## Naming

`<slug>.md`: a short English kebab-case name of the goal, such as `checkout-redesign.md`. One initiative, one file; never a second file for the same goal.

## What a plan contains

- The goal in one line, `Status:` (see the life cycle) and `Why:` the problem it solves.
- `Out of scope:` what this plan will not do. `Risks:` what could break, each with its fallback.
- `## Tasks`: an ordered list, each with a slug, what it delivers and how it is checked. Every task leaves the project working.
- `Spec:` after a task when it has one: `.tasks/specs/SPEC-<task slug>.md`. A spec links back with its own `Plan:` line.
- `Done when:` the outcome a person can see.

Detail belongs in the specs; a plan stays under about 80 lines.

## Life cycle

`Status:` is one of:

1. `draft`: written, not yet agreed. Nothing is built from a draft.
2. `approved`: the person agreed; specs and tasks are cut from it in order.
3. `done`: every task is done and its check passed.
4. `archived`: kept for the record. Move it to `archive/` here, or, when the team wants it in git, to `.docs/archive/<date>-<slug>.md` on purpose.

Only a person moves a plan to `approved` or `done`. This folder lives under `.tasks/`, which stays out of git.
