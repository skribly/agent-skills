# Skills catalog

65 skills in six groups. Every skill is a folder `skills/<name>/` with a short `SKILL.md` (read when the skill runs),
optional `reference/*.md` (read only when needed) and `scripts/*.mjs` (Node, no dependencies) that do the mechanical
work and print short results. Invoke them as `/name` (Claude Code, Cursor, Gemini, OpenCode, Copilot, Devin) or
`$name` (Codex), or just describe what you want: agents pick skills by their description.

Every skill reads `.skribly/project.json` (the project profile written by `project`) and `.skribly/lessons.md`
(confirmed lessons written by `learn`) before it starts, and falls back to its own detection when they are missing.
How the skills hand work to each other, from a Tracker issue to the `skills.task.completed` event: [ecosystem.md](ecosystem.md).

The machine-readable list is [`skills.json`](../../skills.json). `category` in that file uses the stable contract
values (`workflow`, `quality`, `docs`, `audit`, `meta`); the groups below are for reading.

## Which skill, when two look alike

| You want                                     | Take                                                   | Not                                                                                                            |
| -------------------------------------------- | ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| to split a large goal into tasks             | `plan`                                                 | `spec` (one task, with phases), `plan-step` (the work packages of a Skribly plan)                              |
| to look over your own change before a commit | `review`                                               | `gate-convention` (only the rules the project wrote down), `deslop` (only machine-written noise)               |
| to know what else a change can break         | `blast-radius`                                         | `review` (the change itself)                                                                                   |
| to know which tests to write                 | `guide-tests`                                          | `backend-tests`, `api-tests`, `e2e-tests` (they write them), `prove-tests` (are they any good?)                |
| to run the right checks while working        | `test-loop`                                            | `verify` (the running application), `e2e-check` (one walk through a feature), `browser-check` (one screenshot) |
| to find out why something fails              | `debug`                                                | `incident` (users are waiting: stop the damage first)                                                          |
| to make something faster                     | `perf-backend` (queries, code), `pagespeed` (the page) | `load-test` (how much it can take)                                                                             |
| to decide what an API or a table looks like  | `api-design`, `data-modeling`                          | `api-tests` (does it keep its promise), `db-migrations` (bring it to a live database)                          |
| to stop agents from repeating a mistake      | `correct` (make it impossible), `learn` (remember it)  | `train-skills` (fit the skills to a new project)                                                               |
| to move to a new version                     | `upgrade` (one major, by its guide)                    | `deps-update` (many small ones), `framework-guide` (write for the version you have)                            |

## Workflow

### task

Runs a task from a tracker issue or a sentence to an approved local commit: fetch by script, small or large analysis
(SPEC.md for approval), branch after approval, stages with `STATE.md` updated after each, checks, commit after OK.

