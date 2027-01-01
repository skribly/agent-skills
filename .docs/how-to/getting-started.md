# Getting started

## Requirements

- **git** and **Node.js 20 or newer** (`node --version`). No npm packages are installed: the CLI and every skill script use only Node's standard library.
- At least one supported agent: Claude Code, Codex CLI, Cursor, Antigravity CLI, Gemini CLI, OpenCode, GitHub Copilot, Devin (CLI, or Devin Desktop, formerly Windsurf) or another agent of the [README's table](../../README.md#supported-agents).

## Install in 60 seconds

```bash
git clone https://github.com/skribly/agent-skills.git ~/agent-skills
cd ~/agent-skills
npm link                              # puts `agent-skills` on PATH (optional)
agent-skills install --target all     # every agent, user scope (symlinks)
agent-skills doctor                   # what was found and installed where
```

Without a clone: `npx github:skribly/agent-skills install --target all` (or `... init` in a project). npx fetches the
repository from GitHub, nothing comes from the npm registry, and the skills are copied instead of linked because npx
may clean its folder. As a plugin instead, see [Updates](#updates): pick one way per agent, or the agent sees every
skill twice.

Windows (PowerShell): the same commands with `$HOME\agent-skills`. Directory links are created as junctions,
which need no administrator rights. Without `npm link`, use `node cli/agent-skills.mjs ...` or `bin\agent-skills.cmd ...`.

## User scope or project scope?

|          | User scope (default)                        | Project scope                                               |
| -------- | ------------------------------------------- | ----------------------------------------------------------- |
| Command  | `agent-skills install --target all`         | `agent-skills install --target all --project ~/code/shop`   |
| Where    | `~/.claude/skills`, `~/.agents/skills`, ... | `<project>/.claude/skills`, `<project>/.agents/skills`, ... |
| How      | symlinks to this repository                 | copies                                                      |
| Updates  | `git pull` (instant) + `agent-skills sync`  | `agent-skills sync` after `git pull`                        |
| Good for | your own machine, all projects (the way)    | a project that must pin its own copy, per-project tweaks    |

For one project, `agent-skills init` (in the project folder, `--dry-run` first) does the project-scope install in
one step and fitted to it: the profile, only the skills that fit the stack ([the rule](writing-skills.md#stack-fit)),
for every agent you use, the `.tasks/` READMEs, and a docs index in `AGENTS.md`: a block between
`<!-- BEGIN:agent-skills-docs-index -->` and its END marker that names each detected framework with its installed
version and the docs of that version (the docs that ship in `node_modules` first), so agents stop writing against an
API from their training data. Only the block is ever rewritten; `--no-docs-index` skips it. A second run changes
nothing. `agent-skills project list` shows
what is installed and why; `project disable <skill>` and `project enable <skill>` change it.

You can mix them: for example, install everything at user scope and commit `task` and `commit` into a team project
so colleagues get them too. Choose explicitly with `--scope user|project`, `--link` or `--copy`.

## Per agent

| Agent           | Install                                                                               | Then try                                   |
| --------------- | ------------------------------------------------------------------------------------- | ------------------------------------------ |
| Claude Code     | `agent-skills install --target claude`                                                | `/task 123`, `/commit`, `/review`          |
| Codex CLI       | `agent-skills install --target codex`                                                 | `$task 123`, or pick from `/skills`        |
| Cursor          | `agent-skills install --target cursor` (older versions: `--format rules --project .`) | `/task 123` in Agent chat                  |
| Antigravity CLI | `agent-skills install --target antigravity`                                           | `/task 123`                                |
| Gemini CLI      | `agent-skills install --target gemini`                                                | `/task 123`                                |
| OpenCode        | `agent-skills install --target opencode`                                              | `/task 123`                                |
| GitHub Copilot  | `agent-skills install --target copilot`                                               | `/task 123` in VS Code chat or Copilot CLI |
| Devin           | `agent-skills install --target devin` (`--target windsurf` is an alias)               | `/task 123`                                |

Restart the agent (or open a new chat) after installing so it re-reads its skills folder. Exact folders and file
formats per agent, with sources: [adapters.md](../reference/adapters.md).

## Choosing skills

Install a subset with `--skills`, for example only the daily workflow:

```bash
agent-skills install --target claude,codex --skills task,commit,handoff,review,test-loop,token-saver
```

See [skills.md](../reference/skills.md) for what each skill does and when to use it. `agent-skills list` prints the catalog.

## Recommended setup

```bash
agent-skills config attribution off      # Claude Code: no Co-Authored-By trailer or PR footer
cd ~/code/shop && agent-skills hooks install   # per repository: strip AI trailers from any tool
```

Trackers (Redmine, Jira, GitHub, GitLab, Linear, Skribly Tracker): [trackers.md](trackers.md). Commit hook details: [commit-hook.md](commit-hook.md).

## Development checks

```bash
npm run typecheck   # node --check on every tracked JavaScript file
npm run lint        # oxlint, warnings as errors
npm run test:e2e    # the packed library, and install, doctor and uninstall in a sandbox
npm run check       # every gate: typecheck, lint, manifest, evals, unit tests, headers, format, links, rules, drift
```

The source is plain JavaScript, so `typecheck` is `node --check` (`.tools/check-syntax.mjs`) and `test:e2e` drives
the CLI. Prettier and oxlint are the only dev dependencies (ADR 0003).

## Updates

```bash
agent-skills update --dry-run          # newest release tag of the repository you cloned, and what would happen
agent-skills update                    # fast-forward the clone to it, then re-run sync for every install
agent-skills update --channel beta     # also vX.Y.Z-beta.N tags
```

`update` lists the tags with `git ls-remote` (no token for a public repository), so it follows the repository the
clone came from; `--remote <url>` asks another one, such as a fork. It never touches a checkout with local changes
(commit or stash them first) and stops when the branch has commits the tag does not. A copy that npx unpacked is not
changed in place: `update` prints the command to run, such as `npx -y github:skribly/agent-skills#v0.7.0 sync`. A copy
that Homebrew or Scoop installed gets `brew upgrade agent-skills` or `scoop update agent-skills`, then
`agent-skills sync`; a pre-release (`--channel beta`) and another repository (`--remote`) come through npx there too.

The plugins read the same `skills/` folder and carry the release version, so they move when a release is tagged:

| Agent       | Install                                                                                                | Update                                                |
| ----------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------- |
| Claude Code | `claude plugin marketplace add skribly/agent-skills` then `claude plugin install agent-skills@skribly` | `claude plugin update agent-skills@skribly`           |
| Codex       | `codex plugin marketplace add skribly/agent-skills`, then install it from the Plugins directory        | `codex plugin marketplace upgrade skribly`            |
| Gemini CLI  | `gemini extensions install https://github.com/skribly/agent-skills --auto-update`                      | automatic, or `gemini extensions update agent-skills` |

Manifest formats: [Claude Code plugins](https://code.claude.com/docs/en/plugins-reference) and
[marketplaces](https://code.claude.com/docs/en/plugins/marketplace-reference),
[Codex plugins](https://developers.openai.com/codex/plugins/build),
[Gemini CLI extensions](https://geminicli.com/docs/extensions/reference/). The files are generated by
`npm run manifest` and checked by `manifest --check`.

## Keep your own changes to a skill

A copied skill (project scope, or `--copy`) is yours to edit. `sync` never overwrites a copy you changed, so without
`--merge` it stays at its old version:

```bash
agent-skills diff                      # the skills you changed
agent-skills diff task                 # your changes, and what is new in this version
agent-skills sync --merge --dry-run    # what would happen
agent-skills sync --merge              # the new version, with your changes kept (also: update --merge)
```

- The two are joined file by file the way git joins two branches. Where both changed the same place, the whole skill
  stays as it was, and the line names the file and your line. Take the new text there and run it again, or write what you
  want and add `--mine`, which keeps your text at such places (`--skills a,b` limits it to some skills). The exit code
  is 1 while a skill waits for you.
- For this the installer keeps each copied version as it was written, in `~/.config/agent-skills/bases/`, until the last
  install of that version is gone. A copy made by an older agent-skills is found in the git history of your clone when
  the history has its commit; otherwise it is left alone, and `diff` compares it with the new version.
- A skill from another source is updated by its own command: `agent-skills install <source> --target <agents> --merge`.
- A linked skill has no copy of its own: edit the clone, and git keeps your changes. Rule files (`--format rules`) are
  generated and not joined.
- In a project, `skills-lock.json` then holds the hash of the joined copy.

## Update and remove

```bash
agent-skills update                                    # newest release, then sync (see Updates)
cd ~/agent-skills && git pull && agent-skills sync     # or follow main between releases
agent-skills uninstall --target all                    # user scope
agent-skills uninstall --target all --project ~/code/shop
agent-skills project disable wcag-audit --project ~/code/shop   # one skill, and init leaves it out from then on
```

Every command that writes takes `--dry-run`. `agent-skills doctor` names each problem with its fix.

`uninstall` removes only what agent-skills installed, keeps files you edited (unless `--force`) and deletes the
folders it leaves empty. The record lives in `~/.config/agent-skills/installs.json`.

## Skribly Agent

The desktop app [Skribly Agent](https://github.com/skribly/agent) clones this repository,
shows the catalog from `skills.json`, installs skills per project through this CLI (with a plain copy as fallback) and
can ask an agent to adapt the installed skills and `.tasks/workflow.md` to the project's conventions. No separate Node
installation is needed there: the app runs the CLI with its own runtime.

Next: [skills.md](../reference/skills.md) · [faq.md](../reference/faq.md)
