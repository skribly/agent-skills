---
name: agent-config-audit
description: Audits the agent configuration of a repository, namely the MCP server files (.mcp.json, .cursor/mcp.json, .vscode/mcp.json, .gemini/settings.json), the permission and hook settings of Claude Code, Codex and Gemini CLI, and the size and reach of AGENTS.md, CLAUDE.md and GEMINI.md, for literal secrets, unpinned MCP servers, plain HTTP, allow-everything permissions, hooks that run downloaded code and stale instructions, and reports each finding with severity and a concrete fix. Read-only. Use for "/agent-config-audit", "$agent-config-audit", "audit the agent config", "is our .mcp.json safe?", "check the Claude settings", before committing agent settings or after cloning a repository with them.
license: MIT
compatibility: Requires Node.js 20+; no network access.
metadata:
  title: Agent config audit
  category: audit
  tags: security, mcp, agents, permissions, hooks
  loads: reference/checks.md
  version: 0.4.0
---

# Agent config audit

Project first: read `.skribly/project.json` and `.skribly/lessons.md` when they exist; their commands, conventions and lessons win over the detection below. No profile: detect as below and suggest the `project` skill once.

Read-only: report and propose fixes, do not change a file unless the user asks. Never print a secret; name the key and its length.

## 1. Scan (script, not eyes)

`node scripts/config-scan.mjs [project] [--json]` (path relative to this file) checks the files of [reference/checks.md](reference/checks.md) and prints one line per finding: severity, file and line, rule, what is wrong and the fix. Exit 1 means at least one finding at medium or above.

## 2. Read what the script cannot judge

For each file the scan names, and for agent files it does not know (another agent's settings, a hook script, a plugin manifest):

- Is every MCP server known and needed? An unknown package or host is a question for the user, not a guess.
- Does a hook or a script it calls send data off the machine, change git history or delete files?
- Do AGENTS.md, CLAUDE.md and GEMINI.md agree with each other and with the code (commands that exist, paths that exist)? A contradiction is a finding.
- Is `.claude/settings.local.json` or another personal file tracked by git? It belongs in `.gitignore`.

## 3. Report

| Sev | Where | Issue | Evidence | Fix |
|---|---|---|---|---|
| high | .mcp.json:7 | literal token in env | `GITHUB_TOKEN` (40 characters) | use `${GITHUB_TOKEN}`, rotate the token |

- Severity: critical (a live secret or a hook that runs remote code now), high, medium, low, info.
- A committed secret must be rotated; removing it from the file does not remove it from git history.
- End with the top 3 actions in order and what was not covered (user-scope settings in the home folder, the agents' own defaults).
