<p align="center">
  <img src="assets/logo.svg" alt="agent-skills" width="84">
</p>

<h1 align="center">agent-skills</h1>

<p align="center"><strong>65 portable skills that take AI coding agents from a tracker ticket to a reviewed, tested commit: adapted to each project, cheap on tokens, safe by default, no AI co-author trailers.</strong></p>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A520-5FA04E?logo=nodedotjs&logoColor=white" alt="Node.js 20+">
  <img src="https://img.shields.io/badge/runtime%20deps-0-14171D" alt="Runtime dependencies: 0">
  <img src="https://img.shields.io/badge/skills-65-14171D" alt="Skills: 65">
  <img src="https://img.shields.io/badge/agents-15-14171D" alt="Agents: 15">
  <img src="https://img.shields.io/badge/status-in%20active%20development-B45309" alt="Status: in active development">
  <img src="https://img.shields.io/badge/licence-MIT-14171D" alt="Licence: MIT">
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="#part-of-the-skribly-ecosystem">Ecosystem</a> ·
  <a href="#development">Development</a> ·
  <a href="#documentation">Documentation</a> ·
  <a href="#authors">Authors</a>
</p>

---

**agent-skills** is a library of short, battle-tested procedures ("skills") for AI coding agents — Claude Code, Codex CLI, Cursor, Antigravity CLI, Gemini CLI (legacy), OpenCode, GitHub Copilot, Devin (with Windsurf, now Devin Desktop), Kiro (with Amazon Q), Junie, Augment, Cline, Continue, Trae and Zed, plus Aider through `AGENTS.md` — plus a zero-dependency installer that puts them where each agent looks. Skills cover the whole loop (pick up a Redmine, Jira, GitHub, GitLab, Linear or Skribly Tracker issue, plan, branch, implement in stages, test, review, audit, commit) and the specialist jobs around it (Core Web Vitals, load tests, safe migrations, Docker, CI, dependency upgrades, i18n, release notes). Mechanical work is done by small Node scripts that hand the model a few lines instead of megabytes, every risky step waits for your OK, and commits look like yours. The skills share one project profile (`.skribly/project.json`, detected automatically) and a file of confirmed lessons, so they adapt to each repository and get better at it over time.

## Quick start

```bash
git clone https://github.com/skribly/agent-skills.git ~/agent-skills && cd ~/agent-skills && npm link
agent-skills install --target all   # every supported agent, user scope, once per person
agent-skills doctor                 # what was detected and installed where
```

Without a clone, straight from GitHub (npx fetches the repository, nothing is published to the npm registry; skills
are copied, not linked, because npx may clean its folder):

```bash
npx github:skribly/agent-skills install --target all   # or: npx github:skribly/agent-skills init, in a project
```

Or as a plugin, so the agent updates the pack itself (the same `skills/` folder, skills named `agent-skills:<skill>`
in Claude Code):

```bash
claude plugin marketplace add skribly/agent-skills && claude plugin install agent-skills@skribly   # Claude Code
codex plugin marketplace add skribly/agent-skills                                                   # Codex, then install it from the Plugins directory
gemini extensions install https://github.com/skribly/agent-skills --auto-update                     # Gemini CLI
```

Cursor and Antigravity read the same folder through `.cursor-plugin/plugin.json` and `.antigravity-plugin/plugin.json`
(Antigravity: `agy plugin install` with the repository, or its Marketplace; Cursor: its Marketplace or a team
marketplace). Any other client of the vendor-neutral Agent Plugins 1.0.0 format reads the root `plugin.json` over the
same `skills/`. The plugin's `hooks/hooks.json` runs no hook: the guards are installed on request with
`agent-skills hooks install` ([ADR 0005](.docs/adr/0005-one-plugin-over-the-agent-plugins-root-manifest-and-an-empty-hooks-file.md)). In a Claude Code session the same is `/plugin install agent-skills --marketplace skribly/agent-skills`. Pick one way
per agent: a plugin next to `agent-skills install` for the same agent shows every skill twice. Devin has no plugin
manifest on purpose: install with `agent-skills install --target devin`. Adding this repository as a Devin plugin also
loads its `AGENTS.md` (the guide for working on agent-skills) into every session of your project
([ADR 0002](.docs/adr/0002-no-devin-plugin-manifest-while-devin-loads-the-root-agents-md.md)).

Or with the [`skills` CLI](https://github.com/vercel-labs/skills) (Node 22.20 or newer; it finds the 65 folders in
`skills/` and writes `skills-lock.json` with the same content hashes `agent-skills lock --check` reads):

```bash
npx skills add skribly/agent-skills                          # pick skills and agents
npx skills add skribly/agent-skills --skill task -a codex -y  # one skill, one agent
```

The plugins and `npx skills add` copy the skills as published, so `commit`, `merge`, `release`, `run-step`,
`tracker-write` and `newsletter` lose the field that keeps Claude Code, Cursor, OpenCode, Zed and Devin from starting
them on their own (Codex keeps its `agents/openai.yaml`); `agent-skills install` adds it to each copy.

Also useful once: `agent-skills config attribution off` (Claude Code: no `Co-Authored-By` or "Generated with"), `agent-skills project --project ~/code/my-app` (detect the project profile) and `agent-skills agent-files --project ~/code/my-app` (`CLAUDE.md` and the Copilot pointer from `AGENTS.md`, no skill copies).

