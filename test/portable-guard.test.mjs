/*
 * Tests the wiring of the portable guard (W3-A-T24): `hooks install --portable-guard` copies
 * shared/scripts/guard.mjs to .agents/hooks/guard.mjs and points Claude Code, Codex, Gemini CLI and Cursor at that
 * copy. A second install changes nothing, uninstall removes only this guard, and the delete guard stays.
 */

import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  installGuard,
  installPortableGuard,
  PORTABLE_WIRING,
  portableGuardStatus,
  uninstallGuard,
  uninstallPortableGuard
} from '../cli/lib/agent-guard.mjs'
import { cli, sandbox } from './helpers.mjs'

const abs = (box, rel) => path.join(box.project, rel)
const read = (box, rel) => JSON.parse(readFileSync(abs(box, rel), 'utf8'))

describe('portable guard wiring (W3-A-T24)', () => {
  it('copies the guard and wires Claude Code, Codex, Gemini CLI and Cursor', () => {
    const box = sandbox()
    try {
      const first = installPortableGuard(box.project).lines.join('\n')
      assert.match(first, /copied \.agents\/hooks\/guard\.mjs/)
      assert.ok(existsSync(abs(box, '.agents/hooks/guard.mjs')))
      const claude = read(box, '.claude/settings.json').hooks.PreToolUse[0]
      assert.equal(claude.matcher, PORTABLE_WIRING.claude.entry.matcher)
      assert.match(claude.hooks[0].command, /hooks\/guard\.mjs" --agent claude$/)
      assert.equal(read(box, '.codex/hooks.json').hooks.PreToolUse[0].matcher, 'Bash|apply_patch')
      const gemini = read(box, '.gemini/settings.json').hooks.BeforeTool[0]
      assert.equal(gemini.matcher, 'replace|write_file|run_shell_command')
      assert.equal(gemini.hooks[0].timeout, 15000)
      const cursor = read(box, '.cursor/hooks.json')
      assert.equal(cursor.version, 1)
      assert.equal(cursor.hooks.preToolUse[0].failClosed, true)
      assert.match(cursor.hooks.preToolUse[0].command, /hooks\/guard\.mjs --agent cursor$/)
      const again = installPortableGuard(box.project).lines.join('\n')
      assert.match(again, /already wired claude/)
      assert.equal(read(box, '.claude/settings.json').hooks.PreToolUse.length, 1)
    } finally {
      box.cleanup()
    }
  })

  it('uninstalls only the portable guard and leaves the delete guard', () => {
    const box = sandbox()
    try {
      installGuard(box.project, { agents: ['claude', 'codex'] })
      installPortableGuard(box.project)
      uninstallPortableGuard(box.project)
      const commands = read(box, '.claude/settings.json')
        .hooks.PreToolUse.map((e) => e.hooks[0].command)
        .join('\n')
      assert.match(commands, /delete-guard\.mjs/)
      assert.doesNotMatch(commands, /hooks\/guard\.mjs/)
      assert.equal(existsSync(abs(box, '.agents/hooks/guard.mjs')), false)
      assert.ok(existsSync(abs(box, '.agents/hooks/delete-guard.mjs')))
      uninstallGuard(box.project)
    } finally {
      box.cleanup()
    }
  })

  it('reports status through the CLI in English and Polish', () => {
    const box = sandbox()
    try {
      const install = cli(['hooks', 'install', '--portable-guard', '--project', box.project], { env: box.env })
      assert.equal(install.code, 0, install.stderr)
      const status = cli(['hooks', 'status', '--portable-guard', '--project', box.project], { env: box.env })
      assert.equal(status.code, 0, status.stderr)
      assert.match(status.stdout, /portable guard/)
      assert.match(status.stdout, /claude, codex, gemini, cursor/)
      const pl = cli(['hooks', 'status', '--portable-guard', '--project', box.project, '--lang', 'pl'], {
        env: box.env
      })
      assert.match(pl.stdout, /przenośny strażnik/)
      assert.match(portableGuardStatus(box.project).line, /wired for claude, codex, gemini, cursor/)
    } finally {
      box.cleanup()
    }
  })
})
