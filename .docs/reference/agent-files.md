# Agent files: one AGENTS.md, every agent

A repository keeps its instructions for coding agents in one file, `AGENTS.md`. Agents that read it themselves need
nothing else. The ones that do not need a small pointer file, and that file is **generated**, never written by hand:

```bash
cd ~/code/transit-board   # a repository with an AGENTS.md
agent-skills agent-files            # write what is missing or out of date
agent-skills agent-files --check    # write nothing, exit 1 when a generated file is missing, differs or is extra
agent-skills agent-files --prune    # remove what an older version generated and nothing wants any more
agent-skills doctor                 # each agent: configured or not for this repository
```

The pointers contain no instructions, so editing `AGENTS.md` never needs a re-run.

**Skills are not part of a repository.** They are installed once per person, in user scope, as links that follow
`git pull`:

```bash
agent-skills install --target claude,codex,cursor,copilot   # after the clone and npm link of the README
ls ~/.claude/skills ~/.agents/skills        # check it
```

`agent-files` copies skills into a project only when `--skills` names some (see Options).

## What it writes

By default two files at most, for the eight common agents (Claude Code, Codex, Cursor, Antigravity CLI, Gemini CLI,
OpenCode, Copilot and Devin). `--agents` adds the pointer of an agent that needs one, on request:

| File                              | For                     | Contents                                                                          | When                               |
| --------------------------------- | ----------------------- | --------------------------------------------------------------------------------- | ---------------------------------- |
| `CLAUDE.md`                       | Claude Code             | exactly the one line `@AGENTS.md`, no marker                                      | always                             |
| `.github/copilot-instructions.md` | GitHub Copilot          | marker comment and a link to `../AGENTS.md`                                       | always                             |
| `GEMINI.md`                       | Gemini CLI              | marker comment, then `@./AGENTS.md`                                               | only with `--agents gemini`        |
| `.amazonq/rules/agents.md`        | the Amazon Q IDE plugin | marker comment and a link to `../../AGENTS.md`                                    | only with `--agents amazonq`       |
| `.continue/rules/agents.md`       | Continue                | a rule with `alwaysApply: true`, a marker comment and a link to `../../AGENTS.md` | only with `--agents continue`      |
| `.aider.conf.yml`                 | Aider                   | marker comment, then `read: AGENTS.md`                                            | only with `--agents aider`         |
| `.trae/rules/agents.md`           | Trae                    | marker comment and a link to `../../AGENTS.md`                                    | only with `--agents trae`          |
| `.claude/skills/<name>/`          | Claude Code             | the skills, copied                                                                | only with `--skills`               |
| `.agents/skills/<name>/`          | the other six           | the same skills, once for all                                                     | only with `--skills`               |
| `.skribly/agent-files.json`       | the command             | what was chosen and generated (see below)                                         | only when something needs a record |

