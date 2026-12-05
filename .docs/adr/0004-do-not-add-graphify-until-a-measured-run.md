---
status: accepted
date: 2026-12-04
decision-makers: the owner, delegated to the lead on 2026-12-03; accepted 2026-12-04
---

# Do not add Graphify until a measured run shows a gain

## Context and Problem Statement

The local task "Knowledge graph pilot" asks us to try Graphify on two repositories: check its licence, what it sends to a model for documents and images, and whether it reads our templates; and to keep it only if a measured run shows a gain. Should Graphify enter this repository (or the other Skribly checkouts) now?

## Considered Options

* Add the Graphify CLI (`graphifyy` on PyPI, command `graphify`) as a development tool, always with `--code-only`, so the structural graph stays on the machine.
* Add the Graphify CLI including the optional semantic pass over documents, papers, images and video.
* Use the hosted Graphify product (app.graphify.com and the hosted MCP).
* Do not add Graphify to the repositories until a measured comparison with the skill's evals shows a gain.

## Decision Outcome

Chosen option: "Do not add Graphify until a measured run shows a gain", because the task itself forbids keeping the tool without that measurement, and no such run has been done. The licence of the open-source CLI is acceptable if we later adopt it: Apache-2.0 on [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify/) (relicensed from MIT on 2026-07-22; earlier portions stay available under MIT, in `LICENSE-MIT` and `NOTICE`). A later adoption must use the CLI on the person's machine, with `--code-only`, and must not use the hosted product.

What the public sources say, read on 2026-11-29:

* Code is parsed locally with tree-sitter. The structural graph, queries and clustering need no API key and make no network call of their own ([docs](https://docs.graphify.com/open-source/overview), [security](https://graphify.com/security)).
* Documents, papers, images and video transcripts can go through an LLM for a semantic pass, using the person's assistant or a configured API key. `--code-only` skips that pass entirely.
* The walker honours `.gitignore` and `.graphifyignore` and sorts files into code, documents, papers, images and video. Markdown templates (`SKILL.md`, `AGENTS.md`, files under `templates/`) are ordinary documents in that walk, not a format Graphify documents as first-class. Comments marked `NOTE` or `WHY`, and ADR or RFC citations, can become nodes. There was no install and no run on our trees, so this is from the published description, not from a trial.
* The CLI needs Python 3.11.5 to 3.14. It writes `graphify-out/` (`graph.json`, `graph.html`, `GRAPH_REPORT.md`). The hosted product is a separate service (sign-in, graphs built for connected GitHub repositories, a hosted MCP). It is out of scope here: it leaves the machine and is not a local tool.

### Consequences

* Good, because no new runtime (Python, `uv`, `graphifyy`) and no new network path enter this library or its checks.
* Good, because documents, images and templates from a Skribly checkout are not sent to a model by a default install we do not yet have.
* Good, because the licence and the privacy split (code local, documents optional) are written down, so a later measured run can start from a known baseline (`--code-only`, two repositories, the skill's evals).
* Bad, because agents still rediscover a repository by re-reading files until that run happens, if it ever shows a gain.
* Bad, because the conclusion about templates was not confirmed by running Graphify on `skills/` or on a Skribly app.

### Confidence

Medium: the licence, the CLI docs and the security page were read on 2026-11-29 from the project's own sites, but Graphify was not installed or run on a Skribly tree, so the template behaviour and any gain stay unverified.

### Reopen when

A measured comparison of five to ten fixed tasks, with and without the graph, is published with the skill's evals and shows a gain; or the CLI changes its licence, starts sending code off the machine, or gains a first-class skill-template format.

### Exit plan

There is nothing to remove from the repository: this record adds no package, skill, ignore file or CI step. A later accepted record that adopts the CLI must name the pin, `--code-only`, and the two repositories used in the measurement, and must supersede this one.

### Confirmation

`node skills/adr/scripts/adr.mjs check` accepts this record. `package.json` and `package-lock.json` do not name `graphify` or `graphifyy`. `npm run check` does not invoke `graphify`.

## More Information

Sources, read 2026-11-29: [Graphify-Labs/graphify](https://github.com/Graphify-Labs/graphify/) (licence Apache-2.0, default branch `v8`); [NOTICE](https://github.com/Graphify-Labs/graphify/blob/v8/NOTICE); the relicensing commit of 2026-07-22; [Introduction to Graphify CLI](https://docs.graphify.com/open-source/overview); [Security: is Graphify safe?](https://graphify.com/security). The still-open local task "With and without measurement" is the run this record waits for.