Skills live in your user scope, not in each repository: run the `install` line once per person (it never runs on its own). `agent-skills doctor` counts how often each agent sees each skill and warns about a duplicate: Cursor and Copilot in VS Code read both `~/.claude/skills` and `~/.agents/skills`, so next to Claude Code and Codex they see two identical copies ([one copy per agent](.docs/reference/adapters.md#one-copy-per-agent)). To install only the four agents installed on a typical machine: `node ~/agent-skills/cli/agent-skills.mjs install --target claude,codex,cursor,copilot`; check with `ls ~/.claude/skills ~/.agents/skills`. A repository that an older version filled with skill copies is cleaned with `agent-skills agent-files --prune`.

To fit the skills to one project instead, run `agent-skills init` in it (`--dry-run` first to see the plan): it detects the stack, commands and conventions into `.skribly/project.json`, installs only the skills that fit that stack for every agent you use (project scope, one copy per agent), writes the `.tasks/plans` and `.tasks/specs` READMEs, names the official vendor skills that fit the stack (`agent-skills vendors` lists them with licence and install command; we do not write a second copy), offers the official MCP server of each detected framework (`--mcp` adds it for every agent you use; `agent-skills mcp-smoke` then checks it), keeps a docs index in `AGENTS.md` (each detected framework with its installed version and the docs of that version, the ones shipped in `node_modules` first; only the managed block is rewritten, `--no-docs-index` skips it) and ends with a short summary. A second run changes nothing; `agent-skills project disable <skill>` drops one skill, `agent-skills uninstall --target all --project .` undoes it all. Then ask your agent for `/train-skills` to finish the loop (checks once, first lessons, project skills after your OK).

Then, in a project: `/task 123` in Claude Code, `$task 123` in Codex, `/task 123` elsewhere.
Windows works the same (PowerShell, `$HOME\agent-skills`; links are junctions, no admin rights). Details, project
scope and updates: [.docs/how-to/getting-started.md](.docs/how-to/getting-started.md).

### Updates

- A clone: `agent-skills update` finds the newest release tag of the repository it was cloned from (`git ls-remote`,
  no token), fast-forwards the checkout to it and re-runs `agent-skills sync`, so every user and project install
  follows. `--dry-run` shows the plan, `--channel beta` also takes `vX.Y.Z-beta.N` tags, `--remote <url>` asks a fork.
  A checkout with local changes is never touched: commit or stash first.
- npx: `agent-skills update` prints the command, for example `npx -y github:skribly/agent-skills#v0.7.0 sync`.
- Homebrew and Scoop: `brew upgrade agent-skills` or `scoop update agent-skills`, then `agent-skills sync`.
- A copied skill you changed stays old until `agent-skills sync --merge` (or `update --merge`) joins your changes with
  the new version.
- Plugins: Claude Code and Codex refresh their marketplaces (`claude plugin update agent-skills@skribly`,
  `codex plugin marketplace upgrade skribly`); Gemini CLI with `--auto-update`, or `gemini extensions update
agent-skills`. The plugin version is the release version, so a plugin moves only when a release is tagged.

Releases are git tags `vX.Y.Z` on `main`; the release workflow checks that the tag, `VERSION` and `package.json`
agree and publishes the GitHub release.

## Features

### Supported agents

| Agent                   | Skills are installed to (default `--format skills`)                    | Invoke      | Classic format (`--format rules`)             |
| ----------------------- | ---------------------------------------------------------------------- | ----------- | --------------------------------------------- |
| **Claude Code**         | `~/.claude/skills/<name>` or `<project>/.claude/skills/<name>`         | `/task 123` | same                                          |
| **Codex CLI**           | `~/.agents/skills/<name>` or `<project>/.agents/skills/<name>`         | `$task 123` | same                                          |
| **Cursor**              | shared `.agents/skills`                                                | `/task 123` | `.cursor/rules/<name>.mdc`                    |
| **Antigravity CLI**     | shared `.agents/skills`; user scope `~/.gemini/antigravity-cli/skills` | `/task 123` | same                                          |
| **Gemini CLI** (legacy) | shared `.agents/skills` + `.gemini/commands/<name>.toml`               | `/task 123` | inline TOML command                           |
| **OpenCode**            | shared `.agents/skills` + `.opencode/commands/<name>.md`               | `/task 123` | inline command                                |
| **GitHub Copilot**      | shared `.agents/skills`                                                | `/task 123` | `.github/instructions/<name>.instructions.md` |
| **Devin**               | shared `.agents/skills` (Devin CLI and Devin Desktop); not as a plugin | `/task 123` | same                                          |
| **Kiro** (and Amazon Q) | `.kiro/skills`; `--target amazonq` is an alias                         | `/task 123` | same                                          |
| **Junie**               | shared `.agents/skills` (in a trusted project)                         | `/task 123` | same                                          |
| **Augment**             | shared `.agents/skills`, or `.claude/skills` when Claude is installed  | `/task 123` | same                                          |
| **Cline**               | `.cline/skills`, or `.claude/skills` of a project with Claude          | `/task 123` | same                                          |
| **Continue**            | `.continue/skills`, or `.claude/skills` of a project with Claude       | `/task 123` | same                                          |
| **Trae**                | `.trae/skills`                                                         | `/task 123` | same                                          |
| **Zed**                 | shared `.agents/skills`                                                | `/task 123` | same                                          |
| Roo Code (archived)     | shared `.agents/skills`, only with `--target roo`                      | `/task 123` | same                                          |
| Aider                   | no skills: `agent-files --agents aider` loads `AGENTS.md` (`read:`)    | -           | -                                             |

Eleven agents read the same `.agents/skills` folder in a project, so one copy serves them all; Antigravity CLI replaced Gemini CLI on 2026-06-18, and the `gemini` target stays for people who still run it. `--target windsurf` is an alias of
`devin`: Windsurf is now Devin Desktop, which reads `.agents/skills` too; `--legacy-windsurf` still writes the old
`.windsurf/workflows` for one minor release, and `uninstall --target windsurf` removes what older versions wrote there. Locations were checked against each
vendor's documentation; sources and caveats are in [.docs/reference/adapters.md](.docs/reference/adapters.md).

Skills that commit, push, post or merge only run when you ask for them: each installed copy carries the agent's own
setting (`disable-model-invocation`, Devin's `triggers: [user]`, Codex's `agents/openai.yaml`), and `manifest --check`
holds the list. Third-party skills go through a security scan first: `agent-skills install ./vendor/skills --target
claude --project .` (or `owner/repo`) refuses hidden or bidirectional characters, prompt-injection phrases, downloads
piped to a shell and secrets unless you pass `--accept-risk`, and never replaces a skill of the same name from
here or from another source without `--replace`; `agent-skills scan <folder>` runs the same check. The front end
has its own pack in its own repository: `agent-skills install --pack frontend --target all` installs
[dawidolko/frontend-skills](https://github.com/dawidolko/frontend-skills) the same way (`agent-skills packs` lists
the packs). A
project install records every skill with its content hash in `skills-lock.json` (the `skills` CLI format);
`agent-skills lock --check` and `doctor` report a skill that changed ([agent tooling](.docs/reference/agent-tooling.md)).

### Skills

Full catalog with when-to-use and examples: [.docs/reference/skills.md](.docs/reference/skills.md). How they hand work to each other: [.docs/reference/ecosystem.md](.docs/reference/ecosystem.md).

#### Workflow

| Skill                                            | What it does                                                                                                                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`task`](skills/task/SKILL.md)                   | Ticket or sentence to approved commit: script fetch, small or large analysis (`SPEC.md`), branch after approval, stages with `STATE.md`, checks, commit after OK. Extras: estimate, plan, PR description, tracker comment.                                                                                                                                                                                          |
| [`project`](skills/project/SKILL.md)             | Detects stack, commands (install, dev, build, test, lint, typecheck, format) and commit conventions into `.skribly/project.json`, which every skill reads first; hand-set values are never overwritten.                                                                                                                                                                                                             |
| [`plan-step`](skills/plan-step/SKILL.md)         | Writes a plan work package in the exact shape of the plan's template (headings in order, tasks with Files, Do and Check, Owner actions, Verification), reading the template live and keeping task ids stable.                                                                                                                                                                                                       |
| [`run-step`](skills/run-step/SKILL.md)           | Runs one plan work package task by task by the step protocol of the plan (read live), with a short branch per task merged into develop, explicit staging, the task's check run and reported, and main left for after the audit.                                                                                                                                                                                     |
| [`release`](skills/release/SKILL.md)             | Walks the plan's release checklist (section 9.3, read live) and runs read-only checks before a release: develop clean, package.json and VERSION in step, CHANGELOG entry, tag free. Never bumps, tags, merges into main or publishes.                                                                                                                                                                               |
| [`standard`](skills/standard/SKILL.md)           | Checks a repository against the Skribly standard by running the checks it ships in its own `.tools/` (standard, headers, licences, build output, wording, TODO sync, tool source commit), the per-agent files, the uniform script names and the git hooks path, one line per check, then guides the repair one failed check at a time. Read-only; runs the repository's own scripts, so for repositories you trust. |
| [`slice`](skills/slice/SKILL.md)                 | Derives a command or query slice, or a whole module, from the app's own reference module (read live, no copied conventions), wires it into the module index and the composition root, and checks authorise-first, the tenant transaction and the outbox.                                                                                                                                                            |
| [`seed`](skills/seed/SKILL.md)                   | Writes or extends the demo seed of a module in an app made from the Skribly app template (minimal and demo, fixed ids and clock, Polish and English, both organisations), built from the app's own reference seed and the module's schema; appends so no id moves.                                                                                                                                                  |
| [`docs-sync`](skills/docs-sync/SKILL.md)         | Checks that a user-visible change updated the pl and en language files (same keys), .docs/, CHANGELOG.md and the docs page, by the plan's rule read live. Read-only; reports what is missing.                                                                                                                                                                                                                       |
| [`design-review`](skills/design-review/SKILL.md) | Reviews a page against the plan's fails-review list (10.5) and the cross-site checklist (section 12), read live: a script scans for emoji icons, cool gradients, glass, stock hosts, alt, landmarks, meta and wording; the rest is judged on screenshots.                                                                                                                                                           |
| [`commit`](skills/commit/SKILL.md)               | Message in the project's convention (detected from your own commits), commit after approval, never trailers or push.                                                                                                                                                                                                                                                                                                |
| [`handoff`](skills/handoff/SKILL.md)             | `STATE.md` save and resume: continue in another agent, after `/clear` or a usage limit.                                                                                                                                                                                                                                                                                                                             |
| [`orchestrate`](skills/orchestrate/SKILL.md)     | Parallel subagents with self-contained briefs and file ownership, then merge and verify.                                                                                                                                                                                                                                                                                                                            |
| [`estimate`](skills/estimate/SKILL.md)           | Deliverables, O/L/P hours, PERT total, risks and questions for whoever asked, without touching code.                                                                                                                                                                                                                                                                                                                |
| [`plan`](skills/plan/SKILL.md)                   | A large initiative as `.tasks/plans/<slug>.md`: small tasks, each with a check somebody can run, in waves that can run side by side.                                                                                                                                                                                                                                                                                |
| [`spec`](skills/spec/SKILL.md)                   | An implement-ready spec for one task as `.tasks/specs/SPEC-<slug>.md`: goal, scope, the files and contracts it touches, phases that each end with an exact check; `task` works it phase by phase.                                                                                                                                                                                                                   |
| [`improve`](skills/improve/SKILL.md)             | A live session of small fixes after a feature works: one named item at a time, the smallest change, checked and shown before the next.                                                                                                                                                                                                                                                                              |
| [`merge`](skills/merge/SKILL.md)                 | Finishes a green branch into `develop` the project's way, pushes, then removes the branch and its worktree after your OK; never the release branch, never a force push.                                                                                                                                                                                                                                             |
| [`incident`](skills/incident/SKILL.md)           | An outage from "how bad" to the postmortem: recent releases, one timeline in UTC, mitigation first, nothing on production without a yes.                                                                                                                                                                                                                                                                            |
| [`tracker-write`](skills/tracker-write/SKILL.md) | Drafts an issue, a tracker comment, a PR description or a review reply for your approval; posts nothing until you say so.                                                                                                                                                                                                                                                                                           |

#### Quality and tests

| Skill                                                | What it does                                                                                                                                                            |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`test-loop`](skills/test-loop/SKILL.md)             | Only affected checks, max 3 fix attempts, condensed logs, never weakens tests.                                                                                          |
| [`guide-tests`](skills/guide-tests/SKILL.md)         | What deserves a test, the three levels (unit, integration, end to end), `tests/<domain>/` and the switch for each level, from a map of the existing tests.              |
| [`prove-tests`](skills/prove-tests/SKILL.md)         | Runs the tests of a change with it and without it in a temporary copy: they must go red without it; `--each` names every changed hunk no test notices.                  |
| [`backend-tests`](skills/backend-tests/SKILL.md)     | pytest/Django/DRF, Laravel PHPUnit/Pest, Node + supertest, Go, Spring: test DB, factories, isolation, mocked HTTP, coverage of changed lines.                           |
| [`api-tests`](skills/api-tests/SKILL.md)             | REST/GraphQL contract and integration tests from OpenAPI (Schemathesis, Dredd, Hurl, newman), auth and error cases.                                                     |
| [`api-design`](skills/api-design/SKILL.md)           | API contract before code: resources, errors, paging, idempotency; an OpenAPI reviewer that also names every breaking change between two versions.                       |
| [`e2e-tests`](skills/e2e-tests/SKILL.md)             | Playwright specs for changed flows, affected specs only, traces, flaky-test root causes.                                                                                |
| [`e2e-check`](skills/e2e-check/SKILL.md)             | Walks a feature scenario by scenario in a headless browser against the app that already runs, a screenshot per step, Playwright when present.                           |
| [`load-test`](skills/load-test/SKILL.md)             | k6/autocannon smoke to stress with thresholds, condensed results, bottleneck hunt.                                                                                      |
| [`review`](skills/review/SKILL.md)                   | Self-review of the diff: findings first, `file:line`, severity and fix; `review pr` runs the whole branch through every gate as a draft review.                         |
| [`gate-convention`](skills/gate-convention/SKILL.md) | The project's own rules (AGENTS.md, nested AGENTS.md, the profile, scoped lessons) as a numbered checklist, the diff checked against each, findings citing the rule.    |
| [`debug`](skills/debug/SKILL.md)                     | Reproduce, read the trace (project frames only), measure flaky failures, prove the cause, smallest fix, same reproduction as proof.                                     |
| [`refactor`](skills/refactor/SKILL.md)               | Behaviour-preserving refactors: where it pays (commits x complexity), characterization tests first, small steps, a check that the public API stayed.                    |
| [`db-migrations`](skills/db-migrations/SKILL.md)     | Zero-downtime migrations for Django, Laravel, Prisma, Alembic, Flyway, Rails, with a lock/risk linter.                                                                  |
| [`data-modeling`](skills/data-modeling/SKILL.md)     | Tables from the questions and rules of the feature; a schema checker for keys, indexes, types and constraints, and the ER diagram.                                      |
| [`i18n`](skills/i18n/SKILL.md)                       | Missing/empty keys, placeholder mismatches, unused and undefined keys, string extraction.                                                                               |
| [`browser-check`](skills/browser-check/SKILL.md)     | Headless Chromium element screenshots (desktop + mobile) and console errors, only with consent.                                                                         |
| [`verify`](skills/verify/SKILL.md)                   | Proves a change in the running app: uses the app that already runs (never a second copy), a smoke request or a headless page check, then lint, types and related tests. |
| [`framework-guide`](skills/framework-guide/SKILL.md) | Framework code for the installed version: the version and its docs from the lock file, each API confirmed in the installed package, the common errors of that major.    |
| [`prompt-evals`](skills/prompt-evals/SKILL.md)       | Evals for prompts, models and agents: cases, checks without a model, pass rate with its interval, is the difference more than luck.                                     |
| [`blast-radius`](skills/blast-radius/SKILL.md)       | What a change breaks outside its diff: exports, routes and variables it removed or altered with the uses left, the one fact it relies on, proved by running code.       |
| [`deslop`](skills/deslop/SKILL.md)                   | Cleans machine-written leftovers from the added lines only: comments that repeat code, impossible guards, type escapes, filler prose.                                   |
| [`correct`](skills/correct/SKILL.md)                 | Turns a mistake agents keep making into a type, lint rule, test or check, instead of one more lesson.                                                                   |

