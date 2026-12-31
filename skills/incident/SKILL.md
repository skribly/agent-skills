---
name: incident
description: Leads through an outage or a bad release - how bad it is, stop the damage first (roll back, switch off, add capacity), one written timeline, updates people understand, and afterwards a blameless postmortem with causes and tasks that get done. Lists what was released before it began. Never touches production without a yes. Use for "/incident", "$incident", "production is down", "the site is broken after the deploy", "should we roll back", "write the postmortem", "users report errors right now". Not for a bug with nobody waiting (debug).
license: MIT
compatibility: Requires Node.js 20+; git for the list of recent changes.
metadata:
  title: Incident response and postmortem
  category: workflow
  tags: incident, outage, rollback, postmortem
  version: 0.7.0
---

# Incident

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over guesses. No profile: suggest the `project` skill once.

Mitigate first, explain later. The person decides and acts on production; you gather facts, propose one step at a time and write down what happens.

## 1. Two minutes: how bad

Ask or read, do not guess: what do users see, how many, since when, is it getting worse, is data being damaged?

| | Means | Pace |
|---|---|---|
| 1 | nobody can use it, or data is lost or leaked | now, everything else stops |
| 2 | an important part fails, or many are affected | now, in working hours at least |
| 3 | a workaround exists | a normal task: the `debug` skill |

Open a notes file, one line per fact or action, starting with the time: `14:20 rolled back v1.4.0`. Start lines with started, detected, acknowledged, mitigated, resolved when they happen.

## 2. Stop the damage

`node scripts/timeline.mjs suspects --before <start, with a zone>` lists what reached the branch before it began. Then the first row that fits:

| Situation | Propose |
|---|---|
| it began with a release | roll it back; first check that its migration allows that |
| one feature | switch it off |
| data is being damaged or leaked | stop the writes or the access, even if more goes down |
| a service we depend on | time limits, a reduced mode, a notice |
| too much load | limit, add capacity, stop heavy jobs |
| none | the last thing that changed: settings, certificate, disk, quota, a scheduled job |

One change at a time: say what you expect to see, look, write it down. No effect: undo it. The first hour in detail, a leak, and the wording of updates: [reference/first-hour.md](reference/first-hour.md).

Before a restart destroys it: save logs, the process list, a stack dump.

## 3. Resolved

Only when what users do works again, checked the way they do it, and stays so for a while. Temporary switches get a task each.

## 4. Afterwards, within days

`node scripts/timeline.mjs <notes.md> --date <YYYY-MM-DD> [--offset +02:00]` builds the timeline in UTC with commits and releases, and the times to detect and mitigate. Fill in [templates/POSTMORTEM.md](templates/POSTMORTEM.md); how to find causes instead of culprits, and tasks that get done: [reference/postmortem.md](reference/postmortem.md).

## Rules

- Nothing on production without a yes to this very command. No secrets or personal data in the notes.
- A guess is called a guess. Notify nobody yourself; draft the text.

## Report

During: status, impact, what was done, next step with its time. After: the path of the postmortem and its tasks with owners.
