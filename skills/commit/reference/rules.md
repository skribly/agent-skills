# Commit rules with examples

Read this when a commit is not obvious: several changes in one tree, an unclear scope, a message you are unsure of. The project's own convention (`.tasks/workflow.md`, then `conventions` in `.skribly/project.json`, then `scripts/convention.mjs`) always wins over the defaults here.

## 1. The branch comes first

Before anything is staged, check where the commit will land:

1. `git branch --show-current`. On the default branch (`main`, `master`) or the integration branch (`develop`) of a project that works through branches: stop and offer a short branch named the project's way (`<type>/<slug>`, or the pattern in `.tasks/workflow.md`).
2. On a task branch: it must be the branch of the task (`branch` in its STATE.md, `.skribly/tasks/<id>/` or the older `.tasks/<id>/`). Another task's branch: stop and say so.
3. Detached HEAD, a rebase or a merge in progress (`git status` says so): stop; never commit into the middle of one.
4. Someone else's branch: commit only when the user says so in this conversation.

| Situation                                  | Do                                                   |
| ------------------------------------------ | ---------------------------------------------------- |
| on `develop`, project uses feature branches | `git switch -c fix/cart-total`, then commit          |
| on `main` of a one-person repository       | commit, if the project's history shows that is usual |
| on `feat/login`, the change is the cart    | stop: "this belongs to another branch"               |

## 2. The diff stays inside the task

- Read `git diff --stat` and `git diff --cached --stat` first. Every file must belong to the task you are committing.
- A file that changed for another reason (a formatter touched it, a fix you noticed on the way): its own commit, or leave it out and say so.
- Never commit: `.env` and other secret files, build output, logs, `.tasks/`, `.skribly/tasks/`, editor and OS files, a lockfile that changed without a dependency change, debug code.
- One logical change per commit. A good test: the subject describes every file in it without "and".
- Mechanical changes (renames, formatting, generated files) go apart from behaviour changes, so a reviewer can skip them.

## 3. The message

Default format when the project shows none (Conventional Commits):

```
<type>(<scope>): <subject>

<body: why, only when the subject cannot say it>
```

- **type**: `feat` new behaviour, `fix` a bug, `refactor` same behaviour, new structure, `perf`, `test`, `docs`, `build`, `ci`, `chore` (tooling, no product change), `revert`.
- **subject**: imperative ("add", not "added" or "adds"), lower case after the colon unless the project capitalises, no full stop, at most 72 characters (the project's usual length wins).
- **body**: wrap at 72; why the change was needed and what a reader could not guess. Not a list of the files.
- **breaking change**: `!` after the type or scope and a `BREAKING CHANGE:` line in the body, when the project uses them.
- **task id**: where the convention puts it (`[SHOP-42] ...`, `... (#42)`, `Refs: SHOP-42`), taken from STATE.md or the branch name.
- **language**: the language of the project's history (`conventions.commitLanguage`), not of the conversation.
- No trailers: no `Co-Authored-By`, no "Generated with", no agent links or signatures.

## 4. Scopes from the project profile

1. A `Commit scopes: cart, auth, api` line in `conventions.notes` of `.skribly/project.json` (or a `Scopes:` line in `.tasks/workflow.md`): use only those.
2. Otherwise the scopes the history already uses: `git log --format=%s -200 | grep -o '^[a-z]*([^)]*)' | sort | uniq -c | sort -rn | head`.
3. Otherwise the top-level module the change lives in (`cart`, `auth`, `api`), never a file name.
4. A change across many modules: no scope, rather than a made-up one.

Ask once when two scopes fit equally; suggest a `Commit scopes:` note in the profile when the history is inconsistent.

## 5. Good and bad, side by side

| Bad                                         | Good                                               | Why                                    |
| ------------------------------------------- | -------------------------------------------------- | -------------------------------------- |
| `fix bug`                                   | `fix(cart): keep discounts when quantity is 0`     | says which bug and where               |
| `Updated files`                             | `docs(api): document the rate limit headers`       | what changed, not that something did   |
| `feat: added login and fixed cart and lint` | three commits: `feat(auth): ...`, `fix(cart): ...`, `style: ...` | one change per commit     |
| `feat(CartService.ts): ...`                 | `feat(cart): ...`                                  | a scope is a module, not a file        |
| `fix(cart): fixed the issue.`               | `fix(cart): round totals to cents`                 | imperative, no full stop, concrete     |
| `refactor: improve code`                    | `refactor(orders): move price rules into one module` | names the structure that moved       |
| `chore: wip`                                | finish the step, or keep it uncommitted            | a commit is a working state            |
| `feat: new endpoint` + `Co-Authored-By: ...` | `feat(api): add GET /orders/:id`                  | no trailers, ever                      |

A body that earns its place:

```
fix(sync): retry the upload once after a 409

The server answers 409 while it still indexes the previous upload.
One retry after 2 s covers every case seen in the logs; more retries
would hide a real conflict.
```

A body that does not: "This commit fixes the sync. Changed sync.ts and sync.test.ts."

## 6. Before you ask for the OK

- The branch is right (section 1) and the file list is exact (section 2).
- The checks the project runs before a commit passed, or you say which did not run.
- Show the message and the files, then wait: `Commit? [Y/n/edit]`.