#### Performance

| Skill                                            | What it does                                                                                                                                  |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- |
| [`pagespeed`](skills/pagespeed/SKILL.md)         | Core Web Vitals via PageSpeed Insights or local Lighthouse, mobile + desktop, top opportunities, fix loop for Next.js, Vite, Django, Laravel. |
| [`perf-backend`](skills/perf-backend/SKILL.md)   | N+1 detection from query logs, query plans read step by step, indexes, caching, profiling, before/after proof.                                |
| [`observability`](skills/observability/SKILL.md) | Logs, metrics, traces, SLOs and alerts a person can act on; finds secrets in logs and errors that disappear, computes error budgets.          |

#### Security and accessibility

| Skill                                                      | What it does                                                                                                                                                     |
| ---------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`agent-config-audit`](skills/agent-config-audit/SKILL.md) | MCP files, agent permissions and hooks, instruction files: inline secrets, unpinned servers, allow-everything rules, remote-code hooks.                          |
| [`security-audit`](skills/security-audit/SKILL.md)         | Masked secret scan, vulnerable dependencies (npm/pnpm/composer/pip or OSV.dev), dangerous patterns, severity and fixes.                                          |
| [`vet-dependency`](skills/vet-dependency/SKILL.md)         | A new package before it is installed: is it needed, does it exist, age, downloads, malicious or vulnerable versions, look-alike names, install scripts, licence. |
| [`wcag-audit`](skills/wcag-audit/SKILL.md)                 | WCAG 2.2 AA of changed UI: axe-core through Playwright plus a checklist, concrete fixes.                                                                         |

