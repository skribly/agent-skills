/*
 * OpenCode plugin of the agent-skills delete guard. `agent-skills hooks install --agent-guard` copies it into
 * .opencode/plugins/ of a project, next to the guard in .agents/hooks/delete-guard.mjs, which it imports by a relative
 * path. Before OpenCode runs a shell command it asks the guard; a dangerous delete is stopped with the reason, which
 * tells the agent to ask the person to confirm the command or to run it themselves.
 * One default export serves both plugin APIs (opencode.ai/docs/build/plugins/migrate-v1): OpenCode 1.18.29 and newer
 * load the V1 object (an `id` and `server()` returning the `tool.execute.before` hook, called with
 * `{ tool }, { args }`), and the V2 API calls `setup(ctx)`, where `ctx.tool.hook("execute.before")` gets one event
 * with `tool` and `input`. `Plugin.define` of @opencode/plugin returns its argument, so a plain object needs no package.
 * The shell tool is `bash` (kept by OpenCode until 2.0); `shell` is accepted for the rename. A shell call without a
 * readable command is stopped too (fail closed, like the hook of the other agents).
 */

import { UNREADABLE, check } from '../../.agents/hooks/delete-guard.mjs'

const SHELL = new Set(['bash', 'shell'])

function guard(tool, args, directory) {
  if (!SHELL.has(String(tool ?? '').toLowerCase())) return
  const input = args && typeof args === 'object' ? args : {}
  if (typeof input.command !== 'string' && !Array.isArray(input.command)) throw new Error(UNREADABLE)
  const reason = check(input.command, { cwd: input.workdir || directory || process.cwd() })
  if (reason) throw new Error(reason)
}

export default {
  id: 'agent-skills-delete-guard',
  async server({ directory } = {}) {
    return {
      'tool.execute.before': async (input, output) => guard(input?.tool, output?.args, directory)
    }
  },
  async setup(ctx) {
    const directory = ctx?.location?.directory
    await ctx.tool.hook('execute.before', (event) => guard(event?.tool, event?.input, directory))
  }
}
