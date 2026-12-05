# A second task in a busy project

Read this when step 3 of the `task` skill finds a dirty working tree that holds another task's changes, and the person
picks option [4]. A worktree is a second checkout of the same repository in its own folder, on its own branch. The
first task keeps its files, its branch and its running dev server; nothing is stashed or carried over.

## When to offer it

- `git status --short` (ignoring `.tasks/`) shows changes, and the current branch is the `branch` of another task's
  `.tasks/<other>/STATE.md`, or the person says the changes belong to other work.
- Do not offer it when the changes belong to this task: then options [1] to [3] fit.

## Steps

1. Name the folder next to the project, never inside it: `../<project folder>-<id>` (for example `../shop-482`). It
   must not exist yet; if it does, ask.
2. Read the branch pattern and base branch from `.tasks/workflow.md` as usual, then:

   ```bash
   git fetch
   git worktree add -b <branch> ../<project>-<id> origin/<base>
   ```

   The branch already exists: `git worktree add ../<project>-<id> <branch>`. Git refuses a branch that is checked out
   in another worktree; then ask the person instead of forcing it.

3. Work only in the new folder from here on: run every command with that folder as the working directory and tell the
   person its path. The task's files go to `../<project>-<id>/.tasks/<id>/` (STATE.md, NOTES.md); copy NOTES.md over
   if the person wrote it in the first checkout.
4. Dependencies and local settings are not shared: ask before `npm ci` (or the project's install command) and before
   copying an untracked `.env`; never copy secrets without the person's OK.
5. Write STATE.md with `worktree: ../<project>-<id>` under `## Notes`, so a later session resumes in the right folder.

## Close

After the task is merged or dropped, and only after the person agrees:

```bash
git worktree remove ../<project>-<id>
git worktree prune
```

`git worktree remove` refuses a folder with uncommitted changes; show them to the person and never add `--force`
without an explicit OK. The branch stays; deleting it follows the `merge` skill.