#### DevOps

| Skill                                        | What it does                                                                                                                         |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| [`docker`](skills/docker/SKILL.md)           | Dockerfile and compose review (+ hadolint), what a build would send, working files per stack, and what to do when it does not start. |
| [`ci-setup`](skills/ci-setup/SKILL.md)       | GitHub Actions or GitLab CI for the detected stack, a workflow security linter (+ actionlint), and where the minutes of a run go.    |
| [`deps-update`](skills/deps-update/SKILL.md) | Outdated packages grouped by risk, changelogs for majors, one group at a time with tests and a commit.                               |
| [`upgrade`](skills/upgrade/SKILL.md)         | A framework or runtime major by its migration guide: one area at a time, a failing test first, your OK between areas.                |

#### Docs and meta

| Skill                                            | What it does                                                                                                                                                                                                                                      |
| ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`adr`](skills/adr/SKILL.md)                     | Architecture decision record in MADR 4.0.0 with Confidence, Reopen when, Exit plan and a Confirmation naming its fitness function; reads the repository's `.docs/adr/`, never edits an accepted ADR (supersedes it with a link).                  |
| [`project-docs`](skills/project-docs/SKILL.md)   | `.docs/` knowledge folder and a short AGENTS.md / CLAUDE.md pointing to it.                                                                                                                                                                       |
| [`seo-audit`](skills/seo-audit/SKILL.md)         | Meta, headings, canonical, robots and sitemap, hreflang, Open Graph, JSON-LD, performance basics.                                                                                                                                                 |
| [`release-notes`](skills/release-notes/SKILL.md) | Release notes and CHANGELOG entries from git history in the project's style, no AI trailers.                                                                                                                                                      |
| [`newsletter`](skills/newsletter/SKILL.md)       | One issue of the Skribly Newsletter in Polish and English: AI news from curated feeds, every item checked at its primary source, saved as a draft, never sent.                                                                                    |
| [`learn`](skills/learn/SKILL.md)                 | Confirmed project lessons (commands that work, conventions, pitfalls) in `.skribly/lessons.md` after your OK, read by every skill; refuses secrets.                                                                                               |
| [`train-skills`](skills/train-skills/SKILL.md)   | The whole loop on a new project: `agent-skills init`, the profile read and confirmed, the checks run once, confirmed lessons with a scope and a `file:line` or commit citation, small project skills under `.agents/skills/`, each after your OK. |
| [`token-saver`](skills/token-saver/SKILL.md)     | Working rules for small context: grep first, line ranges, scripts, `/clear` + `STATE.md`.                                                                                                                                                         |
| [`report`](skills/report/SKILL.md)               | A delivery report from the spec and the real diff: each requirement, where it is, how it was checked, what is not done.                                                                                                                           |
| [`record-docs`](skills/record-docs/SKILL.md)     | The as-built page of a feature: what it does, how it is built, decisions, how to run it, limits.                                                                                                                                                  |
| [`writing`](skills/writing/SKILL.md)             | One plain style for every text an agent writes for people, in Polish or English: the fact first, short sentences, no filler.                                                                                                                      |

### Pipeline

```
plan -> spec -> task -> verify -> e2e-check -> improve -> commit -> merge
```

`plan` splits an initiative into tasks, `spec` turns a task into phases with a check each, `task` builds it on a branch, `verify` proves it in the running app, `e2e-check` walks it in a headless browser, `improve` polishes it with you, `commit` and `merge` finish it, each after your OK. The guardrails run along the way: `review` and `deslop` before every commit, `gate-convention` after each phase, `blast-radius` when shared code changes, `security-audit` for auth, input and dependencies, `vet-dependency` before a new package is installed, `prove-tests` when the change adds tests, `design-review` for UI; `review pr` runs them all on the whole branch before the merge. Small work starts at `task`. The page with every step, what it writes and where each guardrail is called: [.docs/reference/pipeline.md](.docs/reference/pipeline.md).

### Adapts to each project

- **One profile**: `.skribly/project.json` holds the stack, the commands and the conventions, in the schema of `@skribly/core`. `/project` or `agent-skills install --scope project` detects it from package.json and lockfiles, pyproject, composer.json, go.mod, Cargo.toml, Dockerfiles, CI files, the README and your commit history.
- **Safe commands**: a package folder goes into a command such as `cd web && npm test` only when its path is made of plain segments (letters, digits, dot, underscore, hyphen; no `..`, no leading hyphen). Any other folder is left out of every command and reported as `skipped` with the reason, and a profile command that has a line break or a leading `cd` into such a folder is dropped and reported, also from a profile someone else wrote. The check does not judge the rest of a command, so every skill tells the agent to show the profile commands of a repository you did not write before running them. A branch name goes into a git command only when it is plain (`conventions.defaultBranch`, a `Base branch` in `.tasks/workflow.md`), and the path lists printed by `affected-specs` and `related` skip any other path.
- **Only the skills that fit**: `agent-skills init` turns the profile and the detected stack into stack tags (`node`, `php`, `python` and the other runtimes, plus `web`, `backend`, `database`, `docker`, `data`, `llm`, `skribly`, `skribly-app`) and installs a skill when it declares no `metadata.stacks` (a general skill) or shares a tag with the project: a Node API gets `api-tests` but not `wcag-audit`, a Python data project neither, and the six skills written for the repositories of Skribly itself (`newsletter`, `plan-step`, `run-step`, `standard`, `docs-sync`, `release`) stay out of every other project. The summary says how many tokens the skill list takes in every conversation. `agent-skills project list` shows the choice, `project enable` and `project disable` change it and are kept in `.skribly/agent-skills.json`.
- **Read first, everywhere**: every skill starts from the profile and falls back to its own detection only when it is missing. Values you edit by hand win over every later detection.
- **Learns from the work**: task, test-loop, review and debug end by proposing one confirmed lesson; with your OK it goes into `.skribly/lessons.md`, dated and with its source, and every skill reads it next time. No secrets, ever.

The full flow, from a Tracker issue to a Tracker comment and the `skills.task.completed` event: [.docs/reference/ecosystem.md](.docs/reference/ecosystem.md).

### How it saves tokens

