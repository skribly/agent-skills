---
name: handoff
description: Saves or restores working state in the STATE.md file of a task so another agent, or a fresh session after /clear, compaction or a usage limit, can continue without the transcript. Use for "/handoff", "$handoff", "save state", "hand this over to Codex/Claude", "I'm about to hit the limit", "resume", "continue from STATE.md", "where were we". Not for "saving settings to a config file".
license: MIT
compatibility: No scripts; needs only an agent that reads Agent Skills.
metadata:
  title: Handoff and resume
  category: workflow
  tags: state, resume, context, multi-agent
  version: 0.7.0
---

# Handoff

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

The next agent gets only STATE.md, the git working tree and the repo. Whatever is only in your head is lost.

## Save: `/handoff` or `/handoff save [id]`

1. Id: the argument, else the task whose STATE `branch` is the current branch, else a short slug of the branch name.
2. Overwrite `.skribly/tasks/<id>/STATE.md` (`owner/repo#7`: `owner-repo-7`; a task that already has `.tasks/<id>/` stays there) from [templates/STATE.md](templates/STATE.md). Whole file, at most ~30 lines plus user notes. Copy `## User notes` verbatim. A file that starts with `# Stan:` belongs to the Skribly Agent: keep its form, update `Etap:`, `Następny krok:` and its sections, and never touch `## Notatki od osoby (wiążące)`.
3. Write facts, not narrative:
   - `next`: one action concrete enough to run cold, e.g. "add a null check in src/cart.ts:88, then run `npm test -- cart`";
   - exact commands with results (pass, or fail with a one-line reason; "not run" if not run);
   - changed files with what and why; uncommitted work stated as such;
   - decisions with the reason and the rejected alternative; hypotheses labelled as hypotheses; dead ends you already ruled out.
4. If git does not ignore the folder yet, add `/.skribly/tasks/` to `.git/info/exclude` (never to the shared `.gitignore`).
5. Reply with one line: `Saved <path of STATE.md>. Resume with /handoff resume <id> ($handoff in Codex).`

STATE.md lives only in the task's folder, outside git. Never write a TODO, notes or roadmap file anywhere else in the working tree. When the task is done, delete the folder; a record worth keeping goes to `.docs/archive/<date>-<id>.md` (finished work leaves the TODO, see the plan's `rules.md`).

## Resume: `/handoff resume [id]`

1. Read STATE.md, then `git status --short`, `git log --oneline -5`, `git diff --stat`.
2. Compare with STATE (branch, changed files, last commit). Anything different: say what before acting.
3. Open only the files named in `next` and `Changed files`. Do not re-explore the repository.
4. Reply in at most 3 lines: where it stands, the next step, any blocker. Then continue, unless STATE says the user must approve something first.

## Hand off proactively

- a stage just finished and the context is long (big files read, long logs, many turns);
- before a long or risky operation;
- the user mentions limits, switching agents or ending the day.

Say: `Stage done, state saved. Cheaper to continue fresh: /clear, then /handoff resume <id>.`
