# Swap a dependency

Branch by abstraction (architecture mechanism 18): replace a library, an SDK or a provider behind the slices while the app keeps building and releasing at every step. No long-lived branch, no big-bang switch. Read the live files named below in the app you work in; this page holds only the order of the steps.

## 0. Before you start

- Read `src/adapters/README.md` (where an app's own adapters live and when one moves into the server kit), `src/app.ts` (the composition root that builds `deps`) and the port list of the kit, `node_modules/@skribly/core/src/ports/index.ts` with its fakes in `node_modules/@skribly/core/src/ports/fakes/`.
- If the library sits inside the server kit (`@skribly/core/server/*`), the swap happens in core, not in the app: say so and stop.
- A costly or hard-to-reverse swap needs an ADR first (the `adr` skill): the reason, the options, the exit plan, the fitness function.

## 1. Find every caller

`grep -rn "from '<package>'" src app` lists them. The boundary rules (`npm run lint:boundaries`) already keep vendor packages out of modules, so the callers should all be in `src/adapters/`, `src/integrations/` or `src/app.ts`. A caller inside `src/modules/` is a boundary fault: fix that first, in its own commit.

## 2. Put the port in front of the current library

- Use the existing port when `deps` has one for this job (`mail`, `storage`, `jobs`, ...). Otherwise write one in `src/adapters/<name>/`: a small interface in Skribly's own types (never the vendor's), the current library as its first adapter, and an in-memory fake for the tests.
- Wire it in `src/app.ts` only. Slices receive it through `deps`; nothing else imports the adapter.
- Run `npm run typecheck`, `npm run lint:boundaries` and `npm test`. Commit. The app behaves exactly as before.

## 3. Move every caller to the port

One caller per small commit, each with its checks green. When `grep` from step 1 finds the package only inside the adapter, this step is done.

## 4. Build the new adapter behind the same port

- A second adapter in `src/adapters/<name>/`, same interface.
- One contract test suite that runs against the fake, the old adapter and the new one, so both are proved to behave the same.
- Nothing calls it yet.

## 5. Switch with a flag

- In `src/app.ts`, give the port a small router that asks `deps.flags` (the OpenFeature client, mechanism 19) per call, or per organisation, which adapter to use. The flag has an owner and a removal date.
- Turn it on for the demo organisations, then for one organisation, then for all. Watch the logs and the telemetry of both paths.
- Turning the flag off is the rollback; no deploy is needed.

## 6. Delete the old path

When the flag has been on for everyone through one release: remove the old adapter, the router and the flag, then remove the package from `package.json`. Run every check again, update the module READMEs (Ports used) and the ADR's Confirmation, and note the change in `CHANGELOG.md`.

## Checks at every step

`npm run typecheck`, `npm run lint:boundaries`, `npm test` (the isolation test of each module included) and `node scripts/slice.mjs check`. A step that cannot keep them green is too big: split it.
