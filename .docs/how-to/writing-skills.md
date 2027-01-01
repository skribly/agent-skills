# Writing a skill

## Folder layout

```text
skills/<name>/
  SKILL.md            required: front matter + short procedure (max 110 lines)
  reference/*.md      optional: rarely needed detail, linked from SKILL.md, read on demand (max 260 lines each)
  scripts/*.mjs       optional: Node scripts, no dependencies, short output
  templates/*         optional: files the skill copies or fills in
```

`<name>` is lowercase kebab-case, at most 64 characters, and equals the folder name.

## Front matter

Only portable keys, so every agent accepts the file:

```yaml
---
name: changelog
description: Writes a CHANGELOG entry from commits since the last tag in the project's style. Use for "/changelog", "$changelog", "update the changelog", before a release.
license: MIT # the license of package.json
compatibility: Requires Node.js 20+ and git. # what the scripts need, max 500 chars
metadata:
  title: Changelog entry # max 40 chars, shown in catalogs
  category: docs # workflow | quality | docs | audit | meta (skills.json contract)
  tags: changelog, release # comma-separated
  targets: claude, codex # optional; default is every supported agent
  stacks: web # optional; the project stacks the skill fits (see below); none means a general skill
  loads: reference/rules.md # optional; references every run reads, counted in the token budget
  version: 0.4.0 # the version of package.json
---
```

