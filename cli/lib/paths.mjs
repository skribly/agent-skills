/*
 * This module defines repository, configuration, home, and display path helpers.
 * The command line tools use these helpers to resolve agent settings and installation records.
 */

import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { configDir, homeDir } from '../../skills/task/scripts/lib/credentials.mjs'

export { configDir, homeDir }

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

export const claudeHome = (env = process.env) =>
  env.CLAUDE_CONFIG_DIR ? path.resolve(env.CLAUDE_CONFIG_DIR) : path.join(homeDir(env), '.claude')
export const xdgConfig = (env = process.env) => env.XDG_CONFIG_HOME || path.join(homeDir(env), '.config')
export const devinConfig = (env = process.env) =>
  process.platform === 'win32' && env.APPDATA ? path.join(env.APPDATA, 'devin') : path.join(xdgConfig(env), 'devin')
export const recordFile = (env = process.env) => path.join(configDir(env), 'installs.json')

export const packaged = (repo = REPO) => path.resolve(repo).split(path.sep).includes('node_modules')

export const toPosix = (p) => p.split(path.sep).join('/')

export function display(p, { root, home } = {}) {
  if (root && (p === root || p.startsWith(root + path.sep))) return toPosix(path.relative(root, p)) || '.'
  if (home && (p === home || p.startsWith(home + path.sep))) return `~/${toPosix(path.relative(home, p))}`
  return toPosix(p)
}
