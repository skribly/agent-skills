# Workflow: <project name>

<!--
Project conventions read by the task, commit and test-loop skills.
Lives in .tasks/workflow.md (kept out of git via .git/info/exclude).
One value per line; "-" means "not used". Keep it short: it is read on every task.
-->

- Tracker: <redmine | jira | github | gitlab | linear | skribly | none>
- Task URL: <https://tracker.example.com/issues/{id}>
- Base branch: <develop>
- Before branching: <- | e.g. warn if develop is behind origin/main (the user merges by hand)>
- Branch: <feature/{id}-{slug}>          <!-- {id} task id, {slug} short English kebab-case -->
- Branch without id: <feature/{slug}>
- Commit: <{type}({id}): {summary}>      <!-- copy a real example below -->
- Commit example: <fix(482): keep cart total when quantity is zero>
- Commit language: <English>
- PR/MR target: <develop>
- Lint: <npm run lint>
- Typecheck: <npx tsc --noEmit>
- Test: <npm test -- {files}>             <!-- {files} = affected test files -->
- Build: <- (only when asked)>
- Dev URL: <http://localhost:3000>
- Staging URL: <->
- Estimate scope: <e.g. frontend only; backend listed as dependency>
- Notes: <e.g. never edit generated files in src/gen/>