- **Use when** you start, resume or hand over any piece of work.
- **Examples**: `/task 482` · `$task SHOP-42` · `/task https://github.com/org/app/issues/7` · `/task fix the price sorting` · `/task 482 estimate` · `/task 482 plan` · `/task 482 pr` · `/task 482 comment` · `/task` (resume the current branch's task).
- **Scripts**: `tasks.mjs` (fetch, attachments, list, notes, comment-draft, event, detect, check), `lessons.mjs`. Setup: [trackers.md](../how-to/trackers.md).
- **Notes first**: your own `.skribly/tasks/<id>/NOTES.md` (`tasks notes <id> --init` writes the template) is read before any search. A second task while another one's changes are in the tree: a separate `git worktree` next to the project ([worktree.md](../../skills/task/reference/worktree.md)).

### project

Detects the stack, the install, dev, build, test, lint, typecheck and format commands, the commit style and language,
the base branch, CI and containers, and keeps them in `.skribly/project.json` (schema of `@skribly/core`). Values set
by hand are never overwritten; a value deleted by hand stays deleted. A folder whose path is not made of plain segments
(letters, digits, dot, underscore, hyphen; no `..`, no leading hyphen) never goes into a command and is reported as
skipped; a command in an existing profile that holds a line break or starts with a `cd` into such a folder, and a
`conventions.defaultBranch` that is not a plain branch name, are dropped and reported. The check does not judge the
rest of a command: show the profile commands of a repository you did not write before running them.

- **Use when** you start in a new repository, the stack changed, or a skill reports that the profile is missing.
- **Examples**: `/project` · `$project` · "which commands does this repo use?" · `agent-skills project --dry-run`.
- **Scripts**: `project.mjs` (with `stack.mjs`; also run by `agent-skills install --scope project`).

### plan-step

Writes or expands a work package (`steps/F5.md` style) in the exact shape of section 23.6 of the plan's `agents.md`:
headings in order, tasks with Files, Do and Check, Owner actions, Verification, Done when, Risks and fallbacks. It reads
the template and an existing step live, never from a copy, and keeps task ids and section references stable. It writes
a plan; running a step is the `run-step` skill.

- **Use when** a foundation step or a wave needs its tasks written or extended.
- **Examples**: `/plan-step F9 "Status page"` · "expand wave W3 into tasks" · "add a task to F5".
- **Scripts**: `plan-step.mjs` (template, add-task, check, ids).

### run-step

Runs one work package (`steps/F5.md` style) by the step protocol of section 23.3 of the plan's `agents.md`, read live:
one task at a time, a short `<type>/<slug>` branch from `develop`, the task's check, a Conventional Commit with explicit
paths, a `--no-ff` merge into `develop`, push, tick. `main` is never touched before the audit, and owner-only actions
are recorded as blocked. Writing a package is the `plan-step` skill.

- **Use when** a written step file is to be carried out.
- **Examples**: `/run-step F5` · "do the next task of the work package" · "execute steps/F6.md".
- **Scripts**: `run-step.mjs` (protocol, tasks, next, branch, guard, finish, tidy). `tidy` is the check before a step is reported as done: it prints the rule "Finished work leaves the TODO" from the plan and lists hand-written TODO, plan or roadmap files outside `.docs/archive/` (with the dated `git mv` target), scratch, backup and notes files, and untracked files; exit 1 when any is found.

### release

Walks the release checklist of section 9.3 of the plan's `release-train.md`, read live, and runs the read-only checks of
a repository before a release: `develop` clean, `package.json` and `VERSION` in step, a `CHANGELOG.md` entry, the tag
free, `main` behind `develop`. It never bumps a version, tags, merges into `main` or publishes; the train script and
the owner do.

- **Use when** a version is about to be released, or the Monday routine is due.
- **Examples**: `/release 0.3.0` · "is this ready to release" · "run the weekly routine".
- **Scripts**: `release.mjs` (checklist, check).

### standard

Checks a repository against the Skribly standard and guides the repair. One read-only script runs, from the repository,
the checks the standard ships in its own `.tools/` (a tool that is absent is a failure, "missing from .tools/: sync it
from skribly/core"; only `sync-todos` is skipped when absent): `check-standard` (always with `--links`, and with
`--docs-only` when there is no `package.json`), `check-headers`, `check-licenses`, `check-build` and `check-wording` on
the build folder (`dist`, `site/dist`, `out/renderer`, `.next/static` or `--build <dir>`; skipped with "nothing built" otherwise),
`sync-todos --check`, whether `.tools/synced-from.json` names a source commit, and `agent-files --check` through this
CLI. It adds checks only where core has none: the script names `build`, `test`, `lint` and `typecheck` where the
repository has the tool, and `core.hooksPath` equal to `.tools/hooks`. It prints one line per check, the first 20 lines
of each failure and a summary; exit 0, 1 or 2. The checks are scripts of the repository and are executed, so use it on
repositories you trust. A repository without `.tools/` is not on the standard; `reference/first-time.md` says how the
tools arrive from `skribly/core`. The repair loop fixes one failed check at its source and never edits `.tools/`.

- **Use when** a repository is to be checked or brought to the standard.
- **Examples**: `/standard` · "is this repository on the standard" · "sprawdź standard repozytorium".
- **Scripts**: `standard.mjs` (`--project`, `--build`, `--json`).

### slice

Scaffolds a command or query slice, or a whole module, in an app made from the Skribly app template. It holds no copy
of the conventions: it derives the new files from the app's own reference module (`notes` in the template) by renaming
it, so the `(input, deps)` shape, the `input.ts`, `handler.ts` or `query.ts`, `route.ts` split, the handler that
authorises first and opens one tenant transaction for the organisation it checked, the outbox of a command and the MCP
`tool.ts` come from the files as they are today. It wires the new slice into the module's `index.ts` and a new module
into `src/app.ts` and the list of module schemas, refuses a route another slice serves, and checks what the boundary
rules cannot see. `reference/swap-a-dependency.md` is the branch-by-abstraction recipe for replacing a library.

- **Use when** a use case needs a new slice, or a new owner of data needs a module.
- **Examples**: `/slice tasks/complete-task` · "add a query slice to the notes module" · "nowy moduł faktur".
- **Scripts**: `slice.mjs` (conventions, module, new, check).

### seed

Writes or extends the deterministic seeds of a module of an app made from the template: `seed:minimal` and
`seed:demo`, ids and times from the seed context, demo rows in Polish and English for the demo organisations, written
through the tenant transaction and skipped when they exist. A new `seed.ts` is the reference module's seed with its
row interface, demo array and row mapping rebuilt from the module's `schema.ts` and a rows file the agent writes; an
existing one is extended by appending, so no id moves. The rows are validated first (organisations, people, both
languages, columns, required values).

- **Use when** a module needs demo data or more of it.
- **Examples**: `/seed tasks` · "add two demo notes" · "dodaj dane demo do modułu".
- **Scripts**: `seed.mjs` (inspect, write, check).

### docs-sync

Checks the rule "Docs move with the code", read live from the plan's `rules.md`: when a change a user can see lands, the
Polish and English language files (with equal keys), the repository's `.docs/`, `CHANGELOG.md` and the matching
docs.skribly.pl page change in the same merge. Read-only; it reports what is missing and the agent adds it.

- **Use when** a feature or text change is about to be committed or merged.
- **Examples**: `/docs-sync` · "did I update the docs and translations" · "check docs move with the code".
- **Scripts**: `docs-sync.mjs` (rule, check). `check` also fails on a file named TODO, ROADMAP or PLAN outside `.docs/` (the generated `.docs/TODO.md`, `.docs/plan/` and `.docs/archive/` are allowed) and on a `.docs/TODO.md` that lists a step the plan marks as done.

### design-review

Reviews a page or component against the fails-review list of `design.md` 10.5 and the cross-site checklist of section 12,
both read live. A script scans files for emoji icons, purple and blue gradients, glass effects, stock illustration
hosts, missing alt, landmarks, title, meta and hreflang rules, third-party scripts and wording bans; the rest is judged
by eye at 360 and 1440 px in each theme. Read-only.

- **Use when** a page is about to be shown, merged or compared with the other sites.
- **Examples**: `/design-review dist/index.html` · "does this page fail review" · "run the cross-site checklist on this page".
- **Scripts**: `design-review.mjs` (rules, scan).

### commit

Proposes a message in the project's convention and commits the listed files after you approve. Never trailers, never push.

- **Use when** a change is ready to commit, or to split mixed changes into clean commits.
- **Examples**: `/commit` · `$commit` · "commit this as two commits".
- **Scripts**: `convention.mjs` (infers the pattern from your own recent commits). Rules with good and bad examples: [rules.md](../../skills/commit/reference/rules.md).

### handoff

Writes or reads `.skribly/tasks/<id>/STATE.md` so another agent or a fresh session continues without the transcript.

- **Use when** you approach a usage limit, switch agents, end the day, or after `/clear`.
- **Examples**: `/handoff` · `/handoff resume 482` · `$handoff resume 482` (continue in Codex what Claude started).

### orchestrate

Splits big work into independent sub-tasks with self-contained briefs and file ownership, runs them in parallel
subagents or worktrees, merges and verifies.

- **Use when** a job spans many independent modules or pages (migrations, bulk refactors, audits of 30 pages).
- **Examples**: `/orchestrate migrate all forms to the new validation helper` · "use subagents for this".

### estimate

Read-only estimate: deliverables, O/L/P hours, PERT total and range, assumptions, risks, questions for whoever asked for the work.

- **Use when** you need a quote or sizing before planning.
- **Examples**: `/estimate 482` · `/estimate add CSV export to the orders page` · "wycena tego ticketu".

### ci-setup

Creates or fixes GitHub Actions or GitLab CI for the detected stack (lint, types, tests with service databases, build,
caching, concurrency, timeouts) and reviews workflows for injection and unpinned actions.

- **Use when** a project has no CI, CI is slow or flaky, or before making a repository public.
- **Examples**: `/ci-setup` · "add GitHub Actions for this Laravel app" · "is our workflow safe?".
- **Scripts**: `stack.mjs`, `ci-lint.mjs` (+ actionlint when installed), `ci-timing.mjs` (where the minutes of a run go).
- **Depth**: templates for GitHub Actions and GitLab CI; slow and randomly red pipelines.

### deps-update

Safe upgrades: outdated packages grouped by risk, changelogs read for majors, one group at a time with tests and a commit each.

- **Use when** dependencies are behind, Dependabot is red, or before a framework upgrade (the major itself: `upgrade`).
- **Examples**: `/deps-update` · "bump all patch versions" · "dependabot is red".
- **Scripts**: `stack.mjs`, `outdated.mjs` (npm, pnpm, composer, pip, poetry, uv), `dependabot.mjs` (the standard
  `.github/dependabot.yml`: every ecosystem and folder, weekly, minor and patch grouped, security updates apart).

### upgrade

A major version of a framework or runtime by the target version's own migration guide and tool (`next upgrade`,
`ng update`, codemods, `rector`, `django-upgrade`, OpenRewrite): the guide split into areas, each with a failing or
pinning test first, a bump through the package manager, the checks, and the person's OK before the next area.

