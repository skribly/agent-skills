# Subagent brief template

Fill every section. A subagent cannot ask follow-up questions cheaply; missing context becomes wrong code.

```markdown
## Goal
<one or two sentences: the outcome, not the steps>

## You own (only these may change)
- src/billing/**
- tests/billing/**

## Read first
- src/billing/README.md: module overview
- src/shared/money.ts:1-60: Money type used everywhere

## Conventions that matter here
- <paste 3-5 concrete lines, e.g. "errors are returned as Result<T, AppError>, never thrown">

## Constraints
- Do not edit files outside "You own". Need a change elsewhere? List it in the report.
- No commits, no pushes, no dependency installs, no formatting of untouched code.
- Stop and report if the goal looks wrong or blocked; do not improvise a different task.

## Verify
- `npm test -- tests/billing` and `npx tsc --noEmit` must pass.

## Report (max 15 lines)
- Changed files: path - what/why
- Checks: command - result
- Needed outside my files: path - exact change
- Open questions / risks
```

## Sizing

- Good sub-task: 1 module or 3-15 files, verifiable on its own, done in one session.
- Too big: "migrate the app". Too small: "rename one variable" (do it yourself).

## Read-only research briefs

Ask for the conclusion, not the dump: "Find where feature flags are evaluated. Reply with file:line list and a 5-line summary. Do not paste file contents."
