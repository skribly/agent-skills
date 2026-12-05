---
name: security-audit
description: Audits a codebase or the current diff for security problems, namely leaked secrets, vulnerable dependencies (npm, pnpm, yarn, composer, pip via native audit tools or the OSV database) and dangerous code patterns such as injection, XSS, unsafe deserialization, path traversal, SSRF and missing authorization, and reports each finding with severity, evidence and a concrete fix. Read-only. Use for "/security-audit", "$security-audit", "security review", "is this safe?", "check for secrets", "audit dependencies", before a release or a merge.
license: MIT
compatibility: Requires Node.js 20+ and git; uses npm, pnpm, yarn, composer or pip-audit when present, otherwise network access to OSV.dev.
metadata:
  title: Security audit
  category: audit
  tags: security, secrets, dependencies, owasp
  loads: reference/patterns.md
  version: 0.4.0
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

Grep with [reference/patterns.md](reference/patterns.md) for the languages present, then read each hit in context. Confirm reachability (does user input reach it?) before rating it. Also check: authorization on every new route or mutation, CSRF on cookie-authenticated forms, cookie flags, CORS, security headers, debug mode or verbose errors in production config, file uploads (type, size, path).

## 4. Report

| Sev | Where | Issue | Evidence | Fix |
|---|---|---|---|---|
| critical | config/app.php:12 | hard-coded API key | `sk_l…` (40 chars) | move to env, rotate the key |

- Severity: critical (exploitable now, data or account takeover), high, medium, low, info. Map to OWASP Top 10 categories when it helps.
- Findings file: pipe the table rows to `node scripts/findings.mjs write --skill security-audit`; it writes `.skribly/findings/security-audit.json` for the person, CI and Skribly Agent.
- End with the top 3 actions in order. Note what was not covered (e.g. infrastructure, runtime config).