- **Use when** a framework, ORM or runtime moves a major version; routine bumps stay with `deps-update`.
- **Examples**: `/upgrade` · "move us to Next.js 16" · "migrate to Laravel 12 with the upgrade guide".

### plan

Turns a large initiative into `.tasks/plans/<slug>.md`: goal, out of scope, risks and small tasks, each with what it delivers and its check.

- **Use when** one task would take more than a day or touch several areas; small tasks go straight to `task`.
- **Examples**: `/plan` · `$plan` · "break this epic down".
- **Scripts**: `plan.mjs` (new, check, order, next, list): refuses a check nobody can run, prints which tasks can run side by side.
- **Depth**: how to cut a plan, with a worked example.

### spec

Writes an implement-ready spec for one task as `.tasks/specs/SPEC-<slug>.md`: goal, scope in and out, the files and contracts it touches, and 2 to 7 phases that each leave the project working and end with an exact check. Waits for approval, then hands to `task <slug> go`.

- **Use when** a plan task or a large task needs more than a few lines of thought before code.
- **Examples**: `/spec checkout 2` · `$spec SHOP-42` · "spec the discount codes".
- **Scripts**: `spec.mjs` (new, check with hints, status, list). The folder conventions come from `project` (`tasks-folders.mjs`).
- **Depth**: phases and checks, with a finished spec.

