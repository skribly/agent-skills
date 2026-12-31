# Adapters: where each agent gets the skills

Checked against the vendors' documentation on **2026-10-29** (Devin, Windsurf/Devin Desktop, the project instruction files, the reference validator and the Codex and OpenCode instruction sources on **2026-11-11**; Kiro, Amazon Q, Junie, Augment, Cline, Continue, Aider, Trae, Zed, Roo Code and the manual-only fields on **2026-11-19**). Agents move fast; if a location changes, the fix is one
entry in [`cli/lib/adapters.mjs`](../../cli/lib/adapters.mjs) plus a test in [`test/adapters.test.mjs`](../../test/adapters.test.mjs).

## Summary

Every supported agent now reads native **Agent Skills** folders (`<name>/SKILL.md` with `name` + `description`
front matter, optional `reference/`, `scripts/`, `templates/`). Seven of them read the same shared folder in a
project, `.agents/skills`, so one copy serves Codex, Cursor, Antigravity CLI, Gemini CLI, OpenCode, GitHub Copilot and
Devin (Devin CLI and Devin Desktop, the former Windsurf), and also Junie, Augment, Zed and Roo Code. Claude Code reads
only `.claude/skills`; Kiro, Cline, Continue and Trae read folders of their own. `windsurf` is an alias of `devin`,
`amazonq` of `kiro`. Antigravity CLI (`agy`) replaced Gemini CLI on 2026-06-18; the `gemini` target is legacy and keeps
working for people who still run Gemini CLI.

### Default format: `--format skills`

| Target        | Project scope (copy)                                      | User scope (symlink)                                                                                           | Invoke                                  |
| ------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | --------------------------------------- |
| `claude`      | `.claude/skills/<name>/`                                  | `~/.claude/skills/<name>` (`$CLAUDE_CONFIG_DIR` respected)                                                     | `/task 123`                             |
| `codex`       | `.agents/skills/<name>/`                                  | `~/.agents/skills/<name>`                                                                                      | `$task 123` (or `/skills`)              |
| `cursor`      | `.agents/skills/<name>/`                                  | `~/.agents/skills/<name>`                                                                                      | `/task 123` in Agent chat, or automatic |
| `antigravity` | `.agents/skills/<name>/`                                  | `~/.gemini/antigravity-cli/skills/<name>` (it reads no `~/.agents/skills`)                                     | `/task 123`                             |
| `gemini`      | `.agents/skills/<name>/` + `.gemini/commands/<name>.toml` | `~/.agents/skills/<name>` + `~/.gemini/commands/<name>.toml`                                                   | `/task 123`                             |
| `opencode`    | `.agents/skills/<name>/` + `.opencode/commands/<name>.md` | `~/.agents/skills/<name>` + `~/.config/opencode/commands/<name>.md`                                            | `/task 123`                             |
| `copilot`     | `.agents/skills/<name>/`                                  | `~/.agents/skills/<name>`                                                                                      | `/task 123` (VS Code, Copilot CLI)      |
| `devin`       | `.agents/skills/<name>/`                                  | `~/.agents/skills/<name>` (Devin CLI also reads `~/.config/devin/skills`, on Windows `%APPDATA%\devin\skills`) | `/task 123`                             |
| `windsurf`    | alias of `devin`: the same folders, and a one-line notice | alias of `devin`                                                                                               | `/task 123`                             |

### More agents (checked 2026-11-19)

| Target     | Project scope (copy)                                                         | User scope (symlink)        | Notes                                                                                                                              |
| ---------- | ---------------------------------------------------------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `kiro`     | `.kiro/skills/<name>/`                                                       | `~/.kiro/skills/<name>`     | Kiro reads only its own folders; `AGENTS.md` is always included. Devin reads `.kiro/skills` too.                                   |
| `amazonq`  | alias of `kiro`                                                              | alias of `kiro`             | Amazon Q Developer's CLI is now Kiro CLI; `agent-files --agents amazonq` writes `.amazonq/rules/agents.md` for the IDE plugin      |
| `junie`    | `.agents/skills/<name>/` (Junie reads it in a trusted project)               | `~/.agents/skills/<name>`   | Junie also reads `.junie/skills`; it reads `.junie/AGENTS.md`, then `AGENTS.md`                                                    |
| `augment`  | `.agents/skills/<name>/`, or the project's `.claude/skills` when present     | `~/.agents/skills/<name>`   | Augment reads `.augment/skills`, `.claude/skills` and `.agents/skills`, its own folder first                                       |
| `cline`    | `.cline/skills/<name>/`, or the project's `.claude/skills` when Claude is in | `~/.cline/skills/<name>`    | Cline reads `.cline/skills`, `.clinerules/skills`, `.claude/skills` and `AGENTS.md`; no `.agents/skills`                           |
| `continue` | `.continue/skills/<name>/`, or the project's `.claude/skills`                | `~/.continue/skills/<name>` | No skills page in the docs: folders from the `skills` CLI table and Continue's CLI source; `--agents continue` writes a rule       |
| `trae`     | `.trae/skills/<name>/`                                                       | `~/.trae/skills/<name>`     | Trae's own pages (docs.trae.ai/ide/skills): `.agents/skills` only behind a setting; `--agents trae` writes `.trae/rules/agents.md` |
| `zed`      | `.agents/skills/<name>/`                                                     | `~/.agents/skills/<name>`   | Zed reads only these two folders, and `AGENTS.md`                                                                                  |
| `roo`      | `.agents/skills/<name>/`                                                     | `~/.agents/skills/<name>`   | Roo Code was archived on 2026-05-15 (its repository is read-only): only by name, not in `all`                                      |
| `aider`    | nothing                                                                      | nothing                     | Aider has no skills; `agent-files --agents aider` writes `.aider.conf.yml` with `read: AGENTS.md`                                  |

