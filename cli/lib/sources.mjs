/*
 * Third-party skill sources for `agent-skills install <source>`: a local folder, `owner/repo` on GitHub or an
 * https:// Git URL. A repository is cloned shallow (`git clone --depth 1`, arguments as an array, a `--` before the
 * URL) into a temporary folder that `cleanup` removes. The clone runs no hook (an empty core.hooksPath), no
 * submodule, no LFS download and no fsmonitor, speaks only https, checks symbolic links out as plain files, and is
 * refused when it holds more than CLONE_LIMITS (5,000 files or 50 MB outside .git). Skills are found where the `skills` CLI looks: the folder itself
 * when it holds a SKILL.md, else `skills/`, `skills/<group>/`, `.agents/skills/`, `.claude/skills/` and the top
 * level; a skill whose `name` is not lowercase kebab-case (it becomes a folder name) is left out with a note. Every
 * found skill is scanned (skill-scan.mjs) before anything is installed; the caller refuses errors unless the person
 * passed --accept-risk. The lock source is `owner/repo` (sourceType github), the URL (git) or the folder (local).
 * The clone does not read the person's global git config: it gets a temporary one with only their `credential.*`
 * entries (so a private repository still signs in), and no system config, so `url.<x>.insteadOf` rewrites, proxies
 * and other settings do not apply. The 120 s timeout bounds the clone; the size limit is checked after it.
 */

import { spawnSync } from 'node:child_process'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { scanSkills } from './skill-scan.mjs'
import { loadSkill, NAME_RE } from './skills.mjs'

const OWNER_REPO = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}\/[A-Za-z0-9_.-]{1,100}$/

export function parseSource(value) {
  const text = String(value || '').trim()
  if (!text) throw new Error('missing source')
  if (text.startsWith('-')) throw new Error(`a source cannot start with "-": ${text}`)
  if (existsSync(text) && statSync(text).isDirectory())
    return { kind: 'local', dir: path.resolve(text), lock: { source: path.resolve(text), sourceType: 'local' } }
  if (text.startsWith('https://')) {
    let url
    try {
      url = new URL(text)
    } catch {
      throw new Error(`not a valid URL: ${text}`)
    }
    if (url.username || url.password) throw new Error('a source URL must not carry credentials')
    const parts = url.pathname
      .replace(/\.git$/, '')
      .split('/')
      .filter(Boolean)
    const ownerRepo = url.hostname === 'github.com' && parts.length === 2 ? parts.join('/') : null
    return {
      kind: 'git',
      url: url.toString(),
      lock: ownerRepo
        ? { source: ownerRepo, sourceType: 'github' }
        : { source: url.toString(), sourceUrl: url.toString(), sourceType: 'git' }
    }
  }
  if (OWNER_REPO.test(text) && !text.includes('..'))
    return { kind: 'git', url: `https://github.com/${text}.git`, lock: { source: text, sourceType: 'github' } }
  throw new Error(`unknown source ${text} (a folder, owner/repo or an https:// Git URL)`)
}

const hasSkill = (dir) => existsSync(path.join(dir, 'SKILL.md'))
const subdirs = (dir) => {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules')
      .map((e) => path.join(dir, e.name))
  } catch {
    return []
  }
}

export function discoverSkills(root) {
  if (hasSkill(root)) return [root]
  const found = new Set()
  const bases = ['skills', '.agents/skills', '.claude/skills'].map((b) => path.join(root, ...b.split('/')))
  for (const base of bases)
    for (const d of subdirs(base)) {
      if (hasSkill(d)) found.add(d)
      else for (const inner of subdirs(d)) if (hasSkill(inner)) found.add(inner)
    }
  if (!found.size) for (const d of subdirs(root)) if (hasSkill(d)) found.add(d)
  return [...found].sort()
}

