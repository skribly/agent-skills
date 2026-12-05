---
status: accepted
date: 2026-12-04
decision-makers: the owner, delegated to the lead on 2026-12-03; accepted 2026-12-04
---

# Lint the JavaScript with oxlint

## Context and Problem Statement

The ecosystem standard asks every repository for the same npm scripts, among them `lint`, and the other Skribly repositories lint with oxlint through core's preset. This repository is plain JavaScript (about 250 `.mjs` and `.cjs` files) with no runtime dependency and Prettier as its only development dependency, so `lint` needs a tool. Which one, if any?

## Considered Options

* oxlint as an exact-pinned development dependency, its correctness rules as errors, run with `--deny-warnings`.
* ESLint 9 with `@eslint/js`.
* Lint with the repository's own `agent-skills rules --check`.
* No `lint` script.

## Decision Outcome

Chosen option: "oxlint", because it is the linter of the rest of the ecosystem (one rule vocabulary for contributors), it is one MIT package with prebuilt binaries and no plugin tree, and it reads the whole tree in well under a second. ESLint would bring a larger dependency tree for the same correctness rules. `rules --check` is a rule dictionary for the projects this library is installed into; on this tree it reports the deliberate bad examples in `test/rules.test.mjs`, so it cannot be a clean gate. Leaving `lint` out keeps the standard gap open.

The configuration `.oxlintrc.json` keeps oxlint's default correctness category and turns off four rules whose findings here are deliberate: `unicorn/prefer-string-starts-ends-with` and `no-useless-escape` (style only; rewriting some 80 regular expressions in skill scripts adds risk and no fix), `no-control-regex` (the scripts strip terminal control characters on purpose) and `unicorn/no-useless-spread` (both findings copy an iterable before mutating it or split a string into characters, so the spread is needed). `no-unused-vars` ignores the siblings of a rest pattern, the idiom used to drop a key from an object.

### Consequences

* Good, because `npm run lint` exists and fails on unused variables, sparse arrays and expressions with no effect, as in the other repositories.
* Good, because nothing is installed for a user of the library: oxlint is a development dependency only and the published `files` list is unchanged.
* Bad, because `npm ci` in a clone downloads one more package with a platform binary.
* Bad, because a new oxlint release can add correctness rules; the exact pin moves only on purpose.

### Confidence

High: oxlint 1.94.0 was run on the whole tree on 2026-11-20, the remaining findings were fixed in the same branch, and `npm run lint` exits 0.

### Reopen when

Core publishes a shared oxlint preset that a plain JavaScript repository can extend without `@skribly/core`, or oxlint stops shipping a binary for a platform the contributors use.

### Exit plan

Remove `oxlint` from `devDependencies`, delete `.oxlintrc.json` and the `lint` script; the code changes made for it stay valid JavaScript.

### Confirmation

`npm run lint` (`oxlint --deny-warnings`) exits 0, and `test/npm-scripts.test.mjs` checks that the shared scripts `typecheck`, `lint` and `test:e2e` exist.

## More Information

Sources, read 2026-11-20: https://oxc.rs/docs/guide/usage/linter.html, https://registry.npmjs.org/oxlint (version 1.94.0, licence MIT). The standard: section 3 of core's `.docs/plan/rules.md`; the gap: `.docs/plan/standard-gaps.md` of `skribly/core`.