`--target all` covers the fifteen agents above `windsurf` plus the eight before it; `init` without a detected agent
installs for the eight common ones (claude, codex, cursor, antigravity, gemini, opencode, copilot, devin).

The 17 agents of the front-end pack (`dawidolko/frontend-skills`) are all covered: the fifteen targets of `all`, Amazon Q
through `kiro` and its `.amazonq/rules` pointer, and Aider through `.aider.conf.yml`. `test/agents-parity.test.mjs`
installs into all 17 in one sandbox and fails when one of them finds neither the skills nor `AGENTS.md`.

### Skills that only run when asked

A skill that commits, pushes, posts or merges (`commit`, `merge`, `release`, `run-step`, `tracker-write`,
`newsletter`) carries `metadata.invocation: manual`; the list is `MANUAL_SKILLS` in `cli/lib/skills.mjs` and
`manifest --check` fails when a listed skill lacks the mark or an unlisted one has it. Each agent gets its own setting:

| Agent                                          | Setting                                                                                    | Where                                                                                           |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------- |
| Claude Code, Cursor, OpenCode, Zed, VS Code    | `disable-model-invocation: true` in the installed `SKILL.md`                               | every installed copy (code.claude.com, cursor.com, opencode.ai, zed.dev, code.visualstudio.com) |
| Devin                                          | `triggers: [user]` in the installed `SKILL.md`                                             | every installed copy (docs.devin.ai skills overview)                                            |
| Codex                                          | `policy.allow_implicit_invocation: false`                                                  | `skills/<name>/agents/openai.yaml`, generated by `manifest --write`                             |
| Kiro, Junie, Augment, Cline, Antigravity, Trae | none documented (2026-11-19); the skill text itself still asks before every commit or push |                                                                                                 |

The source `SKILL.md` keeps only the portable keys (the reference validator rejects others), so the installer writes
these two lines into each copy; such a skill is therefore always a copy, also at user scope where the other skills
are links (`agent-skills sync` refreshes it). Installs that read the repository directly (the Claude Code plugin,
`npx skills add`) see the portable file: Codex still finds `agents/openai.yaml`, the other agents may start the skill
on their own.

Gemini CLI and OpenCode load skills through a tool rather than a slash command, so the
installer also writes a **thin command** (a few lines: "use the `<name>` skill with these arguments"). The command
never duplicates the skill text, so `git pull` + `agent-skills sync` is enough to update.

### Windsurf is an alias of Devin

