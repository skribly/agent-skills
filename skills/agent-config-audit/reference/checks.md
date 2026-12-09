# Checks of config-scan.mjs

| Rule | Files | Severity | What it flags |
|---|---|---|---|
| `mcp-inline-secret` | `.mcp.json`, `.cursor/mcp.json`, `.vscode/mcp.json`, `.gemini/settings.json`, `.roo/mcp.json` | high | an `env` or `headers` value, or an argument, under a key such as token, secret, password or api key that is a literal, not a reference such as `${VAR}` |
| `mcp-unpinned` | the MCP files | medium | a server started with `npx`, `bunx`, `pnpx` or `uvx` without a version, so a new release runs unseen |
| `mcp-plain-http` | the MCP files | medium | a remote server URL over `http:` that is not localhost |
| `mcp-bad-url`, `mcp-json` | the MCP files | low | a URL or a file that does not parse |
| `bypass-permissions` | `.claude/settings.json`, `.claude/settings.local.json` | high | `permissions.defaultMode` is `bypassPermissions` |
| `allow-any-command` | the Claude settings | high | an allow rule of `Bash`, `Bash(*)` or `*` |
| `no-deny` | the Claude settings | low | allow rules without a deny rule for `.env` files and secrets |
| `all-project-mcp` | the Claude and Gemini settings | medium | `enableAllProjectMcpServers: true` |
| `hook-remote-code` | the Claude and Gemini settings | high | a hook that pipes `curl` or `wget` into a shell |
| `codex-full-access` | `.codex/config.toml` | high with `approval_policy = "never"`, else medium | `sandbox_mode = "danger-full-access"` |
| `codex-inline-secret` | `.codex/config.toml` | high | a literal value under a secret-like key |
| `long-instructions` | `AGENTS.md`, `CLAUDE.md`, `GEMINI.md` | low | more than 300 lines loaded into every session |
| `no-agents-md` | the instruction files | info | a vendor file without `AGENTS.md`, so other agents see no instructions |

A value counts as a reference, not a secret, when it is shorter than 8 characters or starts with `${`, `$NAME`, `env:`,
`op://`, a placeholder in angle brackets, or `your-`.