### incident

Leads through an outage: severity, stop the damage, one timeline, updates, and a blameless postmortem. Never acts on
production without a yes.

- **Use when** users are affected right now, or the postmortem is due.
- **Examples**: `/incident` · "production is down" · "should we roll back" · "write the postmortem".
- **Scripts**: `timeline.mjs` (notes and commits to one UTC timeline with the times to detect and mitigate; `suspects` lists what came before).
- **Depth**: the first hour; the postmortem. Template: [POSTMORTEM.md](../../skills/incident/templates/POSTMORTEM.md).

### improve

A live session of small fixes after a feature works: one named item at a time, the smallest change, checked and shown before the next.

- **Use when** the feature works and you want to polish details with the agent watching.
- **Examples**: `/improve` · "let us polish the cart page".

### merge

Finishes a green branch into `develop` the way the project merges, pushes, and removes the branch and its worktree after a second OK.

- **Use when** the work on a branch is done and checked.
- **Examples**: `/merge` · `$merge` · "merge this into develop and clean up".

### tracker-write

Drafts an issue, a tracker comment, a pull request description or a review reply from the task files, the diff and the checks; posts only after your OK.

- **Use when** someone else needs to read about the work.
- **Examples**: `/tracker-write` · "write the PR description" · "draft a comment for the PM".

## Quality and tests

### test-loop

Runs only the checks affected by the change, fixes in a capped loop (3 attempts), condenses logs.

- **Use when** you want green checks for the current change.
- **Examples**: `/test-loop` · "run the tests" · "make CI green".
- **Scripts**: `squeeze.mjs` (log condenser for jest, vitest, pytest, phpunit, go, tsc, eslint and more), `related.mjs` (changed file to test file).

### guide-tests

What deserves a test, the three levels (unit with mocks at the boundary, integration with the real framework, end to end against the running app), one folder per domain under `tests/`, and the switch that turns each level on; the existing layout wins.

- **Use when** you are about to write tests and want the right level and place.
- **Examples**: `/guide-tests` · "unit or integration for this?" · "where do tests go here?".
- **Scripts**: `test-map.mjs` (test files by level and domain, the script for each level).

### prove-tests

Runs the tests of a change in a temporary copy, once with the change (they must pass) and once without it (they must fail), so a test that would be green either way is caught. The working tree is never written to.

- **Use when** tests were just written, above all by an agent, and before a review or a merge.
- **Examples**: `/prove-tests` · "do these tests really test the change?" · "which of my changes does no test notice?".
- **Scripts**: `prove.mjs` (`--base`, `--each` for one hunk at a time, `--with`, `--json`; exit 0 proved, 1 not proved, 2 usage, 3 inconclusive).

### backend-tests

Writes and runs backend tests for the changed code: pytest/Django/DRF, Laravel PHPUnit or Pest, Node with supertest,
Go, Spring. Test database, factories, transactional isolation, mocked HTTP, coverage of changed lines.

- **Use when** new backend code needs tests or a test database must be set up.
- **Examples**: `/backend-tests` · "cover the new orders endpoint" · "add a regression test for this bug".
- **Scripts**: `stack.mjs`, `changed-coverage.mjs` (Cobertura or LCOV + git diff to uncovered changed lines), `test-smells.mjs` (tests that prove nothing or fail at random).
- **Depth**: recipes per stack; doubles, data, time and concurrency.

### api-tests

Contract and integration tests for REST and GraphQL: Schemathesis, Dredd, Hurl, newman or the framework client;
auth flows and error cases.

