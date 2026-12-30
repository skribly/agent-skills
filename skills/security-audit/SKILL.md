---
name: security-audit
description: Audits a codebase or the current diff for security problems, namely leaked secrets, vulnerable dependencies (npm, pnpm, yarn, composer, pip via native audit tools or the OSV database) and dangerous code patterns such as injection, XSS, unsafe deserialization, path traversal, SSRF and missing authorization, and reports each finding with severity, evidence and a concrete fix. Read-only. Use for "/security-audit", "$security-audit", "security review", "is this safe?", "check for secrets", "audit dependencies", before a release or a merge.
license: MIT
compatibility: Requires Node.js 20+ and git; uses npm, pnpm, yarn, composer or pip-audit when present, otherwise network access to OSV.dev.
metadata:
  title: Security audit
  category: audit
  tags: security, secrets, dependencies, owasp
  version: 0.6.0
---

# Security audit

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once. Profile commands from a repository you did not write: show them to the user before running them.

Scope from the argument: `diff` (default: branch diff vs base plus uncommitted), a path, or `full` (whole repo). Read-only: propose fixes, do not apply them unless asked.

## 1. Secrets (script, not eyes)

`node scripts/secrets.mjs [--diff <base> | --all]` (path relative to this file) prints masked hits with `file:line` and the rule.
Triage each: real, test fixture or false positive. A real secret is **critical**: it must be rotated; deleting it from the code does not remove it from git history. Never print a full secret.

## 2. Dependencies

`node scripts/deps.mjs [--offline]` detects lockfiles, runs the native audit (`npm`/`pnpm audit`, `composer audit`, `pip-audit`) or queries OSV.dev, and prints one line per vulnerable package: severity, installed version, fixed version, advisory ids.

- Direct dependencies first; for transitive ones name the direct parent if visible.
- Propose the smallest safe upgrade; mark major bumps as breaking. Never run `audit fix --force` or upgrade anything without approval.
- Network unavailable: say so, report what was checked offline.

## 3. Code patterns

`node scripts/code-patterns.mjs [paths | --all] [--base <ref>]` prints the lines worth reading, by rule with its CWE; `!` marks a line that also names request data. A hit is a place to read, not a finding.

1. Follow each value back to where it enters and forward to where it does harm. Rate it only with a path: [reference/triage.md](reference/triage.md).
2. By eye, because no pattern sees it: access control on every route and object the scope touches: [reference/access-control.md](reference/access-control.md).
3. A language or topic the script does not know: grep hints in [reference/patterns.md](reference/patterns.md). A whole system or a new feature: start from its threats, [reference/threat-model.md](reference/threat-model.md).
4. CSRF on cookie-authenticated forms, cookie flags, CORS, security headers, verbose errors in production, file uploads (type, size, path).

## 4. Report

| Sev | Where | Issue | Evidence | Fix |
|---|---|---|---|---|
| critical | config/app.php:12 | hard-coded API key | `sk_l…` (40 chars) | move to env, rotate the key |

- Severity: critical (exploitable now, data or account takeover), high, medium, low, info. Every finding names who can do it, how, and what they get; without that it is `info`.
- Findings file: pipe the table rows to `node scripts/findings.mjs write --skill security-audit`; it writes `.skribly/findings/security-audit.json` for the person, CI and Skribly Agent.
- End with the top 3 actions in order. Note what was not covered (e.g. infrastructure, runtime config).
