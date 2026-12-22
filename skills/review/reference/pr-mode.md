# Pull request mode

`/review pr [<base>]` reviews a whole branch the way a reviewer would before it is merged: every commit of the branch against the integration branch, through every gate, with the result written as a draft review that waits for approval. Nothing is posted by this mode.

## 1. Scope

1. Base: the argument, else `develop` when `origin/develop` exists, else `conventions.defaultBranch` in `.skribly/project.json`, else `origin/HEAD`. Run `git fetch` first and compare against the remote base (`origin/<base>`).
2. `git log --oneline origin/<base>..HEAD` and `git diff --stat origin/<base>...HEAD`. Uncommitted changes are not part of a pull request: list them and leave them out.
3. The pull request's own text, when one exists (`gh pr view --json title,body` or the GitLab equivalent): its claims are checked against the diff like any other statement.
4. A branch of more than about 1,500 changed lines: say so, and review it commit by commit (`git show <sha>`), so no part is skimmed.

## 2. Gates, in order

Each gate runs on the same diff. A gate whose skill is not installed is done by hand with the same question, and the report says so.

| Gate                         | Skill             | Runs when                                                | The question                                                 |
| ---------------------------- | ----------------- | -------------------------------------------------------- | ------------------------------------------------------------ |
| Correctness and missed cases | `review` (this)   | always                                                   | does it do what it claims, for every input?                  |
| Conventions                  | `gate-convention` | always                                                   | does it follow what the project wrote down?                  |
| Blast radius                 | `blast-radius`    | a changed export, route, schema, config or shared module | what outside the diff relies on what changed?                |
| Security                     | `security-audit`  | always, on the changed files                             | secrets, injection, authorization, unsafe dependencies?      |
| Design                       | `design-review`   | a visible UI change                                      | does the page pass the project's design checklist?           |
| Leftovers                    | `deslop`          | always, on the added lines                               | machine-written noise, dead code, comments that repeat code? |
| Tests                        | `guide-tests`     | changed behaviour                                        | is each new behaviour proved at the right level?             |
| Proof | `prove-tests` | the branch adds or changes tests | do they go red without the change? |

Lessons for the branch: `node scripts/lessons.mjs for-diff --base origin/<base>`. A finding found by two gates is reported once, under the stricter one.

## 3. The draft review

Write `.tasks/reviews/<branch with / as ->.md` (kept out of git like all of `.tasks/`):

```
# Review: <branch> into <base>
Verdict: approve | request changes | comment
Commits: <n> · Files: <n> · +<added> -<removed>
Gates: review ok · conventions 1 · blast-radius ok · security ok · design skipped (no UI) · deslop 2 · tests 1

## Summary
<two or three sentences a person can paste: what the branch does and what must change>

## Comments
- src/api/orders.ts:14 [high, conventions] Routes reach the database through services (AGENTS.md:22). Suggest `orderService.find(id)`.
- src/cart/total.ts:40 [med, tests] The zero-quantity branch has no test. Suggest a case in tests/cart/total.test.ts.
```

- Verdict: `request changes` with any `high`, `comment` with only `med` or `low`, `approve` with none.
- One comment per finding, anchored to a line of the new side of the diff, written to the author: what is wrong, why it matters, the concrete fix. No praise, no restating the diff.
- A question for the author is a comment ending with `?`, never a guessed finding.

## 4. Approval, then posting

Show the summary and the comment list, then ask: `Post this review? [y/N/edit]`. Only after yes, and only through the `tracker-write` skill (it knows the host: `gh pr review` with `--comment` or `--request-changes`, a GitLab merge request discussion). Never approve or merge on the person's behalf; an `approve` verdict is posted as a comment unless the person says to approve.