- **Use when** an API changes, before releasing a public API, or when the spec and the code may disagree.
- **Examples**: `/api-tests` · "check the API against openapi.yaml" · "test the auth flow".
- **Scripts**: `stack.mjs`, `openapi-map.mjs` (one line per operation from a JSON or YAML spec), `api-coverage.mjs` (operations and documented answers no test touches).
- **Depth**: tools with commands; cases by kind of endpoint.

### api-design

Designs an HTTP or GraphQL API before it is built, writes it as an OpenAPI contract, and compares two versions of the
contract for changes that break an existing client.

- **Use when** endpoints are planned, an API is about to be published, or one in use must change.
- **Examples**: `/api-design` · "design the endpoints for bookings" · "is renaming this field a breaking API change?".
- **Scripts**: `openapi-review.mjs` (design findings; `--base` or `--against` for breaking changes).
- **Depth**: decisions with their reasons; how to change an API people use.

### e2e-tests

Playwright specs for changed user flows, only affected specs run, traces on failure, flaky tests fixed at the root cause.

- **Use when** a user-facing flow changes or a Playwright test is flaky.
- **Examples**: `/e2e-tests` · "write an e2e test for checkout" · "this spec fails on CI only".
- **Scripts**: `stack.mjs`, `affected-specs.mjs`, `test-smells.mjs`, `pw-report.mjs` (JSON report to failures, flaky tests and trace paths).
- **Depth**: patterns that keep browser tests few; flaky tests.

### e2e-check

Walks a finished feature in a headless browser, one scenario per acceptance criterion, against the app that already runs, with a screenshot per step; Playwright when the project has it. Never a visible window, never a second copy of the app.

- **Use when** a UI feature works in tests and you want to see it work as a user would, before a pull request.
- **Examples**: `/e2e-check` · "click through the checkout" · "walk the new settings page".
- **Scripts**: `e2e-env.mjs` (browser tool, the running app, warnings about a second copy or a visible window).

### load-test

k6 (or autocannon, Locust) from smoke to load, stress and spike with thresholds; reads results through a summary.

- **Use when** you need capacity numbers, before a launch, or to confirm a performance fix under load.
- **Examples**: `/load-test GET /api/orders at 20 users` · "stress test the search endpoint on staging".
- **Scripts**: `load-summary.mjs` (k6 summary export, handleSummary JSON, autocannon); template `templates/k6-script.js`.

### review

Self-review of the diff before committing: findings first, with severity, `file:line` and a fix.

- **Use when** before every commit or PR. `review pr` reviews the whole branch against `develop` through every gate and writes a draft review that is posted only after approval.
- **Examples**: `/review` · `/review src/billing` · `/review pr` · "anything wrong with this?".
- **Scripts**: `diff-map.mjs` (reading order by kind of change, leftovers, code without a changed test), `lessons.mjs for-diff` (the lessons for the changed files), `findings.mjs`.
- **Depth**: a checklist per kind of change; pull request mode.

### gate-convention

The project's own conventions as a review gate: the rule sections of AGENTS.md (and nested ones above the changed files), CLAUDE.md and the profile become a numbered checklist with sources; the diff is checked against each rule and every finding cites the rule it breaks.

- **Use when** after each phase of a spec, before a commit, or as one gate of `review pr`.
- **Examples**: `/gate-convention` · "does this follow AGENTS.md?" · "check the conventions".
- **Scripts**: `rules.mjs` (the checklist), `lessons.mjs for-diff`.

### debug

Root cause first: reproduce, narrow down, prove, then the smallest fix and the same reproduction as proof.

- **Use when** something is broken, a regression appeared, or a stack trace makes no sense.
- **Examples**: `/debug totals are wrong after applying a coupon` · "it worked yesterday".
- **Scripts**: `trace.mjs` (a stack trace to project frames with source and last commit), `flaky.mjs` (failure rate, and how many green runs prove a fix), `repro-loop.mjs` (reruns the reproduction after each change and compares; `--confirm` asks the person what only a person can see), `lessons.mjs`.
- **Depth**: from symptom to first test; flaky failures; a worked example.

### refactor

Behaviour-preserving refactoring: characterization tests first, then small verified steps.

- **Use when** code must be split, cleaned up or made testable without changing what it does.
- **Examples**: `/refactor split OrderService` · "remove the duplication in these controllers".
- **Scripts**: `hotspots.mjs` (commits x complexity: where a refactor pays), `surface.mjs` (exports, routes and variables removed or changed, with the uses left).
- **Depth**: which move for which problem and its safe order; a worked example.

### db-migrations

Reviews and writes zero-downtime migrations for Django, Laravel, Prisma, Alembic, Flyway and Rails.

