---
id: docs/runnable-code-samples
title: "A code sample in the docs can be copied and run as shown, with every placeholder named."
severity: medium
applies: "*.md, *.mdx"
review-only: "Whether a sample runs as shown can only be found by running it."
skill: docs-sync
source: "Google developer documentation style guide, code samples"
url: https://developers.google.com/style/code-samples
since: 0.3.0
---

## Why

Readers paste samples as they are; a missing import, a stale flag or an unexplained `...` turns the first try into a debugging session.

## Fix

Keep samples short and complete, mark placeholders in one style (`YOUR_PROJECT_ID`) and say what replaces them, and run the samples in CI or a doc test where you can.

## Examples

```md
<!-- bad -->
    client = Client(...)
<!-- good -->
    from acme import Client
    client = Client(api_key=os.environ["ACME_API_KEY"])
```
