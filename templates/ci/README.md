# A coding agent in CI, started by an issue label

A template job that runs a coding agent on one issue in three phases and ends with a **draft** pull request (GitHub)
or merge request (GitLab). It never merges: a person reviews the draft and merges it.

| Phase    | What happens                                                                                   | Writes                         |
| -------- | ---------------------------------------------------------------------------------------------- | ------------------------------ |
| `plan`   | reads the issue, checks the label, asks the agent for a plan; no file changes                  | `.agent-ci/out/plan.md`        |
| `code`   | creates `agent/issue-<number>`, the agent implements the plan, one commit, push (never forced) | the branch                     |
| `review` | the agent reviews the diff against the base branch; no file changes                            | `.agent-ci/out/review.md`      |
| `pr`     | opens the draft with the plan and the review in its description                                | the draft pull / merge request |

## Files

- `run-agent.mjs`: the runner, zero dependencies. Copy it to `.agent-ci/run-agent.mjs` in your repository.
- `github/agent-on-label.yml`: copy to `.github/workflows/agent-on-label.yml`.
- `gitlab/agent-on-label.yml`: include it from `.gitlab-ci.yml` (`include: local: .gitlab/agent-on-label.yml`) or
  copy its jobs.

## Setup

1. Pick the agent with `AGENT_CLI`: `claude` (installs `@anthropic-ai/claude-code`), `codex` (set `AGENT_PACKAGE` to
   `@openai/codex`) or `custom` with `AGENT_COMMAND`, a JSON array such as `["my-agent", "--prompt", "{prompt}"]`.
   `AGENT_ARGS` (a JSON array) adds arguments, for example the tools Claude Code may run in the `code` phase:
   `["--allowedTools", "Bash(npm test:*)"]`.
2. Put the secrets only in the CI secret store, never in the YAML or the repository:
   - GitHub: repository secrets `ANTHROPIC_API_KEY` or `OPENAI_API_KEY`; the job uses its own `github.token` for the
     draft pull request. Settings, Actions, General: allow GitHub Actions to create pull requests.
   - GitLab: masked and protected CI/CD variables `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` and `GITLAB_TOKEN` (a
     project access token with `api` and `write_repository`, role Developer).
3. The label (`AGENT_LABEL`, default `agent`):
   - GitHub: the workflow starts when the label is added to an issue. Only people with triage access can add labels.
   - GitLab: CI does not start on issue events by itself. Create a pipeline trigger token, then a project webhook for
     issue events pointing at
     `<GitLab URL>/api/v4/projects/<id>/ref/<default branch>/trigger/pipeline?token=<trigger token>`; GitLab passes
     the event as `TRIGGER_PAYLOAD` and the runner continues only when the label was just added.
     A manual run works too: Build, Pipelines, Run pipeline with the variable `ISSUE_NUMBER`.
4. The budget, as variables: `AGENT_MAX_TURNS` (default 30, Claude Code), `AGENT_MAX_MINUTES` per agent run (default
   20) and `AGENT_MAX_FILES` changed files (default 30; above it nothing is committed). Each job also has a timeout.
   Set a spending limit for the API key in the vendor's console: CI runs cost money per token.

## Safety

- The issue title and body reach the runner as environment variables and the agent as data inside the prompt; they are
  never put into a `run:` or `script:` line, so a crafted issue cannot run shell commands in CI.
- `plan` and `review` run the agent read-only (`--permission-mode plan`, `codex exec --sandbox read-only`); only
  `code` may edit files, and only the runner commits and pushes, to its own `agent/issue-<number>` branch.
- Nothing merges. The draft states that a person reviews and merges it.
- Pin the actions to a commit SHA if your organisation requires it.

## On your own server instead of CI minutes

The runner needs only Node, git, `gh` and the agent CLI, so a timer on your own server can run the same phases with no
CI minutes. `server/` holds the parts:

| File                          | What it is                                                                                                  |
| ----------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `server/Dockerfile`           | a small container: Node, git, `gh` and the agent CLI (`--build-arg AGENT_PACKAGE=...`), run as user `node`  |
| `server/poll-issues.mjs`      | asks GitHub for open issues with the label, then per issue: a fresh clone, the phases, a draft pull request |
| `server/agent-ci.service`     | a systemd user service that runs the container once, with memory, CPU and process limits                    |
| `server/agent-ci.timer`       | starts the service every 15 minutes                                                                         |
| `server/agent-ci.env.example` | the settings and the names of the two secrets, one file per repository                                      |

1. Build the image from this folder: `docker build -f server/Dockerfile -t agent-ci:latest .` (add
   `--build-arg AGENT_PACKAGE=@openai/codex` and set `AGENT_CLI=codex` for Codex).
2. Copy `server/agent-ci.env.example` to `~/.config/agent-ci/<repository>.env`, fill `AGENT_REPO`, `GH_TOKEN` (a
   fine-grained token for that repository only: Contents and Pull requests read and write, Issues read and write) and
   the agent's API key, then `chmod 600` it. The secrets live only in that file.
3. Try it without changing anything: `docker run --rm --env-file ~/.config/agent-ci/<repository>.env agent-ci:latest
   --dry-run` lists the issues it would take.
4. Copy the two unit files to `~/.config/systemd/user/`, replace `REPOSITORY` with the name of the env file, and run
   `systemctl --user enable --now agent-ci.timer` (`loginctl enable-linger` once, so it runs without a login). The
   user needs access to Docker.

Each run takes at most `AGENT_MAX_ISSUES` issues (default 1), oldest first. Before the phases start, the label
`AGENT_LABEL` is swapped for `AGENT_DONE_LABEL` (default `agent-ran`), so an issue runs once even when a phase
fails; add the label again for a new run. The token reaches git as a header, never in a URL, and nothing is merged.
The agent's API key costs money per token: set a spending limit in the vendor's console before the timer runs.