- **Use when** a migration touches an existing table, especially a big one.
- **Examples**: `/db-migrations` · "is this migration safe?" · "rename this column without downtime".
- **Scripts**: `stack.mjs`, `migration-lint.mjs` (locks, rewrites, NOT NULL, drops, renames, type changes, FKs, unique constraints, backfills, rollbacks).
- **Depth**: what locks what in PostgreSQL, MySQL and SQLite; a backfill that can be stopped; patterns per framework.

### data-modeling

Designs tables from the questions the application asks and the rules that must never break, or reviews a schema.

- **Use when** a feature needs new tables, or a schema has grown without a plan.
- **Examples**: `/data-modeling` · "which tables do I need for invoices" · "should this be JSON or a table".
- **Scripts**: `schema-check.mjs` (keys, indexes, types and constraints from SQL; `--mermaid` draws the ER diagram).
- **Depth**: keys, history, soft delete, tenants, trees, JSON; a full pass from request to tables.

### i18n

Missing, empty and extra translation keys, placeholder mismatches, keys used in code but missing; extracts hard-coded strings.

- **Use when** UI text changes, a language is added, or translations drift.
- **Examples**: `/i18n` · "translate the new strings to Polish and German" · "check the locale files".
- **Scripts**: `i18n-check.mjs` (JSON, YAML, PO, Laravel PHP arrays).

### browser-check

Headless Chromium screenshots of only the changed element (desktop and mobile) plus console errors; only with your consent.

- **Use when** a visible UI change should be checked.
- **Examples**: `/browser-check the cart badge on /cart` · "does it look right on mobile?".
- **Scripts**: `shot.mjs` (needs Playwright in the project or globally).

### verify

Proves a change in the running application: uses the app that already runs, starts one only if nothing runs, exercises the changed route or page headlessly, then lint, types and related tests.

