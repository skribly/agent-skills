/*
 * Claude Code attribution settings (https://code.claude.com/docs/en/settings-reference#attribution):
 *   "attribution": { "commit": "", "pr": "" } hides the Co-Authored-By trailer and the PR footer.
 *   "includeCoAuthoredBy": false is the deprecated pre-2.0.62 key; set too, for older versions.
 * With --project, the settings file and its backup are checked with insideProject, so a link committed to a repository
 * never makes the command read or write a file outside the project.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { insideProject } from './json-file.mjs'
import { claudeHome } from './paths.mjs'

export const settingsFile = ({ project, env = process.env } = {}) =>
  project ? path.join(path.resolve(project), '.claude', 'settings.json') : path.join(claudeHome(env), 'settings.json')

function read(file) {
  if (!existsSync(file)) return {}
  const text = readFileSync(file, 'utf8').replace(/^﻿/, '')
  if (!text.trim()) return {}
  try {
    const data = JSON.parse(text)
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('not an object')
    return data
  } catch (error) {
    throw new Error(`${file} is not valid JSON (${error.message}); fix it by hand, nothing was changed`)
  }
}

export function attributionStatus(options) {
  if (options.project) {
    insideProject(options.project, path.join('.claude', 'settings.json'))
    insideProject(options.project, path.join('.claude', 'settings.json.bak-agent-skills'))
  }
  const file = settingsFile(options)
  const data = read(file)
  const a = data.attribution
  const off = a === false || (a && typeof a === 'object' && a.commit === '' && a.pr === '')
  return { file, off: Boolean(off), legacyOff: data.includeCoAuthoredBy === false, value: a }
}

export function setAttribution(state, { dryRun = false, ...options } = {}) {
  if (options.project) {
    insideProject(options.project, path.join('.claude', 'settings.json'))
    insideProject(options.project, path.join('.claude', 'settings.json.bak-agent-skills'))
  }
  const file = settingsFile(options)
  const data = read(file)
  const next = { ...data }
  if (state === 'off') {
    const current = typeof data.attribution === 'object' && data.attribution ? data.attribution : {}
    next.attribution = { ...current, commit: '', pr: '' }
    next.includeCoAuthoredBy = false
  } else {
    if (next.attribution && typeof next.attribution === 'object') {
      const rest = { ...next.attribution }
      if (rest.commit === '') delete rest.commit
      if (rest.pr === '') delete rest.pr
      if (Object.keys(rest).length) next.attribution = rest
      else delete next.attribution
    } else if (next.attribution === false) {
      delete next.attribution
    }
    if (next.includeCoAuthoredBy === false) delete next.includeCoAuthoredBy
  }
  const changed = JSON.stringify(next) !== JSON.stringify(data)
  if (changed && !dryRun) {
    mkdirSync(path.dirname(file), { recursive: true })
    if (existsSync(file) && !existsSync(`${file}.bak-agent-skills`)) copyFileSync(file, `${file}.bak-agent-skills`)
    writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`)
  }
  return { file, changed }
}
