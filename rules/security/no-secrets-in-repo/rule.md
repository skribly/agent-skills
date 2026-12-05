---
id: security/no-secrets-in-repo
title: "No password, token, key or connection string is committed, in code, config or examples."
severity: critical
applies: "*"
review-only: "A line pattern either misses real keys or flags placeholders; use a secret scanner with provider formats."
skill: security-audit
source: "OWASP Secrets Management Cheat Sheet"
url: https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html
since: 0.3.0
---

## Why

Git keeps every version forever and forks and clones copy it; a secret pushed once must be treated as leaked even after a later commit removes it.

## Fix

Read secrets from the environment or a secret manager, commit a `.env.example` with empty values, and add a secret scan to CI. A leaked secret is rotated, not just deleted.

## Examples

```js
// bad
const stripe = new Stripe('hard-coded-live-key')
// good
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY)
```
