---
name: estimate
description: Estimates a task or feature without changing code, breaking it into deliverables with optimistic, likely and pessimistic hours, a PERT total and range, plus assumptions, risks and questions ready to send to whoever asked for the work. Use for "/estimate", "$estimate", "how long will this take", "estimate this ticket", "ile to zajmie", "oszacuj", "size this work", "how many days", sizing work before planning. Not for making a test suite or a build faster.
license: MIT
compatibility: No scripts; needs only an agent that reads Agent Skills.
metadata:
  title: Task estimation
  category: workflow
  tags: estimate, planning, risks
  version: 0.7.0
---

# Estimate (read-only)

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

No branch, no code changes, no commits, nothing posted to a tracker. Write only `.skribly/tasks/<id>/ESTIMATE.md` (or in the `.tasks/<id>/` the task has) when a task id exists.

## 1. Understand

- Input: tracker id (fetch with `tasks fetch <id>` from the `task` skill if installed), a description, or SPEC.md.
- Classify: feature, bug, change, research. A bug with an unknown cause gets a separate time-boxed investigation item.
- Look at the code only as far as needed: grep entry points, count affected components, endpoints, templates. Label every assumption.

## 2. Break down

- Deliverables a PM recognises ("availability filter on the product list"), not activities ("refactor", "tests"). Testing, review and fixes are part of each item.
- Hours per item: O / L / P. Expected = (O + 4L + P) / 6, rounded to 0.5 h.
- Only the area in `Estimate scope` (`.tasks/workflow.md`) gets hours. Other teams' parts are listed as dependencies without hours.
- Wide gap between O and P means uncertainty: name its source in the risks.

## 3. Output

| # | Deliverable | O | L | P | Expected |
|---|---|---:|---:|---:|---:|
| 1 | Availability filter on product list | 3 | 4 | 8 | 4.5 |
| | **Total** | | | | **4.5 h** (range 3-8 h) |

Then, briefly:
- **Confidence**: low, medium or high, with the reason.
- **Assumptions**: what the numbers rely on.
- **Risks**: each with hours at stake and how to reduce it.
- **Questions**: ready to paste to the person who asked for the work, in their language.
- **Dependencies**: other teams or systems, without hours.

Never add a commercial buffer or multiplier unless the user asks; state it separately if they do.
