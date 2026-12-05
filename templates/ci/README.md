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

The runner needs only Node, git and the agent CLI, so a timer on a server can run the same phases: export the same
variables (the issue from `ISSUE_NUMBER`, `ISSUE_TITLE`, `ISSUE_BODY`, or the GitLab API), then
`node .agent-ci/run-agent.mjs plan && node .agent-ci/run-agent.mjs code && node .agent-ci/run-agent.mjs review && node .agent-ci/run-agent.mjs pr`
in a fresh clone.
