# How to cut a plan

A good task can be checked by somebody who did not write it, and leaves the project working if everything after it is cancelled.

## Contents

- Cut through the layers
- Seven ways to cut a task that is too big
- Order
- A worked example
- Problems the script reports

## Cut through the layers

Horizontal ("all tables", "all endpoints", "all screens") shows nothing until the last task, and the first real test of the design happens at the end. Cut vertically: the smallest thing a person can do from end to end, then the next.

## Seven ways to cut a task that is too big

1. **By step of the flow**: search first, booking next, cancelling later.
2. **By rule**: one tax rate, then the exceptions.
3. **By data**: one format or one country, then the rest.
4. **By role**: the person who does it, then the one who approves it.
5. **By operation**: read, create, then change and delete.
6. **By path**: the good path with an honest error, then each recovery.
7. **By quality**: correct and slow, then fast, when the slow one is usable.

Still unknown after that: a time-boxed experiment whose result is an answer, not code.

## Order

- The riskiest unknown first: the integration nobody has tried, the amount of data, the permission somebody else must give. If it fails, little is lost.
- What several tasks need (a schema, a contract) before them, as small as those tasks need it.
- Anything irreversible late, behind a switch, with its way back written under Risks.
- `After:` only for a real dependency. Tasks that wait for nothing in common can run side by side (`plan.mjs order`), if they do not edit the same files.

## A worked example

Goal: customers can export their orders.

A bad cut: `1. database`, `2. backend`, `3. frontend`, `4. tests - check: works correctly`.

```
# Customers can export their own orders as CSV
Status: draft
Why: support copies orders into a sheet by hand on request
Out of scope: PDF, scheduled exports, exports for staff
Risks: a customer with very many orders - fallback: export the last 12 months
## Tasks
1. export-one - a signed-in customer downloads their orders as CSV - check: npm test -- export
2. export-large - the file is streamed and memory stays flat - check: npm run bench:export
   After: 1
3. export-button - the button on the orders page with its loading and error state - check: npx playwright test export
   After: 1
4. export-limit - more than 5 exports an hour answer 429 - check: npm test -- export-limit
   After: 1
Done when: a customer opens the downloaded file in a spreadsheet and sees every order once
```

```
$ node scripts/plan.mjs check order-export
ok: .tasks/plans/order-export.md (draft, 4 task(s) in 2 wave(s), each with a check)
$ node scripts/plan.mjs order order-export
wave 1: 1 export-one
wave 2: 2 export-large, 3 export-button, 4 export-limit
```

Tasks 2 and 4 both change the export route, so two agents would meet in one file: run them one after the other although the script allows both.

## Problems the script reports

| Message | What to do |
| --- | --- |
| a check that names no command and nothing a person can see | write the command, or the screen and what is on it |
| a task that waits for a later one | reorder, or the cut is wrong |
| more than 80 lines | the detail belongs in specs, or this is two plans |