Windsurf is now **Devin Desktop**. Its skills page lists `.devin/skills/<name>/` in the workspace ("`.agents/skills/`
and the legacy `.windsurf/skills/` are also read") and `~/.config/devin/skills/<name>/` globally ("`~/.agents/skills/`
is also read"); its workflows page says "Workflows are specific to Cascade — Devin Local does not support them.
Migrate your workflows to skills." (all checked 2026-11-11). So `--target windsurf` resolves to `devin`, writes
exactly what `--target devin` writes and prints one notice; nothing goes to `.windsurf/workflows` or
`~/.codeium/windsurf/global_workflows`. For one minor release `--legacy-windsurf` keeps the old target (thin
workflows in `--format skills`, `.windsurf/rules` in `--format rules`), and `sync` keeps it for an install that
recorded it. `uninstall --target windsurf` (or `all`) also matches the records of the old target, so the `.windsurf`
files an older version wrote are removed; `doctor` lists them under Notes until then.

### Classic format: `--format rules` (older agent versions)

| Target                     | Written                                                                                                      | Notes                                                                                                          |
| -------------------------- | ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| `cursor`                   | `.cursor/rules/<name>.mdc` (`description`, empty `globs`, `alwaysApply: false` = "Agent Requested")          | Project scope only: Cursor keeps user rules in its settings UI, not on disk.                                   |
| `windsurf` (legacy)        | `.windsurf/rules/<name>.md` (`trigger: model_decision`, `description`), only with `--legacy-windsurf`        | Project scope only (the user level is a single `global_rules.md`). 12,000-character limit per file is checked. |
| `copilot`                  | `.github/instructions/<name>.instructions.md` (`name`, `description`); user scope `~/.copilot/instructions/` | No `applyTo`, so the file is not attached to every request; add it in chat when needed.                        |
| `gemini`                   | `.gemini/commands/<name>.toml` with the whole skill inlined, `{{args}}` appended                             | `@{` and `!{` in the text are neutralised so Gemini never injects files or runs commands from skill text.      |
| `opencode`                 | `.opencode/commands/<name>.md` with the whole skill inlined, `$ARGUMENTS` appended                           |                                                                                                                |
| `claude`, `codex`, `devin` | same as `skills` (so is `windsurf` without `--legacy-windsurf`)                                              | they have no other format                                                                                      |

In this format a **support copy** of the skill folder (`.cursor/agent-skills/<name>/`, `.windsurf/agent-skills/<name>/`,
`.github/agent-skills/<name>/`, `.gemini/agent-skills/<name>/`, `.opencode/agent-skills/<name>/`) holds `reference/`,
`scripts/` and `templates/`, and the generated text links to it.

## Rule files of the rule dictionary (`agent-skills rules --write`)

`agent-skills rules --write --agents <a,...> [--tech <t,...>] [--project <dir>] [--dry-run] [--force]` writes the
rules of `rules/` as one glob-scoped rule file per technology (`agent-skills-<technology>`), so an agent loads them
only while it works on a file they apply to. Only agents whose vendor documents such a format get one (checked
2026-11-20; the links are also in the header of `cli/lib/rule-files.mjs`):

| Agent         | File                                                    | Scope keys                                    | Source                                                                                               |
| ------------- | ------------------------------------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `claude`      | `.claude/rules/agent-skills-<t>.md`                     | `paths` (list)                                | https://code.claude.com/docs/en/memory                                                               |
| `cursor`      | `.cursor/rules/agent-skills-<t>.mdc`                    | `description`, `globs`, `alwaysApply: false`  | https://cursor.com/docs/context/rules                                                                |
| `copilot`     | `.github/instructions/agent-skills-<t>.instructions.md` | `applyTo`, `description`                      | https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions |
| `antigravity` | `.agents/rules/agent-skills-<t>.md`                     | `trigger: glob`, `globs`, `description`       | https://antigravity.google/docs/rules                                                                |
| `devin`       | `.devin/rules/agent-skills-<t>.md`                      | `trigger: glob`, `globs`                      | https://docs.devin.ai/desktop/cascade/memories                                                       |
| `cline`       | `.clinerules/agent-skills-<t>.md`                       | `paths` (list)                                | https://docs.cline.bot/features/cline-rules                                                          |
| `kiro`        | `.kiro/steering/agent-skills-<t>.md`                    | `inclusion: fileMatch`, `fileMatchPattern`    | https://kiro.dev/docs/steering/                                                                      |
| `trae`        | `.trae/rules/agent-skills-<t>.md`                       | `description`, `globs`, `alwaysApply: false`  | https://docs.trae.ai/ide/rules                                                                       |
| `continue`    | `.continue/rules/agent-skills-<t>.md`                   | `name`, `description`, `globs`, `alwaysApply` | https://docs.continue.dev/customize/deep-dives/rules                                                 |

No rule file, with the reason: Codex, Gemini CLI, Zed and Junie (no glob-scoped rule files, only an instructions
file), OpenCode (no rule file per glob), Augment (glob scoping not documented), Amazon Q (its project rules always
apply), Aider (no rule files), Roo Code (archived). They read `AGENTS.md` and can run `agent-skills rules`.

A pattern without a slash matches the file name in any folder, as in the dictionary, so it gets a leading `**/`.
Each file carries a "Generated by agent-skills rules --write" marker; a file without it is kept unless `--force`.

## Project instruction files (`agent-skills agent-files`)

`AGENTS.md` is the single source of instructions of a repository. `agent-skills agent-files` generates what each agent
needs from it; the locations live in `INSTRUCTION_FILES` in [`cli/lib/adapters.mjs`](../../cli/lib/adapters.mjs), next to
the skill folders of `planTarget`. See [agent-files.md](agent-files.md).

Pointer files only for an agent that does not read `AGENTS.md`; project skill folders only with `--skills`. Checked
2026-11-11 against the vendor pages named in `INSTRUCTION_FILES`.

| Agent               | Reads `AGENTS.md` itself                                                                                                          | Generated file                                                                                   | Contents                                                                                         | Skill folder                                  |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------ | --------------------------------------------- |
| `claude`            | yes since v2.1.277, but only when there is no `CLAUDE.md`                                                                         | `CLAUDE.md`                                                                                      | exactly the line `@AGENTS.md` (an import, expanded into context); no marker, the lock records it | `.claude/skills`                              |
| `codex`             | yes                                                                                                                               | none                                                                                             |                                                                                                  | `.agents/skills`                              |
| `antigravity`       | yes: workspace rules come from `GEMINI.md` and `AGENTS.md` (gcli-migration page, 2026-11-19)                                      | none                                                                                             |                                                                                                  | `.agents/skills`                              |
| `cursor`            | yes: "Cursor supports AGENTS.md in the project root and subdirectories" (https://cursor.com/docs/rules, 2026-11-11)               | none (older versions wrote `.cursor/rules/agents.mdc`; `--prune` removes it)                     |                                                                                                  | `.agents/skills`                              |
| `gemini` (see note) | no (only through the `context.fileName` setting)                                                                                  | `GEMINI.md`, only with `--agents gemini`                                                         | marker comment and `@./AGENTS.md` (Gemini's `@file` import)                                      | `.agents/skills`                              |
| `opencode`          | yes                                                                                                                               | none                                                                                             |                                                                                                  | `.agents/skills`                              |
| `copilot`           | partly: the page says agent instructions are "currently not supported by all Copilot features" (2026-11-11), so the pointer stays | `.github/copilot-instructions.md`                                                                | marker comment and a Markdown link to `../AGENTS.md` (the page documents no import syntax)       | `.agents/skills`                              |
| `devin`             | yes                                                                                                                               | none                                                                                             |                                                                                                  | `.agents/skills`                              |
| `kiro`              | yes: `AGENTS.md` is always included (kiro.dev/docs/steering, 2026-11-19)                                                          | none                                                                                             |                                                                                                  | `.kiro/skills` (with `--agents kiro`)         |
| `amazonq`           | the IDE plugin reads `.amazonq/rules`; Kiro CLI reads it only without `.kiro`                                                     | `.amazonq/rules/agents.md`, only with `--agents amazonq`                                         | one link to `AGENTS.md`                                                                          | none                                          |
| `junie`             | yes: `.junie/AGENTS.md`, then `AGENTS.md`                                                                                         | none                                                                                             |                                                                                                  | `.agents/skills`                              |
| `augment`           | yes                                                                                                                               | none                                                                                             |                                                                                                  | `.agents/skills`                              |
| `cline`             | yes: `AGENTS.md` next to `.clinerules/` (docs.cline.bot/features/cline-rules)                                                     | none                                                                                             |                                                                                                  | `.cline/skills` (with `--agents cline`)       |
| `continue`          | not stated on the rules page                                                                                                      | `.continue/rules/agents.md` (`alwaysApply: true`), only with `--agents continue`                 | front matter (`alwaysApply: true`) and one link                                                  | `.continue/skills` (with `--agents continue`) |
| `aider`             | no: a conventions file is loaded with `read:`                                                                                     | `.aider.conf.yml` with `read: AGENTS.md`, only with `--agents aider`; a hand-written one is kept | `read: AGENTS.md` and a marker comment                                                           | none                                          |
| `trae`              | only behind a setting                                                                                                             | `.trae/rules/agents.md`, only with `--agents trae`                                               | one link to `AGENTS.md`                                                                          | `.trae/skills` (with `--agents trae`)         |
| `zed`               | yes: the first of `.rules`, …, `AGENTS.md`, `CLAUDE.md`                                                                           | none                                                                                             |                                                                                                  | `.agents/skills`                              |

Gemini note: the Gemini CLI page (checked 2026-11-11) says unpaid-tier and Google One users had Gemini CLI replaced by
Antigravity CLI on June 18th, 2026, so for them `GEMINI.md` may point at a tool they no longer have. Antigravity CLI
reads `AGENTS.md` itself (gcli-migration page, checked 2026-11-19), so it needs no pointer file.

Windsurf (Devin Desktop) is not a separate agent here; it reads `.agents/skills` and `AGENTS.md` ("read as an
always-on rule", https://docs.devin.ai/desktop/cascade/memories, 2026-11-11), so a generated repository works there
without an extra file. A generated Gemini command (`.gemini/commands`) is not part of this: the
skill folders are enough, and `install` still writes the thin commands where wanted.

## Install modes and safety

- **User scope** defaults to **symlinks** (Windows: directory junctions, no admin rights needed), so `git pull` in this
  repository updates every agent at once. **Project scope** defaults to **copies**, so the project works for teammates
  without this repository. Override with `--link` / `--copy`.
- Every written path is stored in `~/.config/agent-skills/installs.json` with its hash. `uninstall` removes only those
  paths, skips anything edited by hand (unless `--force`), keeps a shared `.agents/skills/<name>` while another
  installed agent still uses it, and removes directories it leaves empty.
- A copied skill edited by hand stays as it is on `sync`; `sync --merge` joins the edits with the new version
  ([how](../how-to/getting-started.md#keep-your-own-changes-to-a-skill)).
- An existing file that agent-skills did not write is never overwritten. With `--force` it is moved to
  `<path>.bak-agent-skills` first.

## One copy per agent

Skills are installed once per person, in user scope (core ADR 0044); a repository holds no copy. The folders each
agent reads are the table `SKILL_READERS` in [`cli/lib/adapters.mjs`](../../cli/lib/adapters.mjs), checked
**2026-11-11** against the pages in the last column. "Wins" says whether the vendor documents that one copy is used
when two folders hold the same name.

| Agent           | User folders                                                                                                                                                             | Project folders                                                                                                                               | Wins                | Source                                                                                                                                                                            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code     | `~/.claude/skills`                                                                                                                                                       | `.claude/skills` (and parents up to the repository root)                                                                                      | yes                 | https://code.claude.com/docs/en/skills ("personal over project")                                                                                                                  |
| Codex           | `~/.agents/skills` (also `/etc/codex/skills`)                                                                                                                            | `.agents/skills` from the working folder up to the repository root                                                                            | no                  | https://learn.chatgpt.com/docs/build-skills ("both can appear in skill selectors")                                                                                                |
| Cursor          | `~/.agents/skills`, `~/.cursor/skills`, `~/.claude/skills`, `~/.codex/skills`                                                                                            | `.agents/skills`, `.cursor/skills`, `.claude/skills`, `.codex/skills`                                                                         | no                  | https://cursor.com/docs/skills (not documented, so counted twice)                                                                                                                 |
| Antigravity CLI | `~/.gemini/antigravity-cli/skills`, `~/.gemini/skills`                                                                                                                   | `.agents/skills` (a legacy `.gemini/skills` must be moved there)                                                                              | not documented      | https://antigravity.google/docs/cli/gcli-migration.md                                                                                                                             |
| Gemini CLI      | `~/.gemini/skills`, `~/.agents/skills`                                                                                                                                   | `.gemini/skills`, `.agents/skills`                                                                                                            | yes                 | https://geminicli.com/docs/cli/skills/ ("the version from the higher-precedence location is used")                                                                                |
| OpenCode        | `~/.config/opencode/skills`, `~/.claude/skills`, `~/.agents/skills`                                                                                                      | `.opencode/skills`, `.claude/skills`, `.agents/skills`                                                                                        | yes                 | https://opencode.ai/docs/skills/ ("the source registered later supplies the skill")                                                                                               |
| Copilot         | `~/.copilot/skills`, `~/.agents/skills`; in VS Code also `~/.claude/skills`                                                                                              | `.github/skills`, `.claude/skills`, `.agents/skills`                                                                                          | no                  | https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills, https://code.visualstudio.com/docs/copilot/customization/agent-skills ("both skills appear") |
| Devin           | `~/.agents/skills`, `~/.config/devin/skills` (Windows `%APPDATA%\devin\skills`), `~/.codeium/<channel>/skills`, `~/.kiro/skills`, `~/.copilot/skills`, `~/.codex/skills` | `.agents/skills`, `.devin/skills`, `.windsurf/skills`, `.codeium/skills`, `.kiro/skills`, `.claude/skills`, `.github/skills`, `.codex/skills` | no                  | https://docs.devin.ai/cli/extensibility/skills/overview, https://docs.devin.ai/cli/reference/configuration/read-config-from (not documented)                                      |
| Kiro            | `~/.kiro/skills`                                                                                                                                                         | `.kiro/skills`                                                                                                                                | yes (workspace)     | https://kiro.dev/docs/skills/                                                                                                                                                     |
| Junie           | `~/.junie/skills`, `~/.agents/skills`                                                                                                                                    | `.junie/skills`, `.agents/skills` (trusted projects)                                                                                          | not stated          | https://junie.jetbrains.com/docs/agent-skills.html                                                                                                                                |
| Augment         | `~/.augment/skills`, `~/.claude/skills`, `~/.agents/skills`                                                                                                              | `.augment/skills`, `.claude/skills`, `.agents/skills`                                                                                         | yes (its own first) | https://docs.augmentcode.com/cli/skills                                                                                                                                           |
| Cline           | `~/.cline/skills`                                                                                                                                                        | `.cline/skills`, `.clinerules/skills`, `.claude/skills`                                                                                       | not stated          | https://docs.cline.bot/features/skills                                                                                                                                            |
| Continue        | `~/.continue/skills`                                                                                                                                                     | `.continue/skills`, `.claude/skills`                                                                                                          | not stated          | https://github.com/vercel-labs/skills/blob/main/docs/agents.md                                                                                                                    |
| Trae            | `~/.trae/skills`                                                                                                                                                         | `.trae/skills`, `.agents/skills` (setting)                                                                                                    | yes (`.trae` first) | https://docs.trae.ai/ide/skills                                                                                                                                                   |
| Zed             | `~/.agents/skills`                                                                                                                                                       | `.agents/skills`                                                                                                                              | one folder each     | https://zed.dev/docs/ai/skills                                                                                                                                                    |
| Roo Code        | `~/.roo/skills`, `~/.agents/skills`                                                                                                                                      | `.roo/skills`, `.agents/skills`                                                                                                               | not stated          | https://roocodeinc.github.io/Roo-Code/features/skills                                                                                                                             |

What the installer does with it: an agent that would get the shared `.agents/skills/<name>` but already reads, on
every surface, a skill folder written for another selected agent uses that folder instead. So `--target claude,cursor`
and `--target claude,opencode` write only `~/.claude/skills` (Cursor and OpenCode read it), and in project scope
Cursor, OpenCode, Copilot and Devin reuse the project's `.claude/skills`. The record lists both agents on that folder,
so `uninstall --target claude` keeps it for the other one.

`agent-skills doctor` counts, for every agent it finds (on PATH, by its config folder or in the install record), how
often it sees each skill in its user folders and in the project, and warns when one sees a skill twice and documents
no rule for which copy wins.

What cannot be one copy, by the vendors' own pages: **Cursor** and **Copilot in VS Code** read both `~/.claude/skills`
and `~/.agents/skills`. Claude Code reads only `.claude/skills` and Codex only `.agents/skills`, so a person who uses
Claude Code and Codex (or Gemini, Devin, the Copilot CLI) gives Cursor and Copilot in VS Code two identical copies,
and `doctor` says so. The largest set with one copy for each agent is `--target claude,codex,gemini,opencode,devin`
(CI checks it on three systems); without Claude, the `.agents` readers share one copy. Devin reads `~/.kiro/skills`
as well, so with Kiro and an `.agents` reader both installed Devin sees two copies, and `doctor` says so; Kiro reads
no other folder. Cline, Continue and Augment reuse a project's `.claude/skills` when Claude Code is installed there too. Not confirmed: whether
Cursor collapses two identical skills with the same name (its page does not say), whether the Copilot CLI reads
`~/.claude/skills` (its page does not name it), and whether Devin CLI reads `~/.claude/skills` (its import page lists
only the project folder). Devin's imports of other tools' folders can be switched off with `read_config_from`; a
person who turns off `claude` there no longer sees skills that the installer put only in `.claude/skills`.

Codex no longer names `~/.codex/skills` on its skills page (2026-11-11); agent-skills never writes there, and
`doctor` still warns when old copies there duplicate `~/.agents/skills`, which Cursor and Devin read too.

## Reference validator

Checked on **2026-11-11**. The Agent Skills specification (https://agentskills.io/specification, section
"Validation") names one reference validator: `skills-ref`, in the folder `skills-ref/` of
https://github.com/agentskills/agentskills.

| Item        | Value                                                                                                                                                                                                              |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Source      | https://github.com/agentskills/agentskills/tree/main/skills-ref (README and `pyproject.toml`)                                                                                                                      |
| Version     | 0.1.0 (`pyproject.toml`), commit `83021e2be457a9b6679148719c1f6074f0ad975e` of 2026-11-04, the pin CI uses                                                                                                         |
| Toolchain   | Python 3.11 or newer; dependencies `click` and `strictyaml`; the README says it is "intended for demonstration purposes only"                                                                                      |
| Install     | `python3 -m venv <dir> && <dir>/bin/pip install "skills-ref @ git+https://github.com/agentskills/agentskills@83021e2be457a9b6679148719c1f6074f0ad975e#subdirectory=skills-ref"` (the README installs from a clone) |
| Run         | `SKILLS_REF=<dir>/bin/skills-ref node .tools/validate-skills.mjs` (it calls `skills-ref validate <skill folder>` once per skill)                                                                                   |
| Not the one | npm `skills-ref` 0.1.5: published by an unrelated maintainer, not named by the specification. PyPI `skills-ref` 0.1.1 (2026-01-10): same author, but its repository link answers 404; **not confirmed**            |

What it checks (`validator.py`): only the keys `name`, `description`, `license`, `allowed-tools`, `metadata`,
`compatibility`; `name` 1 to 64 characters, lowercase, no leading, trailing or double hyphen, equal to the folder;
`description` 1 to 1,024 characters; `compatibility` at most 500. `manifest --check` enforces the same in Node, plus
this repository's own rules (`license` and `metadata.version` equal to `package.json`, `compatibility` required). Why
CI runs Python for it: [ADR 0001](../adr/0001-run-the-agent-skills-reference-validator-with-python-in-ci.md).

## Sources

| Agent                          | Documentation                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Claude Code                    | Memory, `@path` imports and `AGENTS.md`: https://code.claude.com/docs/en/memory · Skills: https://code.claude.com/docs/en/skills · Attribution setting: https://code.claude.com/docs/en/settings-reference#attribution                                                                                                                                                                                                                                                                                                                                    |
| Codex                          | `AGENTS.md`: https://developers.openai.com/codex/guides/agents-md · Skills (`.agents/skills`, `~/.agents/skills`, `$skill`): https://learn.chatgpt.com/docs/build-skills (formerly developers.openai.com/codex/skills)                                                                                                                                                                                                                                                                                                                                    |
| Cursor                         | `AGENTS.md` and project rules (`.cursor/rules/*.mdc`, `alwaysApply`, `@file`): https://cursor.com/docs/rules · Rules (`.mdc`, `alwaysApply`, Agent Requested): https://cursor.com/docs/rules · Skills: https://cursor.com/docs/skills                                                                                                                                                                                                                                                                                                                     |
| Antigravity CLI                | Migration from Gemini CLI (skills in `.agents/skills`, `GEMINI.md` and `AGENTS.md`, `agy plugin import gemini`): https://antigravity.google/docs/cli/gcli-migration.md · Hooks (`.agents/hooks.json`): https://antigravity.google/docs/hooks.md                                                                                                                                                                                                                                                                                                           |
| Gemini CLI (legacy)            | `GEMINI.md` and `@file` imports: https://geminicli.com/docs/cli/gemini-md/ · Custom commands (TOML, `{{args}}`, `@{}`, `!{}`): https://geminicli.com/docs/cli/custom-commands/ · Skills: https://geminicli.com/docs/cli/skills/                                                                                                                                                                                                                                                                                                                           |
| OpenCode                       | `AGENTS.md`: https://opencode.ai/docs/rules/ · Commands (`$ARGUMENTS`): https://opencode.ai/docs/commands/ · Skills: https://opencode.ai/docs/skills/                                                                                                                                                                                                                                                                                                                                                                                                     |
| Windsurf (now "Devin Desktop") | Checked 2026-11-11. Rules (`.devin/rules`, legacy `.windsurf/rules`, `AGENTS.md`): https://docs.devin.ai/desktop/cascade/memories · Workflows (Cascade only, `.devin/workflows`, fallback `.windsurf/workflows`): https://docs.devin.ai/desktop/cascade/workflows · Skills (`.devin/skills`, `.agents/skills`, legacy `.windsurf/skills`, `~/.config/devin/skills`, `~/.agents/skills`): https://docs.devin.ai/desktop/cascade/skills                                                                                                                     |
| Devin                          | `AGENTS.md`: https://docs.devin.ai/onboard-devin/agents-md (Devin reads only that file) · Skills (checked 2026-11-11; `.agents/skills`, `.devin/skills`, `.windsurf/skills`, `~/.agents/skills`, `~/.config/devin/skills`, `~/.codeium/<channel>/skills`, `/skill-name`): https://docs.devin.ai/cli/extensibility/skills/overview · Other tools' folders it imports (`.claude/skills`, `.github/skills`, `~/.copilot/skills`, `.codex/skills`, `~/.codex/skills`; `read_config_from`): https://docs.devin.ai/cli/reference/configuration/read-config-from |
| GitHub Copilot                 | Repository instructions: https://docs.github.com/en/copilot/how-tos/configure-custom-instructions/add-repository-instructions · VS Code instructions: https://code.visualstudio.com/docs/copilot/customization/custom-instructions · Personal instructions (CLI): https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-custom-instructions · Skills: https://docs.github.com/en/copilot/how-tos/copilot-cli/customize-copilot/add-skills and https://code.visualstudio.com/docs/copilot/customization/agent-skills                |
| Kiro and Amazon Q              | Checked 2026-11-19. Skills: https://kiro.dev/docs/skills/ · Steering and `AGENTS.md`: https://kiro.dev/docs/steering/ · From Amazon Q (`.amazonq` still read by Kiro CLI): https://kiro.dev/docs/upgrade-guides/migrating-from-q/                                                                                                                                                                                                                                                                                                                         |
| Junie                          | Checked 2026-11-19. Skills: https://junie.jetbrains.com/docs/agent-skills.html                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| Augment                        | Checked 2026-11-19. Skills: https://docs.augmentcode.com/cli/skills · Rules: https://docs.augmentcode.com/cli/rules                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| Cline                          | Checked 2026-11-19. Skills: https://docs.cline.bot/features/skills · Rules and `AGENTS.md`: https://docs.cline.bot/features/cline-rules                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Continue                       | Checked 2026-11-19. Rules: https://docs.continue.dev/customize/deep-dives/rules · Skills folders: https://github.com/vercel-labs/skills/blob/main/docs/agents.md (no skills page in Continue's docs)                                                                                                                                                                                                                                                                                                                                                      |
| Aider                          | Checked 2026-11-19. Conventions and `read:`: https://aider.chat/docs/usage/conventions.html                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| Trae                           | Checked 2026-11-19 on Trae's own pages. Skills: https://docs.trae.ai/ide/skills · Rules: https://docs.trae.ai/ide/rules                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Zed                            | Checked 2026-11-19. Skills (`disable-model-invocation`): https://zed.dev/docs/ai/skills · Instructions: https://zed.dev/docs/ai/instructions                                                                                                                                                                                                                                                                                                                                                                                                              |
| Roo Code (archived)            | Checked 2026-11-19. Skills: https://roocodeinc.github.io/Roo-Code/features/skills · Repository archived on 2026-05-15: https://github.com/RooCodeInc/Roo-Code                                                                                                                                                                                                                                                                                                                                                                                             |
| Manual-only fields             | Checked 2026-11-19. Claude Code: https://code.claude.com/docs/en/skills · Cursor: https://cursor.com/docs/skills · Codex `agents/openai.yaml`: https://learn.chatgpt.com/docs/build-skills · OpenCode: https://opencode.ai/docs/skills/ · Devin `triggers`: https://docs.devin.ai/cli/extensibility/skills/overview · VS Code: https://code.visualstudio.com/docs/agent-customization/agent-skills                                                                                                                                                        |

## Not fully verified

- **Devin binary and config folder**: the CLI page does not name the executable (`devin` is assumed for detection in
  `doctor`) or its config folder; `~/.config/devin` is inferred from the global skills path.
- **Copilot links**: the page does not say that a link inside `.github/copilot-instructions.md` is followed; the file
  also states the rule in a sentence, and Copilot reads `AGENTS.md` itself.
- **Cursor and `AGENTS.md`**: Cursor reads `AGENTS.md` itself, so the always-applied rule only repeats a reference.
  It is kept because the rule file is what the standard asks for and costs one line.

- **Windsurf / Devin Desktop** prefers `.devin/{rules,workflows,skills}` and reads `.windsurf/*` as a fallback.
  agent-skills writes only the shared `.agents/skills` for it now; `--legacy-windsurf` still writes `.windsurf/*`.
  Workflow front matter is not specified in the docs; `description:` is used as before. **Not confirmed:** the
  executable name of Devin Desktop (`windsurf` and `devin-desktop` are looked for by `doctor`) and whether
  `~/.codeium/windsurf/global_workflows` is still read by a Devin Desktop that migrated (the workflows page names it
  as the global location).
- **Copilot `excludeAgent`** values changed (`cloud-agent` in current docs); agent-skills does not set it.
- **Gemini CLI skills outside the workspace**: Gemini restricts file tools to workspace directories. Skills linked at
  user scope are activated through `activate_skill`, which grants access to the skill folder; the inline `rules`
  format at user scope may not be able to open `~/.gemini/agent-skills/<name>/reference/*` without `--include-directories`.
- **Codex description length**: no documented limit; the manifest check enforces the Agent Skills maximum of 1,024.
- **Continue skills**: Continue's docs have no skills page; `.continue/skills` and `~/.continue/skills` come from the
  `skills` CLI table and Continue's CLI source. **Cline** and the `skills` CLI table disagree on `.agents/skills`
  (Cline's page does not name it), so Cline gets its own folder. **Kiro IDE and `.amazonq`**: the migration page
  covers the CLI only. **Junie** reads a project's `.agents/skills` only in a trusted project. **Trae** reads
  `.agents/skills` only when its setting is on; executable names of Trae, Kiro and Continue (`trae`, `kiro-cli`, `cn`)
  are assumed for detection in `doctor`.