- **Use when** unit tests pass and you want to know it really works.
- **Examples**: `/verify` · `$verify` · "smoke test this".
- **Scripts**: `running.mjs` (the framework's own runtime signals: Next.js `.next/dev/lock`, its log of forwarded browser errors and `/_next/mcp`; Rails `tmp/pids/server.pid`).

### prompt-evals

Tests a prompt, a model choice or an agent against cases and says whether a difference is more than luck.

- **Use when** a prompt or model changes, or an assistant gives a different answer each time.
- **Examples**: `/prompt-evals` · "is the new prompt better" · "can we switch to a cheaper model".
- **Scripts**: `grade.mjs` (checks without a model, pass rate with its interval, comparison of two runs; it calls no model).
- **Depth**: building the cases; checks, and a model as the judge.

### blast-radius

Finds what a change breaks outside its diff and proves the one fact it relies on by running code.

- **Use when** before a risky commit or merge.
- **Examples**: `/blast-radius` · "what could this break".
- **Scripts**: `surface.mjs` (what the change removed, altered or moved, with the uses left).
- **Depth**: users that a name search does not find, and proofs.

### deslop

Cleans machine-written leftovers from the added lines only and lists what it changed.

- **Use when** an agent wrote the code and it does not read like the rest of the project.
- **Examples**: `/deslop` · "make this look like our code".

### correct

Turns a mistake agents keep making into a type, a lint rule, a test or a check script.

- **Use when** the same mistake has happened twice.
- **Examples**: `/correct` · "agents keep forgetting the tenant id".

### framework-guide

Framework code for the version the project has installed: the version from the `AGENTS.md` docs index or the lock
file, the docs that ship with it, each API confirmed in the installed package, and the common errors of that major in
one file per framework (Next.js, React, Vue, Angular, Express, Tailwind CSS, Laravel, Django, Pydantic, SQLAlchemy,
Rails, Spring Boot, .NET, Flutter, Kubernetes manifests and more),
each rule with an id, a severity, the versions it applies to and its source.

- **Use when** an agent writes against a framework API it may remember from another version.
- **Examples**: `/framework-guide` · "you used an old API" · "check against the installed version".
- **Scripts**: `installed.mjs` (the installed version, the rules that apply to it, `--find <symbol>` in the installed package).
- **Depth**: one rule file per framework.

## Performance

### pagespeed

Core Web Vitals with PageSpeed Insights (public URLs) or local Lighthouse (localhost), mobile and desktop, condensed
to the top opportunities; fix-measure loop with Next.js, Vite, Django and Laravel recipes.

- **Use when** a page is slow, before a launch, or to hit a Lighthouse budget.
- **Examples**: `/pagespeed https://example.com` · `/pagespeed http://localhost:3000/products` · "improve LCP on the home page".
- **Scripts**: `psi.mjs` (PSI API with optional `PSI_API_KEY`, or `npx lighthouse`; a 0.5 MB report becomes ~1 KB).

### perf-backend

N+1 queries, indexes from EXPLAIN, caching and profiling, proven with before and after numbers and a query-count test.

- **Use when** an endpoint or job is slow or runs too many queries.
- **Examples**: `/perf-backend /api/orders is slow` · "find the N+1 in the dashboard".
- **Scripts**: `stack.mjs`, `query-log.mjs` (groups SQL by shape, flags N+1, slowest and duplicate queries), `explain.mjs` (own time per step of a PostgreSQL or MySQL plan, and what the plan proves).
- **Depth**: instrumentation per stack; from a plan to a fix; caching.

### observability

Logs, metrics, traces, service level objectives and alerts that answer "is it broken, for whom, and why".

- **Use when** a service goes live, an outage went unnoticed, or the logs do not help.
- **Examples**: `/observability` · "what should we monitor" · "define an SLO for the orders API".
- **Scripts**: `log-audit.mjs` (secrets in logs, errors that disappear, unsearchable messages), `slo.mjs` (error budget and burn-rate thresholds).
- **Depth**: what to record, per stack; targets, alerts and a drill.

## Security and accessibility

### agent-config-audit

The agent configuration of a repository: MCP server files, Claude Code, Codex and Gemini CLI permissions and hooks, and
the instruction files, with severity and fixes. Read-only; secrets are named by key and length, never printed.

- **Use when** a cloned repository ships agent settings, or before committing them.
- **Examples**: `/agent-config-audit` · "is our .mcp.json safe?" · "check the Claude settings".
- **Scripts**: `config-scan.mjs` (13 rules, `--json`, exit 1 at medium or above).

### security-audit

Secrets, vulnerable dependencies and dangerous code patterns, with severity, evidence and fixes. Read-only.

- **Use when** before a release or merge, or after adding auth, uploads or raw queries.
- **Examples**: `/security-audit` · `/security-audit full` · "check for leaked secrets".
- **Scripts**: `secrets.mjs` (masked), `deps.mjs` (npm, pnpm, composer, pip-audit or OSV.dev), `code-patterns.mjs` (lines worth reading, by CWE).
- **Depth**: from a hit to a finding; access control; a threat model on one page; grep hints.

### vet-dependency

Looks a new package up before it is installed: whether the project needs it at all, whether the name exists or was invented, age, downloads, malicious or vulnerable versions, look-alike names, install scripts, deprecation and licence. Only package names and versions leave the machine; when a private source is configured (npm, pip, uv or Composer), a name is held back until you say it is public.

- **Use when** you or an agent are about to run `npm install`, `pip install` or `composer require` for something new.
- **Examples**: `/vet-dependency csv-parse` · "does this library exist?" · "check the packages the agent added".
- **Scripts**: `vet.mjs` (npm, PyPI, Packagist and OSV.dev; `--diff` for packages a branch added, `--public`, `--json`; verdict OK, ASK, STOP or SKIP), with `manifests.mjs`, `sources.mjs` and `licence.mjs`.

### wcag-audit

WCAG 2.2 AA for the changed UI: axe-core and Skribly's shared rules (target size, focus order, focus not obscured, focus visible) via Playwright when available, plus a targeted checklist; concrete fixes.

- **Use when** UI changes, before an accessibility review, or for public-sector projects.
- **Examples**: `/wcag-audit` · `/wcag-audit http://localhost:3000/checkout` · "check contrast and keyboard access".
- **Scripts**: `axe.mjs` (`--axe-only` leaves the shared rules out). The rules are plain modules in `rules/`, with their definitions, texts in English and Polish, and fixture pages in [rules/README.md](../../skills/wcag-audit/rules/README.md).

### docker

Dockerfile and compose review and fixes: multi-stage, pinned images, non-root, caching, healthchecks, secrets, exposed databases.

- **Use when** you containerise an app, images are big or slow to build, or before deploying.
- **Examples**: `/docker` · "make the image smaller" · "dockerize this Django app".
- **Scripts**: `stack.mjs`, `docker-lint.mjs` (+ hadolint when installed), `docker-context.mjs` (what a build would send, without Docker).
- **Depth**: working Dockerfiles per stack and compose; it does not build, start or answer.

## Docs

### project-docs

A `.docs/` knowledge folder (overview, architecture, modules, data flow, development, decisions) and a short AGENTS.md / CLAUDE.md.

- **Use when** onboarding agents or people to a project, or when AGENTS.md has grown too long.
- **Examples**: `/project-docs` · "slim down our CLAUDE.md" · "update the docs after this refactor".
- **Scripts**: `repo-map.mjs`.

### adr

Writes an architecture decision record in MADR 4.0.0 with the four fields Skribly requires (Confidence, Reopen when,
Exit plan, Confirmation naming its fitness function). It reads the template and the index from `.docs/adr/` of the
repository it runs in, numbers the file, keeps the index, refuses to edit an accepted ADR and supersedes it with a link.

- **Use when** a choice would be costly to reverse, before the code that depends on it lands.
- **Examples**: `/adr "Use Hono for HTTP"` · "we chose X over Y, record it" · "supersede ADR 0004".
- **Scripts**: `adr.mjs` (new, supersede, guard, check, index).

### seo-audit

Technical SEO: meta, headings, canonical, robots and sitemap, hreflang, Open Graph, JSON-LD, performance basics.

- **Use when** launching or migrating pages, or when pages are not indexed.
- **Examples**: `/seo-audit https://example.com/product/1` · "why is this page not in Google?".
- **Scripts**: `seo.mjs`.

### release-notes

Release notes and CHANGELOG entries from git history in the project's style, without AI trailers.

- **Use when** preparing a release or updating CHANGELOG.md.
- **Examples**: `/release-notes` · `/release-notes since v1.4.0` · "what changed since the last tag?".
- **Scripts**: `changes.mjs`.

### newsletter

Drafts one issue of the Skribly Newsletter in Polish and English: candidate items from a curated list of public feeds
(lab blogs, coding-agent and model releases, developer tool changelogs, EU digital policy), each item opened and checked
at its primary source, `pl.md`, `en.md` and `sources.md` in the issue format with a source under every item, a "From
Skribly" section from the live public sites and changelogs, then a check of the folder and a save as a draft. It never
sends or approves an issue and never calls a paid API: the drafting runs in your own agent session.

- **Use when** the next newsletter issue is due.
- **Examples**: `/newsletter` · "napisz numer newslettera" · "draft issue 3 with the AI news of the last two weeks".
- **Scripts**: `collect.mjs` (feeds of the last N days as JSON, links of earlier issues left out), `check-issue.mjs`
  (front matter, sections, items and sources in both languages, forbidden words), `save-draft.mjs` (saves through the
  newsletter server's MCP draft tool when `NEWSLETTER_API` and `NEWSLETTER_TOKEN` are set, else the files are the
  draft). The feed list is `sources.json`.

### report

A delivery report from the spec and the real diff: each requirement, where it is, how it was checked, what is not done, the risks.

- **Use when** the work is done and the person who asked wants to know what they got.
- **Examples**: `/report` · "summary for the PM".

### record-docs

Writes or updates the as-built page of a feature in the project docs: what it does, how it is built, decisions, how to run it, limits.

- **Use when** a feature or decision matters to the next person.
- **Examples**: `/record-docs` · "document how the import works".

### writing

One plain style for every text an agent writes for people, in Polish or English; rewrites a given text on request.

- **Use when** a text goes to people: docs, reports, comments, interface strings.
- **Examples**: `/writing` · "popraw ten tekst" · "rewrite this plainly".
- **Scripts**: `check.mjs` (flags the words of `avoid-en.md` and `avoid-pl.md` in a text or the added lines of a diff).

## Meta

### train-skills

The whole loop on a new project: `agent-skills init` (profile, only the skills that fit the stack, for every agent),
the profile read and confirmed, the checks run once, confirmed lessons saved through `learn` with a scope and a
`file:line` or commit citation, and small project skills proposed under `.agents/skills/<project>-<topic>/`; each
write after the person's OK.

- **Use when** you open a repository for the first time or it has no `.skribly/project.json`.
- **Examples**: `/train-skills` · `$train-skills` · "fit the skills to this repo".
- **CLI**: `agent-skills init [--dry-run] [--agents a,b]`, `agent-skills project list|enable|disable`. Which skills fit
  which stack: [writing-skills.md](../how-to/writing-skills.md#stack-fit); token costs: [tokens.md](tokens.md).

### token-saver

Rules for small context: search before reading, line ranges, condensed logs, scripts instead of the model, `/clear` plus `STATE.md`.

- **Use when** a session grows long, you are near a usage limit, or you want an agent to work more cheaply.
- **Examples**: `/token-saver` · "be cheaper" · "I'm close to the limit".
- See [token-saving.md](token-saving.md) for the approach and measured numbers.

### learn

Keeps confirmed project lessons (a command that works, a convention, a pitfall) in `.skribly/lessons.md`, one dated
line each with the skill it came from, written only after you agree. task, test-loop, review and debug end by
proposing one; every skill reads the file first. Refuses anything that looks like a secret.

- **Use when** something cost time and should not again, or to review and prune what the agents learned.
- **Examples**: `/learn` · "remember that the e2e suite needs a seeded DB" · "what have we learned about this project?".
- **Scripts**: `lessons.mjs` (list, add, for-diff). Lessons sit under scope headings `[All]`, `[CI]` or `[<module>]`, and `for-diff --base <ref>` prints only those for the changed files.
