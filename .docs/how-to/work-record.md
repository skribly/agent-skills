# Show the work of your agents on the issue

The work record hook tells your Skribly Tracker what a session of Claude Code or Codex used and which checks it ran. The
issue of the branch then shows the tokens by model, the checks and the hash of the rules in force. No prompt, answer or
file is sent. The facts, the events and the limits are in
[agent tooling](../reference/agent-tooling.md#work-record); this page is the way to switch it on.

You need a Skribly Tracker with work records (0.6.0 or newer), Node 20 or newer, and a git repository.

## 1. One person adds the hook to the repository

```bash
cd ~/code/shop
agent-skills hooks install --work-record --paid subscription --dry-run   # what would change
agent-skills hooks install --work-record --paid subscription
```

Say how **your** agents are paid for: `--paid subscription` for a plan, `--paid api` for a bill per token. A subscription
is never shown as money. Commit `.agents/hooks/work-record.mjs`, `.claude/settings.json` and `.codex/hooks.json` so that
the others have the hook too. For them it stays silent until they choose it themselves.

## 2. Each person connects the Tracker and says yes

1. In the Tracker open your profile and make an API token with **Read and write**.
2. Put it in `~/.config/agent-skills/credentials.env`, never in the repository:

   ```bash
   SKRIBLY_TRACKER_URL=https://tracker.example.com
   SKRIBLY_TRACKER_TOKEN=…
   ```

3. Check the token: `agent-skills tasks check`.
4. In your clone run the command of step 1 with your own `--paid`. The choice is kept in your home folder, not in the
   repository.
5. Codex runs the hooks of a project only after you trust the project and approve them in `/hooks`.

## 3. Work on a branch that belongs to an issue

The hook finds the issue by the branch: exactly one task in `.skribly/tasks/` (or the older `.tasks/`) that came from
this Tracker must name the current branch in the front matter of its `STATE.md`, or in `meta.json` when that has none.
The `task` skill does that for you (`/task WEB-142`). By hand:

```markdown
---
title: Favourites are lost after signing out
branch: fix/WEB-142-favourites
---
```

`agent-skills hooks status --work-record` says which issue the current branch reports to, or that there is none.

## 4. Look at the result

Finish one turn of the agent, then open the issue in the Tracker and choose **Work record**. If it is empty:

| What `hooks status --work-record` says     | What to do                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------------------------- |
| `for you: off`                             | run the install command with your `--paid`                                          |
| no single task names the branch            | write the branch into the `STATE.md` of the task; two tasks with one branch stop it |
| no Skribly Tracker is set up for you       | set the address (`https`) and the token                                             |
| the last try did not arrive, `HTTP 401`    | the token is wrong or has expired; make a new one                                   |
| the last try did not arrive, `HTTP 403`    | the token is read-only, or you may not write to this issue                          |
| the last try did not arrive, `HTTP 409`    | the project reached its monthly limit for agents; a manager can raise it            |
| the last try did not arrive, another error | nothing; it is sent again                                                           |

The agent never waits for the hook and never sees an error of it. What did not arrive is kept and sent with the next
event of the session, or, when that session is over, when a new one starts in the same project.

It is sent only with the address and the token it was recorded under. After you change the token, a renewed one too, the
old entries stay on your computer, `hooks status --work-record` says how many sessions wait, and they are deleted after 30
days. New work is recorded with the new token at once.

## What the record does not say

- **Money.** The hook has no price table, so tokens of a paid API are counted as "without a known price", and a monthly
  limit in money does not count them. A limit in sessions does.
- **Codex checks and the tokens of its subagents**, because Codex does not report them in a way that is certain.
- **Questions you answered in the terminal.**
- **Work inside Skribly Agent.** The app reports itself, so the hook stays silent there.

## Switch it off

```bash
agent-skills hooks install --work-record --paid off    # only for you
agent-skills hooks uninstall --work-record             # for the repository
```
