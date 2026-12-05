# FAQ and troubleshooting

## The agent does not see the skills

- Run `agent-skills doctor`: it shows which agents were detected and where skills are installed.
- Restart the agent or start a new chat; most agents scan skill folders at startup.
- Check the location for your agent in [adapters.md](adapters.md). Older agent versions may need `--format rules`
  (Cursor `.mdc`, Copilot instructions, inline Gemini/OpenCode commands; Windsurf rules only with `--legacy-windsurf`).
- Codex lists a skill twice: old copies in the deprecated `~/.codex/skills`; `doctor` warns about them, remove them.
- Cursor, OpenCode or Copilot list a skill twice in a project: they also read `.claude/skills`. Install all of them at
  user scope (the default) and keep no skill copy in the repository; `agent-skills agent-files --prune` removes the
  copies an older version wrote.

## An agent ignores the repository's instructions

Every Skribly repository keeps its instructions in one `AGENTS.md`; Claude Code and Copilot get a generated pointer
(`CLAUDE.md`, `.github/copilot-instructions.md`), Gemini CLI one on request (`--agents gemini`), and Codex, Cursor,
OpenCode and Devin read `AGENTS.md` themselves. Run `agent-skills doctor` in the repository to see which agent is not
configured, then `agent-skills agent-files` to generate what is missing (`--check` only reports; it also fails on
items an older version left behind, which `--prune` removes). A hand-written `CLAUDE.md` or `GEMINI.md` is kept and
reported:
move its content into `AGENTS.md`, delete it and run the command, or use `--force` (the old file is saved as
`<path>.bak-agent-skills`). Details: [agent-files.md](agent-files.md).

## `agent-skills: command not found`

Run `npm link` in the repository, or call `node ~/agent-skills/cli/agent-skills.mjs`, or link
`bin/agent-skills` into a folder on PATH (`ln -s ~/agent-skills/bin/agent-skills ~/.local/bin/`). On Windows use
`bin\agent-skills.cmd`.

## Install says "exists and was not installed by agent-skills"

A file or folder with the same name was already there, so it was left alone. Compare it, then rerun with `--force`;
the old one is moved to `<path>.bak-agent-skills`.

## I edited an installed copy and `sync` or `uninstall` skips it

On purpose: hand-edited copies are never overwritten or deleted. Keep your edit (and stop syncing that project), or
use `--force` to replace or remove it.

## Symlinks on Windows

User-scope installs create directory junctions, which need no administrator rights or developer mode. If a junction
cannot be created (for example on some network drives), install with `--copy` and run `agent-skills sync` after updates.

## WSL and Windows at the same time

Each environment has its own home directory and agents. Install in both, from one clone if you like (for example the
Windows clone at `/mnt/c/Users/<you>/agent-skills`), with `agent-skills install` run inside each environment.

## Tracker problems

- `access denied (HTTP 401/403)`: wrong or expired token, or missing scope; `agent-skills tasks check` tests every tracker.
- `cannot resolve` / `no connection`: VPN or URL. `TLS problem`: set `NODE_EXTRA_CA_CERTS` to your company CA (PEM).
- `ENG-12 could be Jira or Linear` (or Skribly Tracker): add `Tracker: jira` (or `linear`, `skribly`) to `.tasks/workflow.md`,
  set `AGENT_SKILLS_TRACKER`, or pass `--tracker`.
- GitHub without a token: public issues work (60 requests per hour); private ones need `GITHUB_TOKEN` or `gh auth login`.

## PageSpeed Insights says HTTP 429

The keyless quota is shared and often exhausted. Create an API key (Google Cloud console, PageSpeed Insights API) and
set `PSI_API_KEY`, or measure locally with `--local` (needs Chrome).

## Playwright or axe-core is missing

`browser-check`, `wcag-audit` and `e2e-tests` look for Playwright in the project, then globally. Install it only if you
want it: `npm i -D playwright axe-core && npx playwright install chromium`. Without it the skills fall back to manual
checklists and tell you so.

## The commit-msg hook did not run

- `agent-skills hooks status` in that repository. Hooks are per repository.
- husky, lefthook and similar tools set `core.hooksPath`; add the printed line to their `commit-msg` hook.
- `node` must be on PATH for git (GUI clients sometimes have a minimal PATH).

## Does it send my code anywhere?

No. The CLI talks only to your tracker (when you fetch or explicitly post), to OSV.dev or PageSpeed Insights when you
run those audits, and to package registries through your own package manager. Nothing is collected or uploaded otherwise.

## How do I use it in a team?

Each person installs the skills once at user scope (`agent-skills install --target all`, links that follow `git pull`),
so everyone gets the same skills from the same checkout of agent-skills; a repository keeps no copy. To pin a project
to a selection anyway, run `agent-skills agent-files --skills a,b` and commit the folders and the lock. `.tasks/` stays personal (it is excluded locally through `.git/info/exclude`); put shared conventions
(base branch, commit pattern, check commands) in AGENTS.md, and each developer's `.tasks/workflow.md` will be
proposed from them. Each developer installs the commit hook in their clone.
