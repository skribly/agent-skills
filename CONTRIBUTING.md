# How to contribute

Thanks for wanting to help. The repository has two parts: the **skills** (`skills/`) and the **CLI** (`cli/`). Both
have no runtime dependencies and run on Node 20+ on macOS, Linux and Windows.

## Quick start

```bash
git clone https://github.com/skribly/agent-skills.git && cd agent-skills
npm test                                   # node:test, nothing to install
npm run test:e2e                           # the packed library, and the CLI in a sandbox
npm run typecheck                          # node --check on every tracked JavaScript file
npm run lint                               # oxlint (after npm ci), warnings as errors
node cli/agent-skills.mjs manifest --check # validates the skills, skills.json and the template copies
```

The tests run in temporary folders with a fake `HOME`, so they never touch your `~/.claude`, `~/.codex` or anything
else. Every new test must use `sandbox()` from [`test/helpers.mjs`](test/helpers.mjs).

## How a change goes in

Every change, by a person or a coding agent, takes the same path:

1. **Issue.** Open one first, short and in English: the bug or the idea, and how to see it. One issue is one change.
2. **Branch.** From an up-to-date `develop`: `feat/…`, `fix/…`, `docs/…` or `chore/…`.
3. **Commits.** See below. Run `npm run check` before you push; everything must pass. `npm run check:full` adds the
   end-to-end tests, worth running before a release or after touching the CLI or the package files.
4. **Pull request into `develop`.** Title in Conventional Commit form, `Closes #<issue>` in the description, what
   changed, the commands you ran with their results, and anything left. A change that is not finished or not checked
   is opened as a draft. Keep it small: under about 600 changed lines, or split it into parts.
5. **Review.** Someone other than the author reviews every pull request: correctness, tests, security (no secret, no
   new dependency without a reason, no workflow or permission change) and the wording. Findings are fixed on the same
   branch. Nobody merges their own pull request unreviewed.
6. **Merge.** A maintainer merges with a merge commit (never squash, never rebase-merge) and deletes the branch.
   `main` only receives merges of `develop`; releases are tagged on `main` by a maintainer.

## Rules for skills

- **English, short.** `SKILL.md` is read on every invocation, so every line costs. The budget is 110 lines
  (enforced by `manifest --check`). Rare procedures go to `reference/*.md`, linked from the text.
- **Front matter** holds only portable keys: `name`, `description`, `license`, `compatibility` and `metadata`
  (`title`, `category`, `tags`, `version`, optionally `targets`, `stacks`, `loads` and `invocation: manual` for a skill that commits, pushes, posts or merges; see the stack fit rule and the
  token budget in [.docs/how-to/writing-skills.md](.docs/how-to/writing-skills.md)); `metadata.version` equals `VERSION`. `name` is the same as the folder name. `description` has no `<` or `>`, and no `: ` or ` #`
  outside quotes.
- **The description triggers the skill.** It must say what the skill does first and then when to use it
  (`Use for "/name", "$name", ...`), and route the prompts of the skill's `evals/evals.json` (at least 4 that must
  trigger it and 4 near misses that must not; `agent-skills eval`, [.docs/reference/evals.md](.docs/reference/evals.md)).
- **Scripts instead of the model.** Mechanical work (HTTP, parsing, counting, shortening logs) is done by
  `scripts/*.mjs`: Node, ESM, zero dependencies, with short output ready for the model to read. A script checks
  "am I the main module" with `realpathSync`, because skills are also installed as links.
- **Safety.** No irreversible action without the user's consent (push, merge, posting a comment, installing
  packages). Secrets are never printed in full.
- **Shared files**: the templates (`templates/STATE.md`, `SPEC.md`, `workflow.md`) and the scripts in
  `shared/scripts/` (`stack.mjs`, `yaml-lite.mjs`, `launch.mjs` and the others) are the source. `npm run manifest` updates the copies in
  `skills/*/` (the list is `SHARED_COPIES` in `cli/lib/skills.mjs`). Do not edit a copy by hand.
- The full guide to writing skills: [.docs/how-to/writing-skills.md](.docs/how-to/writing-skills.md).

## Changing an agent adapter

File locations change along with the agents. When one changes:

1. Update `cli/lib/adapters.mjs`.
2. Add the source (a link to the vendor's documentation) and the date in
   [`.docs/reference/adapters.md`](.docs/reference/adapters.md).
3. Fix the expected paths in `test/adapters.test.mjs`.

## Commits and PRs

- Short messages in English in the style `feat: …`, `fix: …`, `docs: …`, `test: …`, `chore: …`.
- **No footers** (`Co-Authored-By`, "Generated with…"). The project enforces this with a hook:
  `node cli/agent-skills.mjs hooks install`.
- Turn the hooks on once per clone with `npm run setup` (the same as `git config core.hooksPath .tools/hooks`).
- Stage explicit paths (`git add <files>`), never `git add -A` across the repository. Never force push a shared
  branch.
- Before a PR: `npm run check` must pass (the manifest check, the evals, the tests, headers, licences, formatting and
  the generated agent files). CI runs the tests on Ubuntu, macOS and Windows.
- `skills.json` is a contract (version 1) read by the desktop app. Fields may be added, but none may be changed or
  removed without raising `version`.

By contributing you agree that your work is published under the [MIT licence](LICENSE) of this repository, and that
you follow the [code of conduct](CODE_OF_CONDUCT.md).
