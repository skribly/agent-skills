# Trackers

The `task` skill fetches issues with a script (`skills/task/scripts/tasks.mjs`, also `agent-skills tasks`), so
the model spends no tokens on HTTP, pagination or re-reading. The first fetch writes `.tasks/<id>/TASK.md`; later
fetches print only what changed (new comments, status, description changed, new attachments).

## Credentials

Put them in environment variables or in `~/.config/agent-skills/credentials.env`
(Windows: `%USERPROFILE%\.config\agent-skills\credentials.env`). Start from
[`templates/credentials.env.example`](../../templates/credentials.env.example). Environment variables win over the file.

```bash
mkdir -p ~/.config/agent-skills
cp templates/credentials.env.example ~/.config/agent-skills/credentials.env
chmod 600 ~/.config/agent-skills/credentials.env     # doctor warns if others can read it
agent-skills tasks check                             # who am I, per configured tracker
```

Never put tokens in a repository, in `.tasks/` or in a chat. Override the file location with `AGENT_SKILLS_CREDENTIALS`.

## Redmine

```env
REDMINE_URL=https://redmine.example.com
REDMINE_API_KEY=...        # My account -> API access key (REST API must be enabled by the admin)
```

Ids: `123`, `#123`, `https://redmine.example.com/issues/123`. Comments are journal notes; attachments come with
the issue. "My open tasks": `assigned_to_id=me&status_id=open`.

## Jira Cloud

```env
JIRA_URL=https://your-team.atlassian.net
JIRA_EMAIL=you@example.com
JIRA_API_TOKEN=...         # id.atlassian.com -> Security -> API tokens
```

## Jira Server / Data Center

```env
JIRA_URL=https://jira.example.com
JIRA_PAT=...               # Profile -> Personal Access Tokens
```

Ids: `ABC-123` or a `/browse/ABC-123` URL. The client uses REST API v2 (wiki markup is converted to Markdown),
pages through all comments and tries the newer `search/jql` endpoint before the classic search for `tasks list`.

## GitHub

```env
GITHUB_TOKEN=...           # fine-grained token: Issues read (write only to post comments)
GITHUB_API_URL=https://github.example.com/api/v3   # GitHub Enterprise Server only
```

No token? A logged-in GitHub CLI (`gh auth login`) is used automatically, and public issues work anonymously
(60 requests per hour). Ids: `7` (repository of the `origin` remote), `owner/repo#7`, or an issue URL.

## GitLab

```env
GITLAB_TOKEN=...           # personal access token: read_api (api to post comments)
GITLAB_URL=https://gitlab.example.com   # default https://gitlab.com
```

Ids: `7` (project of the `origin` remote), `group/sub/project#7`, or a `/-/issues/7` URL. System notes are skipped.

## Linear

```env
LINEAR_API_KEY=lin_api_...  # Settings -> Security & access -> Personal API keys
```

Ids: `ENG-12` or a `linear.app/.../issue/ENG-12/...` URL.

## Skribly Tracker

```env
SKRIBLY_TRACKER_URL=http://localhost:8100   # base URL of the instance
SKRIBLY_TRACKER_TOKEN=...                   # Profile -> API tokens (sent as a Bearer token)
```

Ids: `ABC-12` or an `/issues/ABC-12` URL on the `SKRIBLY_TRACKER_URL` host. The client uses REST API v1 (`/api/v1`);
descriptions and comments are Markdown already. Attachments are downloaded with the same token.
"My open tasks": `assignee=me&status=open&sort=-updated`.

## Which tracker does `123` mean?

In order: `--tracker`, the `Tracker:` line in `.tasks/workflow.md`, `AGENT_SKILLS_TRACKER`, then whichever tracker is
configured (a configured Redmine wins for plain numbers; GitHub or GitLab when the `origin` remote points there).
`ABC-12` is Jira, Linear or Skribly Tracker: `--tracker`, `Tracker:` or `AGENT_SKILLS_TRACKER` decide, otherwise the
only configured one is used; if more than one is configured you are asked to choose. A task fetched once remembers its tracker.

## Commands

```bash
agent-skills tasks fetch 123                 # TASK.md; on re-fetch only the changes
agent-skills tasks attachments 123 [name]    # images by default, --all for every file, into .tasks/123/att/
agent-skills tasks list                      # my open issues in every configured tracker (--json)
agent-skills tasks list --local              # tasks in .tasks/ with status, branch, next step (no network)
agent-skills tasks comment-draft 123         # create or show .tasks/123/COMMENT.md
agent-skills tasks comment-draft 123 --post          # preview only
agent-skills tasks comment-draft 123 --post --yes    # publish (the skill does this only after your explicit OK)
agent-skills tasks detect                    # git facts used to write .tasks/workflow.md
agent-skills tasks check                     # configuration and token test
```

## Safety

- Read-only by default; writing needs `--post --yes`, and the same text is never posted twice.
- Tokens are sent only to the tracker's own host. Redirects to another host (for example a CDN serving an attachment)
  are followed without credentials.
- TLS errors behind a corporate proxy: point `NODE_EXTRA_CA_CERTS` at the proxy's CA certificate (PEM).
- `.tasks/` is added to `.git/info/exclude`, so fetched tickets never land in a commit and the team's `.gitignore`
  stays untouched.
