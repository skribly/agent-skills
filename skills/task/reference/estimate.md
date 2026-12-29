# Estimate (read-only)

No branch, no code changes, no commits, nothing posted. Write only inside the task's folder (`<task>/` in SKILL.md).
If the `estimate` skill is installed, follow it instead; this is the compact version.

1. `tasks fetch <id>` and read TASK.md. Classify: feature, bug, change or research.
2. Look only at code related to the task (grep entry points, count affected components). Label assumptions.
3. Break the work into deliverables a PM understands ("availability filter on the product list"), not activities ("refactor", "testing"). Testing, review and fixes are part of each item.
4. Hours per item as O / L / P (optimistic, likely, pessimistic). Expected = (O + 4L + P) / 6, rounded to 0.5 h.
5. Only the area from `Estimate scope` in workflow.md gets hours. Other areas (backend, content, infrastructure) are listed as dependencies without hours.
6. Write `<task>/ESTIMATE.md`:

   | # | Deliverable | O | L | P | Expected |
   |---|---|---:|---:|---:|---:|
   | 1 | ... | 2 | 3 | 6 | 3.5 |
   | | **Total** | | | | **3.5 h** (range 2-6 h) |

   Then: assumptions, risks (each with hours at stake and how to reduce it), questions for the client.
7. In chat: the table and the questions, ready to paste into the tracker. STATE: status `planning`, `next: waiting for a decision on the estimate`.
