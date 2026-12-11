# First run in a project: create .tasks/workflow.md

Once per project, before anything else. Goal: conventions that match how this team already works.

1. `node scripts/tasks.mjs detect` prints, cheaply:
   - current branch, remote host and a tracker guess;
   - recent branches and the base each one forked from;
   - recent commit subjects, with `*` on the user's own commits;
   - package/composer/make scripts (lint, test, typecheck, build, dev);
   - URL-like values from `.env.example` / `.env` (keys only for anything else).

   `node scripts/tasks.mjs detect --json` prints the same facts as one JSON object (no author e-mail addresses), for tools that read them.
2. Fill [templates/workflow.md](../templates/workflow.md). Start from `.skribly/project.json` when it exists (commands, `conventions.defaultBranch`, commit style and language) and only fill the gaps from step 1:
   - branch and commit patterns: derive from the user's own (`*`) examples; when authors differ, follow the user. Put one real example next to each pattern;
   - base branch: the most common fork point. It is a guess, so ask;
   - checks: only cheap commands (lint, types, affected tests). Build only if the project's AGENTS.md demands it;
   - tracker: from the remote host or the id format the user gave; `none` if there is none;
   - estimate scope: the part of the system the user owns here (e.g. "frontend").
3. Show the filled file and ask "Anything to change?". After confirmation write `.tasks/workflow.md`.
   `tasks fetch` already keeps `.tasks/` out of git via `.git/info/exclude`; if you created `.tasks/` by hand, add `/.tasks/` there (never to the shared `.gitignore`).

Tracker credentials are not part of this file. If `tasks fetch` reports missing credentials, tell the user which variables to put in `~/.config/agent-skills/credentials.env`:

| Tracker | Variables |
|---|---|
| Redmine | `REDMINE_URL`, `REDMINE_API_KEY` |
| Jira Cloud | `JIRA_URL`, `JIRA_EMAIL`, `JIRA_API_TOKEN` |
| Jira Server/DC | `JIRA_URL`, `JIRA_PAT` |
| GitHub | `GITHUB_TOKEN` (or a logged-in `gh` CLI); `GITHUB_API_URL` for Enterprise |
| GitLab | `GITLAB_TOKEN`, `GITLAB_URL` (default https://gitlab.com) |
| Linear | `LINEAR_API_KEY` |
| Skribly Tracker | `SKRIBLY_TRACKER_URL`, `SKRIBLY_TRACKER_TOKEN` |

Never ask the user to paste a token into the chat, and never write one into the repository.
