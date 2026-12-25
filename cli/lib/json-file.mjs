/*
 * Reads and writes the JSON settings files of coding agents (.claude/settings.json, .gemini/settings.json,
 * .codex/hooks.json, opencode.json and their like) for the commands that merge entries into them. A file that is not
 * a JSON object stops the command with a message and is never overwritten; the first write keeps a
 * <file>.bak-agent-skills copy, never through a link that already has that name. Every path is checked to stay inside
 * the project folder, symbolic links included.
 */

import {
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'

const isLink = (p) => {
  try {
    return lstatSync(p).isSymbolicLink()
  } catch {
    return false
  }
}

export function insideProject(project, relative) {
  const root = realpathSync(path.resolve(project))
  const file = path.resolve(root, relative)
  const rel = path.relative(root, file)
  if (!rel || rel.split(path.sep)[0] === '..' || path.isAbsolute(rel))
    throw new Error(`${relative} is outside the project`)
  let dir = root
  for (const part of rel.split(path.sep)) {
    dir = path.join(dir, part)
    if (isLink(dir)) throw new Error(`${path.relative(root, dir)} is a symbolic link; refused, nothing was changed`)
  }
  return file
}

export function readJsonObject(file) {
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

function keepFirst(file) {
  try {
    copyFileSync(file, `${file}.bak-agent-skills`, constants.COPYFILE_EXCL)
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
  }
}

export function writeJsonObject(file, data) {
  mkdirSync(path.dirname(file), { recursive: true })
  if (existsSync(file)) keepFirst(file)
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)
}

export const objectAt = (data, key) =>
  data[key] && typeof data[key] === 'object' && !Array.isArray(data[key]) ? data[key] : (data[key] = {})