Codex, Cursor, Antigravity CLI, OpenCode and Devin read `AGENTS.md` themselves, and so do Kiro, Junie, Augment, Cline
and Zed, so they get no pointer. The Cursor rule `.cursor/rules/agents.mdc` and an empty `.mcp.json` are not written
any more: Cursor documents reading `AGENTS.md` from the project root and its subfolders (checked 2026-11-11), and an
empty server list configures nothing. Copilot keeps its pointer: its page says agent instructions are "currently not supported by all Copilot features"
(2026-11-11). Every location comes from the adapter table (`INSTRUCTION_FILES` and `planTarget` in
`cli/lib/adapters.mjs`) with the vendor page it was checked against; the table and sources are in
[adapters.md](adapters.md#project-instruction-files-agent-skills-agent-files).

## The generated marker and the lock

The Copilot pointer and `GEMINI.md` start with `<!-- Generated from AGENTS.md by agent-skills agent-files. ... -->`,
in the comment form their format allows.

`CLAUDE.md` carries no marker: the Skribly standard keeps it as exactly the line `@AGENTS.md` and a final newline, and
`check-standard` enforces that. Because its content is fixed, `--check` compares it directly and no lock is needed for
it. Skill folders must stay byte-for-byte copies, so they carry no marker either: `.skribly/agent-files.json` records
a flag per skill folder, the skill selection (`--skills`) and the agent choice (`--agents`). The lock is written only
when one of these needs recording; a repository with only `CLAUDE.md` and the Copilot pointer has none.

- A `CLAUDE.md` that already holds exactly `@AGENTS.md` is taken over without `--force`, since it is what would be
  written.
- A `CLAUDE.md` written by an older version (the marker comment, then `@AGENTS.md`) is regenerated without `--force`.
- A `CLAUDE.md` with any other content is hand-written: it is kept and reported with `!`, `--check` reports it as
  differing, and `--force` replaces it (backup first).

## Older output: extra items and `--prune`

Older versions wrote more: every skill folder, `GEMINI.md`, the Cursor rule, an empty `.mcp.json` and the lock. An item
the plan no longer wants is **extra** when the old lock records it, or when it is a pointer file that carries the
generated marker. A plain run reports extra items with `!` and removes nothing. `--check` reports them with `x` and
exits 1, so a repository fails the check until it is pruned.

`--prune` removes exactly those items, then the lock (and an empty `.skribly/` folder), and runs the normal
generation for the rest. It removes:

- the skill folders the lock records (an older lock that says `skills: "all"` is read as no selection);
- `GEMINI.md` and `.cursor/rules/agents.mdc` when they carry the generated marker;
- `.mcp.json` when it is still the generated empty list (or the recorded content).

It never removes a hand-written file: an unrecorded skill folder, a `GEMINI.md` without the marker, a `.mcp.json` with
servers (reported with `!` and kept). It follows the containment rules below exactly as writing does. `--dry-run`
shows what would go.

## Safe by default

- **Twice is the same.** The second run changes nothing and prints `0 change(s)`. Line endings do not matter: a
  checkout with CRLF counts as unchanged.
- **Hand-written files are kept.** A pointer file with no marker, a `CLAUDE.md` with other content, or a skill folder
  that is not recorded in the lock is reported with `!` and left alone; the command then exits 1. Move its content into
  `AGENTS.md` and delete it, or use `--force`: the old file is saved as `<path>.bak-agent-skills` first. A generated
  file with a marker that was edited is simply regenerated.
- **A symlink `CLAUDE.md` -> `AGENTS.md`** (or the same for `GEMINI.md`) counts as configured and is left as it is.
  Other symlinks are refused with `#` (see Safety); hand-written files are kept with `!`.
- **Your own skills are never touched.** Only folders named like an agent-skills skill are managed; a repository's
  own `.claude/skills/deploy` stays as it is.
- **`--check`** writes nothing. It exits 1 when a generated file is missing, differs from what would be generated,
  exists without being generated, or is extra.
- **`--dry-run`** shows the changes without writing.

## Safety

The command only ever changes files inside the repository it runs in. Before it writes, copies, renames (the
`--force` backup) or removes (`--prune`) anything, and before it reads or writes the lock, it takes the real path of
the repository root once and walks the target path from there, one segment at a time. An item is **refused** when:

- a folder on the way is a symbolic link (a junction on Windows counts too) that resolves outside the real root, for
  example `.github`, `.claude` or `.agents` pointing to another folder; a link that stays inside the repository, such
  as `.claude/skills -> ../.agents/skills`, is followed and works as before;
- the target itself is a symbolic link, for example a skill folder that is a link (the `CLAUDE.md` import link to
  `AGENTS.md` is the one exception);
- the resolved real path is not inside the real root;
- the relative path is absolute, contains `..` or contains a backslash.

A refused item is reported with `#` and the reason, nothing is changed for it, the other items are still processed
and the command exits 1. `--check` and `--dry-run` report it the same way and never touch the file system.

The lock file `.skribly/agent-files.json` is never proof of ownership. An entry whose path fails the same test is
ignored, reported with `#` and left out when the lock is rewritten; nothing is removed because of it, `--prune`
included. A `.skribly` folder that is itself a link means the lock is neither read nor written. One exception keeps its
behaviour: a `CLAUDE.md` that is a symlink to `AGENTS.md` still counts as configured; the rule is about folders on the
way and about targets outside the root. If you keep a skills folder as a deliberate link (for example
`.claude/skills` -> `../.agents/skills`), the command refuses to write through it: replace the link with a real folder
or leave those items out of the run.

## Options

| Option                  | Meaning                                                                                                                                                                                       |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `--project <dir>`       | the repository (default: the current directory); it must contain `AGENTS.md`                                                                                                                  |
| `--check`               | verify only; extra items fail it                                                                                                                                                              |
| `--prune`               | remove what an older version generated and the plan no longer wants, then the lock                                                                                                            |
| `--force`               | replace files that were not generated by agent-skills (backup first)                                                                                                                          |
| `--dry-run`             | show what would change                                                                                                                                                                        |
| `--skills a,b` or `all` | also copy these skills into the project; the choice is remembered in the lock, `none` resets it (default: the remembered choice, else none). Narrowing leaves folders already copied as extra |
| `--agents gemini`       | also write the pointer of an agent that needs one on request (`gemini`, `amazonq`, `continue`, `aider`, `trae`, comma separated); remembered in the lock, `none` resets it                    |
| `--json`                | machine-readable report: `changed`, `kept`, `failed`, `refused`, `removed`, `extra` (the last two count toward the exit code) and each path with its state                                    |

Paths are printed and recorded with forward slashes on every system, so output and lock are the same on Windows.

## doctor

`agent-skills doctor` lists each of the eight common agents for the current directory as `configured` or
`not configured` with the reason (`AGENTS.md missing`, `CLAUDE.md missing`, `GEMINI.md not generated (agent-skills
agent-files --agents gemini)`). `doctor --json` carries the same in `agentFiles.agents`. It reports; the exit gate for CI is
`agent-skills agent-files --check`.

## Duplicate skill listing

With `--skills`, the same skills are written to `.claude/skills/` and `.agents/skills/`. Cursor and VS Code Copilot
also read the Claude folder, so in those tools a skill can be listed twice (both copies are identical). That is one more
reason to install once per person instead.

## Not covered yet

The generated files do not include the guard hook of each agent (later work, agent-skills M1) or the seven subagent
roles of `.claude/agents/`, which `sync-tools` copies from core.