`license`, `compatibility` and `metadata.version` are the optional fields of the
[Agent Skills specification](https://agentskills.io/specification); this repository requires all three.
`license` and `metadata.version` must equal `package.json`, so a version bump changes every `SKILL.md` in the same
commit. `compatibility` names what the skill's scripts need (Node.js 20+, git, Playwright, network access); a skill
without scripts says so.

A skill that commits, pushes, posts or merges also sets `metadata.invocation: manual` and is added to `MANUAL_SKILLS`
in `cli/lib/skills.mjs`; `manifest --check` fails when the two disagree. Agents then start it only when a person names it.

The **description is the trigger**: agents decide to load a skill from it. Say what the skill does and when to use
it, including the phrases people type (`/name`, `$name`, natural requests). Max 1,024 characters, no `<` or `>`
(some agents read them as XML), and plain YAML values must not contain `: ` or ` #` (quote the value if they must).
`agent-skills manifest --check` validates all of this with a strict parser, and also that the use case comes before
the `Use for` clause and that the listing entry stays under 1,536 characters. Every skill also keeps
`evals/evals.json` with at least 4 prompts that must trigger it and 4 near misses that must not; `agent-skills eval`
routes them against every description in `npm run check`, so improve the description when one fails
([evals.md](../reference/evals.md)).

## Stack fit

`agent-skills init` installs into a project only the skills that fit it. The rule:

- A skill **without** `metadata.stacks` is general (task, commit, review, ...) and is installed in every project.
- A skill **with** `metadata.stacks` is installed when at least one of its tags is among the project's tags.
- The project's tags come from the profile and the stack detection (`cli/lib/fit.mjs`): the runtimes of
  `stack` in `.skribly/project.json` (`node`, `python`, `php`, `go`, `jvm`, `ruby`, `rust`, `dotnet`), plus `web`
  (a frontend or page-serving framework, or page files such as `.html`, `.vue`, `.tsx`, `.blade.php`), `backend`
  (a server framework or an API spec), `database` (migrations, a database in compose or env files, an ORM, or a
  framework with one built in), `docker` (a Dockerfile or compose file), `data` (notebooks or pandas, numpy and
  their like), `llm` (the SDK of a model provider or an agent framework), `skribly` (a repository of the Skribly
  ecosystem: its `origin` is under `skribly/`, it depends on a `@skribly/` package, or it holds the plan those skills
  read, `.docs/plan/agents.md`) and `skribly-app` (a dependency on `@skribly/core`). A profile can name a tag itself in
  `stack`.
- A person's choice wins: `agent-skills project disable <skill>` keeps a skill out and `project enable <skill>`
  keeps one in, both recorded in `.skribly/agent-skills.json`.

Tag a skill only when it is useless without that stack (`wcag-audit` needs `web`); when in doubt, leave it general.

## What makes a skill more than advice

- **A script where a script is surer than prose**: counting, comparing, reading a long file. It prints a few lines; the
  agent judges them. A reader of a diff builds on `shared/scripts/diff-lines.mjs` (add the skill to `DIFF_USERS`).
- **A decision table** where the reader has to choose, with a default.
- **Depth in `reference/`**, one level deep, each file linked from the step that needs it and with a contents list when
  it is long. A worked example shows the real output of the script, and the cases that go wrong.
- **Neighbours**: name the skill that takes over, and add a line to the table in
  [skills.md](../reference/skills.md#which-skill-when-two-look-alike) when two look alike.

## Token budget

`skills.json` holds `tokens` (the run: `SKILL.md` plus the `metadata.loads` references, characters / 4) and a
`budget` per skill. `manifest --write` sets the budget of a new skill at its size plus 15 percent and keeps every
existing one; `manifest --check` fails when a skill grows past it. Shorten the skill or move detail to `reference/`
first; raise a budget on purpose with `agent-skills manifest --write --rebudget <name>`. The published table is
[.docs/reference/tokens.md](../reference/tokens.md), regenerated by `manifest --write`.

## Body: write for an agent that pays per line

- English, imperative, numbered steps. Facts and commands, not motivation.
- Put the safety rules where they apply (ask before, never do X) and keep them explicit.
- Link reference files with relative Markdown links: `[reference/setup.md](reference/setup.md)`. The rules
  format rewrites these links to the support copy, so keep them relative.
- Refer to scripts as `node scripts/<file>.mjs` and add "(path relative to this file)" once.
- Right after the title, tell the agent to read `.skribly/project.json` and `.skribly/lessons.md` first and to use
  their commands and conventions; your own detection is the fallback. Every skill has this line.
- Skills that learn something about the project end with a "Learn" step that proposes one lesson and writes it with
  `node scripts/lessons.mjs add` only after the user agrees (add the skill to `LESSON_USERS` in `cli/lib/skills.mjs`).
- End with a "Report" section that says what the agent tells the user.

## Scripts

- Node 20+, ES modules, standard library only (built-in `fetch`, `node:fs`, `node:child_process`).
- Print a compact, readable summary by default; `--json` for machines. Never dump raw tool output.
- Export the pure functions (parsers, formatters) and guard the CLI with a realpath check, because user-scope installs
  are symlinks:

```js
const isMain = () => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))
  } catch {
    return false
  }
}
if (isMain()) main(process.argv.slice(2))
```

- Starting a program: never `shell: true` and never a bare name in `spawnSync` or `execFileSync`. Use `runSync` or
  `runFile` from `shared/scripts/launch.mjs` (add the skill to `LAUNCH_USERS` in `cli/lib/skills.mjs`): they look the
  program up on PATH themselves, skip empty, relative and in-project PATH entries (so `node_modules/.bin` and an in-project `.venv/bin` are not used) and the working folder, and on
  Windows start a `.cmd` or `.bat` through cmd.exe only with arguments free of `& | ^ % ! < > "` and line breaks. A
  revision, range or branch name from the caller or the profile goes to git through `revArgs` (`--end-of-options`
  before it, `--` before paths).
- Cross-platform: `path` for paths, no Bash-only syntax.
- Exit codes: 0 ok, 1 findings or failures, 2 usage errors, 3 "tool unavailable" when an optional tool is missing.
- A skill must work when installed alone. Code shared by several skills lives in `shared/scripts/` and is copied into
  each skill by `npm run manifest` (see `SHARED_COPIES` in `cli/lib/skills.mjs`); edit the shared file, never a copy.

## Tests

Add tests in `test/*.test.mjs` with `node:test`:

- unit tests for the exported functions with small fixtures (`test/fixtures/`);
- an end-to-end run of the script in a temp git repository created with `sandbox()` and `initRepo()` from
  `test/helpers.mjs` (fake `HOME`, isolated git config).
  Never use real tokens or token-shaped strings in fixtures; build them at runtime.

## Register and check

```bash
npm run manifest        # syncs shared copies, rewrites skills.json and .docs/reference/tokens.md
npm test                # all tests
node cli/agent-skills.mjs install --target all --scope project --project /tmp/try --skills <name> --dry-run
```

Then add the skill to the tables in `README.md` and `.docs/reference/skills.md`, and to `CHANGELOG.md`.