export function loadSource(dir) {
  const skills = []
  const notes = []
  for (const d of discoverSkills(dir)) {
    let skill
    try {
      skill = loadSkill(d)
    } catch (error) {
      notes.push(`${path.relative(dir, d) || '.'}: unreadable SKILL.md (${error.message})`)
      continue
    }
    if (typeof skill.name !== 'string' || !NAME_RE.test(skill.name) || skill.name.length > 64) {
      notes.push(`${path.relative(dir, d) || '.'}: name is not lowercase kebab-case, left out`)
      continue
    }
    if (skills.some((s) => s.name === skill.name)) {
      notes.push(`${path.relative(dir, d)}: a second skill named ${skill.name}, left out`)
      continue
    }
    skills.push({
      ...skill,
      invocation: skill.invocation === 'manual' ? 'manual' : 'auto',
      relPath: path.relative(dir, d)
    })
  }
  return { skills, notes }
}

export const CLONE_LIMITS = { files: 5000, bytes: 50 * 1024 * 1024 }

export function cloneArgs(url, dest, hooks) {
  const config = [
    `core.hooksPath=${hooks}`,
    'core.symlinks=false',
    'core.fsmonitor=false',
    'protocol.allow=never',
    'protocol.https.allow=always',
    'submodule.recurse=false'
  ]
  return [
    ...config.flatMap((c) => ['-c', c]),
    'clone',
    '--depth',
    '1',
    '--single-branch',
    '--no-tags',
    '--no-recurse-submodules',
    '--quiet',
    '--',
    url,
    dest
  ]
}

export function treeSize(dir, limits = CLONE_LIMITS) {
  let files = 0
  let bytes = 0
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name === '.git') continue
      const st = lstatSync(path.join(d, name))
      if (st.isDirectory()) walk(path.join(d, name))
      else {
        files++
        bytes += st.size
      }
      if (files > limits.files || bytes > limits.bytes) return
    }
  }
  walk(dir)
  return { files, bytes, over: files > limits.files || bytes > limits.bytes }
}

export function credentialConfig(file, { env = process.env, git = 'git' } = {}) {
  writeFileSync(file, '')
  const r = spawnSync(git, ['config', '--global', '--null', '--get-regexp', '^credential\\.'], {
    env,
    encoding: 'utf8'
  })
  const entries = (r.status === 0 ? r.stdout : '').split('\0').filter(Boolean)
  for (const entry of entries) {
    const [key, ...rest] = entry.split('\n')
    spawnSync(git, ['config', '--file', file, '--add', key, rest.join('\n')], { env, encoding: 'utf8' })
  }
  return entries.length
}

export function fetchSource(value, { env = process.env, git = 'git', limits = CLONE_LIMITS } = {}) {
  const parsed = parseSource(value)
  if (parsed.kind === 'local') return { ...parsed, cleanup: () => {} }
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'agent-skills-source-'))
  const dest = path.join(tmp, 'repo')
  const hooks = path.join(tmp, 'no-hooks')
  mkdirSync(hooks)
  const globalConfig = path.join(tmp, 'gitconfig')
  credentialConfig(globalConfig, { env, git })
  const r = spawnSync(git, cloneArgs(parsed.url, dest, hooks), {
    env: {
      ...env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_LFS_SKIP_SMUDGE: '1',
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: globalConfig
    },
    encoding: 'utf8',
    timeout: 120000
  })
  const cleanup = () => rmSync(tmp, { recursive: true, force: true })
  if (r.status !== 0) {
    cleanup()
    throw new Error(`git clone ${parsed.url} failed: ${(r.stderr || r.error?.message || '').trim().split('\n')[0]}`)
  }
  const size = treeSize(dest, limits)
  if (size.over) {
    cleanup()
    throw new Error(
      `${parsed.url} is over the limit of ${limits.files} files or ${Math.round(limits.bytes / 1048576)} MB; nothing was installed`
    )
  }
  return { ...parsed, dir: dest, cleanup }
}

export function prepareSource(value, options = {}) {
  const fetched = fetchSource(value, options)
  try {
    const { skills, notes } = loadSource(fetched.dir)
    if (!skills.length) throw new Error(`no skill (a folder with SKILL.md) found in ${value}`)
    const findings = scanSkills(skills.map((s) => s.dir))
    return { ...fetched, skills, notes, findings }
  } catch (error) {
    fetched.cleanup()
    throw error
  }
}