- **On demand**: only names and descriptions stay in context; `SKILL.md` (at most 110 lines, enforced in CI) loads when used, `reference/` only when a step needs it.
- **Scripts instead of the model**: measured on real projects, a 455 KB Lighthouse report becomes 754 bytes, a 27 KB test log 86 bytes, `npm audit` 20 KB to 2 KB, a GitHub issue 8 KB to 1 KB. Re-fetching a ticket prints only new comments.
- **Restart instead of dragging transcripts**: `STATE.md` (~30 lines) lets you `/clear` after each stage and resume precisely, in the same or another agent.
- **Ask before expensive steps**: screenshots, Lighthouse runs and full suites need your OK.

- **Measured, with a budget**: `agent-skills tokens` estimates each skill (characters / 4): the listing every agent keeps in context, the run (`SKILL.md` plus the references it loads by default) and the on-demand references. `skills.json` holds a budget per skill and `manifest --check` fails when a skill grows past it; the table is published in [.docs/reference/tokens.md](.docs/reference/tokens.md).

Details and the full table: [.docs/reference/token-saving.md](.docs/reference/token-saving.md).

### Evals

Every skill ships `evals/evals.json` in the [agentskills.io](https://agentskills.io/skill-creation/evaluating-skills) shape: at least four prompts that must trigger it, at least four near misses that must not, test cases with the expected output, and static checks (a file exists, a `node` script of the skill exits and prints as expected; anything else, such as `node -e`, is refused, and the script checks of skills from another folder run only with `--allow-checks`).

- `agent-skills eval` grades them statically, deterministic and free: a lexical router matches every description and its quoted trigger phrases against the prompts, so a description that stops catching its own prompts fails `npm run check`. Fix the description, not the prompt.
- `manifest --check` checks each description: the use case first, a `Use for` clause, under 1,024 characters, and the listing entry under 1,536.
- `agent-skills eval --live --agent claude|codex|gemini --runs 3` runs the prompts through a real agent, each case also without the skill, only after it prints the estimated cost and you answer yes; nothing is billed silently, an agent's shell is refused, and `evals/results/<date>-<agent>.json` keeps the pass rate and the token and cost delta ([.docs/how-to/evals.md](.docs/how-to/evals.md)).

The format, the router and the agent mode: [.docs/reference/evals.md](.docs/reference/evals.md).

### Trackers

`agent-skills tasks fetch <id>` (used by `/task`) works with **Redmine, Jira Cloud and Server/DC, GitHub, GitLab,
Linear and Skribly Tracker**. Credentials come from environment variables or `~/.config/agent-skills/credentials.env`, never from the
repository. The client is read-only unless you explicitly publish a comment with `--post --yes`; tokens are never
forwarded to other hosts.

```bash
agent-skills tasks fetch 482          # Redmine number, APP-42 (Jira/Linear/Skribly Tracker), owner/repo#7, or an issue URL
agent-skills tasks list               # my open issues
agent-skills tasks check              # which trackers are configured, token test
```

Setup per tracker: [.docs/how-to/trackers.md](.docs/how-to/trackers.md).

### Guards and tooling for agents

- **Delete guard**: `agent-skills hooks install --agent-guard` wires one hook into Claude Code, Codex, Antigravity CLI, Gemini CLI and OpenCode (Cursor, Copilot, Devin, Kiro, Augment and Cline with `--agents all`), each in the hook format its vendor documents today: a recursive or forced delete outside the project, of the home folder or `.git`, or of 20 or more tracked files makes the agent ask you first (or blocks it with the reason where the agent has no ask). It fails closed: unreadable hook input asks, and a crashed guard blocks where the agent allows it. Codex runs a project hook only in a trusted project after you approve it in `/hooks`.
- **Test guard**: `agent-skills hooks install --test-guard` wires a second hook beside it into Claude Code, Codex and Gemini CLI (Copilot with `--agents copilot`): an edit of an existing test that removes or weakens an assertion, adds `.skip`, `.only` or `xit`, or raises a timeout, and a snapshot update such as `--updateSnapshot`, make the agent ask you first. New tests and edits of other files pass; `doctor` names where it runs.
- **Portable guard**: `agent-skills hooks install --portable-guard` wires one hook into Claude Code, Codex, Gemini CLI and Cursor. It denies a commit or push straight to `main` that is not a merge from `develop`, a force push, an AI trailer, a secret in a tracked file, `rm -rf` outside the repository, and edits to `.git/hooks` or agent settings files. A push to `develop` passes.
- **Work record**: `agent-skills hooks install --work-record --paid api|subscription` tells your own Skribly Tracker what a Claude Code or Codex session used (tokens by model) and, for Claude Code, whether its tests, lint, typecheck and build passed, on the issue whose `.tasks/` branch you are on. The hook files belong to the repository, the choice to you: it is off for everyone who did not make it. It sends no prompt, answer or file, runs in the background and can never stop the agent.
- **Status line**: `agent-skills statusline install` shows agent, model, branch, task and session tokens in Claude Code; the same command works in tmux for other agents.
- **Fewer prompts**: `agent-skills permissions` writes allow lists of read-only commands (status, diff, log, grep, the profile's test, lint and typecheck), never a write, push, delete or network call.
- **Catalogue over MCP**: `agent-skills mcp` is a local MCP server with three read-only tools, so an agent can list the skills, read one and validate a `SKILL.md` without installing them.
- **MCP smoke test**: `agent-skills mcp-smoke` starts each MCP server the project configures, lists its tools and calls one read-only tool.
- **A coding agent in CI**: [templates/ci/](templates/ci/README.md) runs an agent on an issue label in phases (plan, code, review) with a budget and ends with a draft pull request, never a merge.
- **A nightly report**: [templates/nightly/](templates/nightly/README.md) runs the checks, the dependency audit and the outdated list of a repository on a server timer and writes one short Markdown report with the agent runs of the last day.

More: [.docs/reference/agent-tooling.md](.docs/reference/agent-tooling.md).

### Commits without AI attribution

1. Skills never add `Co-Authored-By`, "Generated with" or any trailer, and commit only after your OK.
2. `agent-skills config attribution off` sets Claude Code's `attribution` to empty strings.
3. `agent-skills hooks install` adds a `commit-msg` hook that strips AI trailers from any tool and leaves the rest of
   the message byte-for-byte (keeps your existing hook, respects husky/lefthook).

More: [.docs/how-to/commit-hook.md](.docs/how-to/commit-hook.md).

### CLI reference

| Command                                                                                                                                                                | Purpose                                                                                                                                                                                                                                                                                                                                                                                                              |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `agent-skills vendors [--project <dir>] [--json]`                                                                                                                      | the official skills of the vendors behind the project's stack (Prisma, Stripe, Supabase, Laravel Boost and 21 more), each with its licence and install command; nothing is installed                                                                                                                                                                                                                                 |
| `agent-skills rules [--tech <t,...>] [--files <f,...>] [--severity <s>] [--json]`                                                                                      | the rule dictionary (`rules/<technology>/<rule>/rule.md`, indexed in `rules.json`): one line per rule with its id, severity and public source, only the rules for the technologies, files or severity asked for                                                                                                                                                                                                      |
| `agent-skills rules --check [--project <dir>] [--tech <t,...>] [--files <f,...>] [--severity <s>] [--json]`                                                            | run the rules that carry a pattern `check` over the project (or the given files): one line per finding with `file:line`, the rule id, severity, versions and source URL; exit code 1 when there is a finding; a last line counts the review-only rules; `.skribly/rules.json` (`{ "ignore": ["<pattern>", { "files": "<pattern>", "rules": ["<id>"] }] }`) leaves out findings kept on purpose and counts them       |
| `agent-skills rules --write --agents <a,...> [--tech <t,...>] [--project <dir>] [--dry-run] [--force]`                                                                 | write the rules as one glob-scoped rule file per technology for each agent whose vendor documents a format (Claude Code, Cursor, Copilot, Antigravity, Devin, Cline, Kiro, Trae, Continue); files not written by it are kept unless `--force`                                                                                                                                                                        |
| `agent-skills init [--project <dir>] [--agents a,b\|all] [--mcp] [--no-docs-index] [--dry-run] [--json]`                                                               | set up a project in one step: profile, the skills that fit its stack for every agent you use, `.tasks/` READMEs, the docs index of each framework's installed version in `AGENTS.md`, the framework's official MCP server offered (`--mcp` adds it to each agent's project MCP config), a short summary; a second run changes nothing                                                                                |
| `agent-skills list [--json]`                                                                                                                                           | the catalog                                                                                                                                                                                                                                                                                                                                                                                                          |
| `agent-skills install --target <agents\|all> [--scope user\|project] [--project <dir>] [--skills a,b] [--link\|--copy] [--format skills\|rules] [--dry-run] [--force]` | install                                                                                                                                                                                                                                                                                                                                                                                                              |
| `agent-skills uninstall --target ... [--scope] [--project] [--skills] [--dry-run]`                                                                                     | remove only what was installed                                                                                                                                                                                                                                                                                                                                                                                       |
| `agent-skills uninstall --gone [--dry-run]`                                                                                                                            | forget the recorded installs of every project folder that no longer exists; nothing on disk is touched                                                                                                                                                                                                                                                                                                               |
| `agent-skills project list\|enable\|disable [<a,b>] [--project <dir>] [--dry-run] [--json]`                                                                            | per-project skill switches: what is installed and why, remove a skill for every agent (init leaves it out from then on) or bring one back (`.skribly/agent-skills.json`)                                                                                                                                                                                                                                             |
| `agent-skills project export [--out <file>]` / `project import <bundle> [--force] [--dry-run]`                                                                         | the project's `.skribly/` setup (profile, switches, agent files, lessons) as one JSON bundle, and the same set written into another folder; a file that differs is kept unless `--force`                                                                                                                                                                                                                             |
| `agent-skills packs [--json]`                                                                                                                                          | the skill packs `install --pack <name>` installs from their own repositories                                                                                                                                                                                                                                                                                                                                         |
| `agent-skills scan <folder>... [--json]`                                                                                                                               | security scan of skill folders (hidden or bidirectional characters, prompt injection, downloads piped to a shell, secrets); exit code 1 on an error                                                                                                                                                                                                                                                                  |
| `agent-skills audit [<path\|repo>] [--project <dir>] [--json]`                                                                                                         | every recorded install with its source, version and commit (ok, modified, missing, or a skill folder the record does not name); with a folder or repository, the installed skills against it: same, modified, added or missing; exit code 1 on a modified or missing one                                                                                                                                             |
| `agent-skills lock [--project <dir>] [--check] [--json]`                                                                                                               | `skills-lock.json` (content hashes in the `skills` CLI format): each skill tracked, modified or missing; `--check` exits 1 on a difference                                                                                                                                                                                                                                                                           |
| `agent-skills targets [--scope user\|project]`                                                                                                                         | where each agent reads skills in that scope                                                                                                                                                                                                                                                                                                                                                                          |
| `agent-skills tokens [--json] [--markdown]`                                                                                                                            | token estimate per skill: listing, run, budget, on demand                                                                                                                                                                                                                                                                                                                                                            |
| `agent-skills sync [--merge [--mine]] [--skills a,b] [--dry-run]`                                                                                                      | re-apply every recorded install after `git pull`; a copy you changed stays old, and with `--merge` it gets the new version and keeps your changes                                                                                                                                                                                                                                                                    |
| `agent-skills diff [<skill>] [--project <dir>] [--json]`                                                                                                               | what you changed in an installed skill, beside what is new in this version                                                                                                                                                                                                                                                                                                                                           |
| `agent-skills update [--dry-run] [--merge] [--channel stable\|beta] [--remote <url>]`                                                                                  | move a clone to the newest release tag of its repository and re-run `sync`; never a checkout with local changes; a copy of Homebrew, Scoop or npx prints the command to run                                                                                                                                                                                                                                          |
| `agent-skills project [--project <dir>] [--dry-run] [--json]`                                                                                                          | detect the project into `.skribly/project.json`, keeping hand-set values                                                                                                                                                                                                                                                                                                                                             |
| `agent-skills agent-files [--project <dir>] [--check] [--prune] [--force] [--dry-run] [--skills a,b\|all] [--agents gemini] [--json]`                                  | generate the per-agent files of a repository from its `AGENTS.md`: `CLAUDE.md` and the Copilot instructions (`GEMINI.md` with `--agents gemini`, project skill folders with `--skills`; no `.mcp.json`, no lock for `CLAUDE.md` alone); `--check` exits 1 when one is missing, differs or is extra, `--prune` removes what an older version wrote ([.docs/reference/agent-files.md](.docs/reference/agent-files.md)) |
| `agent-skills drift [--project <dir>] [--files <f,...>] [--json] [--lang en\|pl]`                                                                                      | the drift check: reads `AGENTS.md` (or the given files) and reports each `npm run` script package.json does not define and each path that no file carries, one line with `file:line` per finding, exit code 1 when there is one; `.skribly/drift.json` `{ "ignore": [...] }` skips paths of other repositories ([.docs/reference/drift.md](.docs/reference/drift.md))                                                |
| `agent-skills doctor [--project <dir>] [--json]` (each problem with its fix in plain words)                                                                            | agents, installs, trackers, hook, attribution, whether each agent is configured for the repository, and a warning when a `CLAUDE.md` that is more than `@AGENTS.md` hides `AGENTS.md`                                                                                                                                                                                                                                |
| `agent-skills hooks install\|uninstall\|status [--project <dir>] [--dry-run]`                                                                                          | `commit-msg` hook                                                                                                                                                                                                                                                                                                                                                                                                    |
| `agent-skills config attribution off\|on\|status [--project <dir>] [--dry-run]`                                                                                        | Claude Code attribution                                                                                                                                                                                                                                                                                                                                                                                              |
| `agent-skills tasks fetch\|attachments\|list\|comment-draft\|event\|detect\|check`                                                                                     | tracker client; `event` prints `skills.task.completed`                                                                                                                                                                                                                                                                                                                                                               |
| `agent-skills hooks install\|uninstall\|status --agent-guard [--agents a,b\|all] [--project <dir>]`                                                                    | delete guard: a delete outside the project, of home, `.git` or many tracked files, and a loss of unsaved work, a volume or a database, asks the person (Claude Code, Codex, Antigravity CLI, Gemini CLI, OpenCode; Cursor, Copilot, Devin, Kiro, Augment and Cline on request)                                                                                                                                       |
| `agent-skills hooks install\|uninstall\|status --test-guard [--agents a,b\|all] [--project <dir>]`                                                                     | test guard: an edit of an existing test that removes or weakens an assertion, adds `.skip`/`.only`/`xit`, raises a timeout, or a snapshot update asks the person (Claude Code, Codex, Gemini CLI; Copilot on request)                                                                                                                                                                                                |
| `agent-skills hooks install\|uninstall\|status --portable-guard [--agents a,b\|all] [--project <dir>]`                                                                 | portable guard: a commit or push straight to `main`, a force push, an AI trailer, a secret, `rm -rf` outside the repository, or an edit of `.git/hooks` or agent settings is denied (Claude Code, Codex, Gemini CLI, Cursor)                                                                                                                                                                                         |
| `agent-skills guard "<command>" [--project <dir>]`                                                                                                                     | whether the delete guard would stop a command                                                                                                                                                                                                                                                                                                                                                                        |
| `agent-skills statusline [--agent a] [--model m]` · `statusline install`                                                                                               | one status line: agent, model, branch, task, session tokens; `install` sets Claude Code's `statusLine`                                                                                                                                                                                                                                                                                                               |
| `agent-skills permissions [--project <dir>] [--agents a,b] [--dry-run] [--json]`                                                                                       | read-only allow lists from the profile for Claude Code, Codex, Gemini CLI and OpenCode                                                                                                                                                                                                                                                                                                                               |
| `agent-skills mcp [--project <dir>]`                                                                                                                                   | local MCP server over the catalogue with three read-only tools: list the skills, describe one, validate one                                                                                                                                                                                                                                                                                                          |
| `agent-skills mcp-smoke [--project <dir>] [--server n] [--timeout s] [--no-call] [--dry-run] [--json]`                                                                 | start each configured MCP server, list its tools, call one read-only tool, one line each                                                                                                                                                                                                                                                                                                                             |
| `agent-skills eval [--skill a,b] [--skills-dir <dir> [--allow-checks]] [--static\|--live --agent claude\|codex\|gemini [--runs n] [--out <dir>]] [--json]`             | trigger evals of `evals/evals.json`: static by default (free, deterministic); `--live` asks for a yes after printing the estimated cost and writes the results file                                                                                                                                                                                                                                                  |
| `agent-skills eval results [--out <dir>] [--markdown] [--json]`                                                                                                        | what the live runs measured, per skill and agent: pass rate, token and cost delta; free, runs no agent                                                                                                                                                                                                                                                                                                               |
| `agent-skills manifest [--check\|--write [--dry-run] [--rebudget a,b\|all]]`                                                                                           | validate skills, sync shared files, regenerate `skills.json` and the plugin manifests (`.claude-plugin/`, `.codex-plugin/`, `.cursor-plugin/`, `.antigravity-plugin/`, `gemini-extension.json`, the root `plugin.json` and `hooks/hooks.json`); `--check` fails when one drifts from `package.json`                                                                                                                  |

`agent-skills <command> --help` prints the help of one command and runs nothing. An option no command knows is refused
before anything is written.

`help`, `init`, `doctor`, `project list|enable|disable`, `rules --check`, `drift` and the other commands listed in the
CLI language page speak Polish with `--lang pl` (or `AGENT_SKILLS_LANG=pl`); `--json` stays English ([CLI language](.docs/reference/cli-language.md)).

Installs are recorded in `~/.config/agent-skills/installs.json`; files you did not install or edited by hand are never
overwritten or deleted without `--force`.

To change an installed skill and still get updates, edit the copy, look at it with `agent-skills diff <skill>` and run
`agent-skills sync --merge` after an update ([Keep your own changes](.docs/how-to/getting-started.md#keep-your-own-changes-to-a-skill)).

## Part of the Skribly ecosystem

agent-skills needs nothing else to work: it is a standalone library for any repository and any of the agents above. It is also the skill layer of [Skribly](https://skribly.pl), a family of tools by the same authors — an optional integration, not a requirement. Sites: [skribly.pl](https://skribly.pl) (the product), [docs.skribly.pl](https://docs.skribly.pl) (documentation) and [ui.skribly.pl](https://ui.skribly.pl) (the design system).

Skribly is a private, non-commercial project of five co-authors: Dawid Olko, Piotr Smoła, Konrad Pluta, Michał Pilecki and Mateusz Olko. Its code is now open source, starting with agent-skills and Skribly Agent under the MIT licence.

|                                                                                         | Product                                                         | Role                                                                                     |
| --------------------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| <img src="https://github.com/skribly/agent/raw/main/assets/logo.svg" width="32" alt=""> | **[Skribly Agent](https://github.com/skribly/agent)**           | Desktop IDE for AI coding agents: tasks, git, pipelines, skills and audits in one window |
|                                                                                         | **[Skribly Tracker](https://skribly.pl/apps/skribly-tracker/)** | Issue tracker: projects, issues, Kanban boards and time logs, with an API for agents     |
| <img src="assets/logo.svg" width="32" alt="">                                           | **[agent-skills](https://github.com/skribly/agent-skills)**     | Portable skills for AI coding agents, with one installer for fifteen agents              |

Work is planned in Skribly Tracker, Skribly Agent turns a task into a branch, a task file and an agent session, and the agents work with agent-skills. agent-skills works on its own in any repository — Skribly is just one place that uses it.

**Optional: Skribly Agent.** [Skribly Agent](https://github.com/skribly/agent) clones agent-skills, shows the catalog from [`skills.json`](skills.json) (stable v1 contract, [schema](schema/skills.schema.json)), installs the chosen skills **per project and per agent** through this CLI (with a plain copy as fallback, using the app's own runtime so no separate Node install is needed), and can ask an agent to **adapt** the installed skills and `.tasks/workflow.md` to the project's conventions (check commands, base branch, branch and commit patterns, dev URL). The project profile `.skribly/project.json` uses the schema of `@skribly/core`, so the apps and the skills read the same file.

## Development

Node 26 for development (`nvm use` reads `.nvmrc`); the CLI itself runs on Node 20 and newer. Run `npm ci` (Prettier and oxlint are the only dev dependencies, see ADR 0003; there are no runtime dependencies). Run `npm run setup` once to install the git hooks (no commit on `main`, no AI trailer, a header comment in every source file, no secret).

| Script                 | Does                                                                                                                                                                                                                                                                  |
| ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm run setup`        | installs the git hooks (`git config core.hooksPath .tools/hooks`)                                                                                                                                                                                                     |
| `npm run typecheck`    | parses every tracked `.mjs`, `.cjs` and `.js` file with `node --check` (plain JavaScript has no types to check)                                                                                                                                                       |
| `npm run lint`         | oxlint with its correctness rules, warnings as errors (`.oxlintrc.json`)                                                                                                                                                                                              |
| `npm test`             | the node:test suite with fixtures                                                                                                                                                                                                                                     |
| `npm run test:e2e`     | packs the library with `npm pack`, unpacks it and runs `list`, `init` and `doctor` from the unpacked copy; drives the CLI in a sandbox (install, lock check, `doctor`, uninstall, `init --dry-run`)                                                                   |
| `npm run manifest`     | regenerates `skills.json`, `.docs/reference/tokens.md`, the plugin manifests and the copies of the shared scripts and templates inside the skills                                                                                                                     |
| `npm run format`       | formats the repository with the shared Prettier config                                                                                                                                                                                                                |
| `npm run format:check` | fails when a file is not formatted                                                                                                                                                                                                                                    |
| `npm run check`        | every gate, as in CI: `typecheck`, `lint`, `manifest --check`, `eval`, `.tools/validate-skills.mjs`, the tests, `check-headers`, `check-comments`, `check-licenses`, `format:check`, `agent-files --check`, `check-standard --links`, `check:rules` and `check:drift` |
| `npm run check:full`   | `npm run check`, then `npm run test:e2e`; the e2e tests pack the library and drive the CLI, so they stay out of `check`                                                                                                                                               |

The CLI runs from the working tree: `node cli/agent-skills.mjs <command>`. `node cli/agent-skills.mjs manifest --check` validates skills, shared files and `skills.json` on its own, including the limits of the Agent Skills specification; `node .tools/validate-skills.mjs` also runs the specification's reference validator `skills-ref` when it is installed (CI installs it; see [adapters.md](.docs/reference/adapters.md#reference-validator)).

```text
skills/<name>/          SKILL.md + reference/ (on demand) + scripts/ (Node, zero deps) + templates/
shared/scripts/         stack.mjs, yaml-lite.mjs, project.mjs, lessons.mjs, findings.mjs, launch.mjs and more: shared helpers copied into the skills that use them
cli/agent-skills.mjs    the CLI; cli/lib/ adapters, installer, agent-files, doctor, hooks, attribution, manifest
bin/                    agent-skills (sh) and agent-skills.cmd (Windows)
templates/              workflow.md, STATE.md, SPEC.md, credentials.env.example, tasks/ READMEs, ci/ (agent in CI), nightly/ (nightly report)
rules/, rules.json      the rule dictionary: rules/<technology>/<rule>/rule.md, indexed in rules.json
skills.json, schema/    manifest for apps (generated, validated in CI); project.schema.json from @skribly/core
plugin manifests        .claude-plugin/, .codex-plugin/, .cursor-plugin/, .antigravity-plugin/, gemini-extension.json, plugin.json, hooks/ (generated)
.docs/                  how-to/ (getting started, trackers, commit hook, writing skills, evals), reference/ (skills, pipeline, ecosystem, adapters, agent files, rules, drift, token saving, FAQ and more), adr/, research/, archive/
.tools/, .claude/agents/ checks, git hooks and agent roles copied from the shared Skribly tooling (do not edit; validate-skills.mjs is ours)
AGENTS.md               the instructions every coding agent reads; CLAUDE.md only imports it
test/                   node:test suite with fixtures; CI on Ubuntu, macOS and Windows
```

Issues and pull requests are welcome: read [CONTRIBUTING.md](CONTRIBUTING.md) and [.docs/how-to/writing-skills.md](.docs/how-to/writing-skills.md); `npm test` and `node cli/agent-skills.mjs manifest --check` must pass. CI runs on Ubuntu, macOS and Windows.

Commits follow Conventional Commits in English, without AI co-author trailers. Work lands on `develop`; `main` only receives merges of `develop`. A version tag on `main` publishes a GitHub Release with notes grouped from the commits; `develop` is the integration branch. The repository dogfoods itself: the coding agents that work on agent-skills use the very skills it ships — `task`, `commit`, `review`, `test-loop` and the rest.

## Documentation

|                                                                                            |                                                                                                               |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| [Getting started](.docs/how-to/getting-started.md)                                         | installation, project scope, updates, Windows                                                                 |
| [Skills](.docs/reference/skills.md)                                                        | the full catalog with when-to-use and examples                                                                |
| [Pipeline](.docs/reference/pipeline.md)                                                    | plan to merge, step by step, with the guardrails and where each is called                                     |
| [Ecosystem](.docs/reference/ecosystem.md)                                                  | how the skills connect: project profile, lessons, the flow from a Tracker issue to the core event             |
| [Trackers](.docs/how-to/trackers.md)                                                       | setup for Redmine, Jira, GitHub, GitLab, Linear and Skribly Tracker                                           |
| [Token saving](.docs/reference/token-saving.md)                                            | how skills keep the context small, with measurements                                                          |
| [Commit hook](.docs/how-to/commit-hook.md)                                                 | the `commit-msg` hook that strips AI trailers                                                                 |
| [Work record](.docs/how-to/work-record.md)                                                 | show in Skribly Tracker what an agent used and checked                                                        |
| [Agent tooling](.docs/reference/agent-tooling.md)                                          | delete guard, status line, permission presets, MCP smoke test, the CI agent job                               |
| [Evals](.docs/reference/evals.md)                                                          | `evals/evals.json`, the static router, the description check and the confirmed agent run                      |
| [Rule dictionary](.docs/reference/rules.md)                                                | every rule by technology with its severity, versions, pattern check and source, generated from `rules/`       |
| [Agent files](.docs/reference/agent-files.md)                                              | `agent-skills agent-files`: the files each coding agent needs, generated from one `AGENTS.md`                 |
| [Drift check](.docs/reference/drift.md)                                                    | `agent-skills drift`: the paths and `npm run` scripts that `AGENTS.md` names and the repository no longer has |
| [Findings file](.docs/reference/findings.md)                                               | `.skribly/findings/<skill>.json`, the findings that `review` and `security-audit` keep as data                |
| [Writing skills](.docs/how-to/writing-skills.md) · [Adapters](.docs/reference/adapters.md) | authoring a skill; where each agent looks for skills                                                          |
| [FAQ](.docs/reference/faq.md) · [Changelog](CHANGELOG.md)                                  | common questions; what changed in each release                                                                |
| [AGENTS.md](AGENTS.md) · [Contributing](CONTRIBUTING.md)                                   | the short rules for coding agents; how to contribute                                                          |

The folders: `.docs/how-to/` task guides, `.docs/reference/` catalog and facts, `.docs/adr/` decisions of this repository (the decisions for the whole Skribly ecosystem are kept with the shared Skribly tooling, which is not public), `.docs/research/` surveys, `.docs/archive/` old plans, `.docs/TODO.md` the generated task list.

## Changelog

What changed in each release, and what is still unreleased: [CHANGELOG.md](CHANGELOG.md).

## Authors

<table>
<tr>
<td align="center" width="20%"><img src="https://skribly.pl/img/authors/dawid-olko.webp" width="96" alt="Dawid Olko"><br><b>Dawid Olko</b><br>Fullstack / AI Developer<br><a href="https://github.com/dawidolko">GitHub</a> · <a href="https://www.linkedin.com/in/dawidolko/">LinkedIn</a></td>
<td align="center" width="20%"><img src="https://skribly.pl/img/authors/piotr-smola.webp" width="96" alt="Piotr Smoła"><br><b>Piotr Smoła</b><br>Frontend Developer / Fullstack<br><a href="https://github.com/PiotrSmola">GitHub</a> · <a href="https://www.linkedin.com/in/piotr-smo%C5%82a-181aab344/">LinkedIn</a></td>
<td align="center" width="20%"><img src="https://skribly.pl/img/authors/konrad-pluta.webp" width="96" alt="Konrad Pluta"><br><b>Konrad Pluta</b><br>AI Developer<br><a href="https://github.com/g00staw">GitHub</a> · <a href="https://www.linkedin.com/in/konrad-k-pluta/">LinkedIn</a></td>
<td align="center" width="20%"><img src="https://skribly.pl/img/authors/michal-pilecki.webp" width="96" alt="Michał Pilecki"><br><b>Michał Pilecki</b><br>AI Developer<br><a href="https://github.com/Prawy126">GitHub</a> · <a href="https://www.linkedin.com/in/micha%C5%82-pilecki-09b6a2337/">LinkedIn</a></td>
<td align="center" width="20%"><img src="https://skribly.pl/img/authors/mateusz-olko.webp" width="96" alt="Mateusz Olko"><br><b>Mateusz Olko</b><br>AI Developer<br><a href="https://github.com/OlkoMateusz">GitHub</a> · <a href="https://olkomateusz.github.io/portfolio/">Portfolio</a></td>
</tr>
</table>

## Licence

[MIT](LICENSE) © Dawid Olko, Piotr Smoła, Konrad Pluta, Michał Pilecki and Mateusz Olko
