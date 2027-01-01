/*
 * agent-skills update: finds the newest release tag of the repository this copy came from with `git ls-remote` (no
 * token for a public repository), moves a clean git checkout to it (fast-forward on a branch, a detached checkout
 * otherwise) and re-runs `sync` with the new code so every recorded install follows. A copy that npx or npm unpacked
 * gets the npx command to run instead, and a copy of Homebrew or Scoop (known by its folder) the command of that
 * package manager, unless a pre-release or another repository is asked for, which neither of them has. A checkout with local changes is never touched. The stable channel takes
 * vX.Y.Z tags, beta also takes vX.Y.Z-<pre> tags. Every line speaks the language of `--lang` (cli/lang/<lang>/update.json),
 * and the sync it runs is started in the same language.
 */

import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { packaged, REPO, samePath } from './paths.mjs'
import { fail, text } from './lang.mjs'
import { repositoryUrl } from './plugins.mjs'

export const CHANNELS = ['stable', 'beta']

const TAG_RE = /^v(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/

export function parseVersion(value) {
  const text = String(value).replace(/\+.*$/u, '')
  const m = TAG_RE.exec(text.startsWith('v') ? text : `v${text}`)
  if (!m) return null
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].split('.') : [] }
}

const UNKNOWN = { major: 0, minor: 0, patch: 0, pre: [] }

export function compareVersions(a, b) {
  const x = (typeof a === 'string' ? parseVersion(a) : a) ?? UNKNOWN
  const y = (typeof b === 'string' ? parseVersion(b) : b) ?? UNKNOWN
  for (const k of ['major', 'minor', 'patch']) if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1
  if (!x.pre.length || !y.pre.length) return x.pre.length === y.pre.length ? 0 : x.pre.length ? -1 : 1
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    if (x.pre[i] === undefined) return -1
    if (y.pre[i] === undefined) return 1
    const [p, q] = [x.pre[i], y.pre[i]]
    const [np, nq] = [/^\d+$/.test(p), /^\d+$/.test(q)]
    if (p === q) continue
    if (np && nq) return +p < +q ? -1 : 1
    if (np !== nq) return np ? -1 : 1
    return p < q ? -1 : 1
  }
  return 0
}

export function newestTag(tags, channel = 'stable') {
  let best = null
  for (const tag of tags) {
    const v = parseVersion(tag)
    if (!v || !tag.startsWith('v') || (channel === 'stable' && v.pre.length)) continue
    if (!best || compareVersions(v, best.v) > 0) best = { tag, v }
  }
  return best?.tag ?? null
}

function git(args, { cwd, env }) {
  const r = spawnSync('git', cwd ? ['-C', cwd, ...args] : args, {
    env: { ...env, GIT_TERMINAL_PROMPT: '0' },
    encoding: 'utf8'
  })
  if (r.error) throw fail('error.git', { reason: r.error.message })
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() }
}

export function remoteTags(url, env = process.env) {
  const r = git(['ls-remote', '--tags', '--refs', url], { env })
  if (!r.ok) throw new Error(`cannot list the tags of ${url}: ${r.err.split('\n')[0] || 'git ls-remote failed'}`)
  return r.out
    .split('\n')
    .map((line) => line.split('\t')[1] || '')
    .filter((ref) => ref.startsWith('refs/tags/'))
    .map((ref) => ref.slice('refs/tags/'.length))
}

const MANAGED = {
  homebrew: {
    folder: /\/Cellar\/agent-skills\/[^/]+\/libexec\/?$/,
    name: 'Homebrew',
    command: 'brew upgrade agent-skills'
  },
  scoop: {
    folder: /\/apps\/agent-skills\/(?:current|\d+\.\d+\.\d+[^/]*)\/?$/i,
    name: 'Scoop',
    command: 'scoop update agent-skills'
  }
}

export function installKind(repo, env = process.env) {
  const top = git(['rev-parse', '--show-toplevel'], { cwd: repo, env })
  if (top.ok && samePath(top.out, repo)) return 'git'
  const folder = String(repo).replaceAll('\\', '/')
  const manager = Object.keys(MANAGED).find((kind) => MANAGED[kind].folder.test(folder))
  return manager ?? (packaged(repo) ? 'package' : 'folder')
}

export function npxSpec(url, tag) {
  const github = /^(?:git\+)?(?:https:\/\/|ssh:\/\/git@|git@)github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url)
  return github ? `github:${github[1]}#${tag}` : `git+${url}#${tag}`
}

export function update({
  repo = REPO,
  channel = 'stable',
  remote,
  dryRun = false,
  merge = false,
  env = process.env,
  lang = 'en'
} = {}) {
  const say = text(lang)
  if (!CHANNELS.includes(channel)) throw new Error(say('update.channel', { first: CHANNELS[0], second: CHANNELS[1] }))
  const pkg = JSON.parse(readFileSync(path.join(repo, 'package.json'), 'utf8'))
  const kind = installKind(repo, env)
  let url = remote
  if (!url && kind === 'git') {
    const origin = git(['remote', 'get-url', 'origin'], { cwd: repo, env })
    if (origin.ok) url = origin.out
  }
  url ||= `${repositoryUrl(pkg)}.git`
  const lines = []
  const tag = newestTag(remoteTags(url, env), channel)
  if (!tag) return { code: 0, lines: [say('update.noTag', { channel, url, version: pkg.version })] }
  if (compareVersions(tag, pkg.version) <= 0)
    return { code: 0, lines: [say('update.upToDate', { version: pkg.version, channel, url, tag })] }
  lines.push(say('update.moving', { version: pkg.version, tag, channel, url }))
  const manager = MANAGED[kind]
  if (manager && !remote && !parseVersion(tag).pre.length) {
    lines.push(
      say('update.managed', { name: manager.name }),
      `  ${manager.command}`,
      `  agent-skills sync${merge ? ' --merge' : ''}`,
      say('update.managedNext', { name: manager.name, tag })
    )
    return { code: 0, lines, tag }
  }
  if (kind !== 'git') {
    lines.push(
      kind === 'package' ? say('update.package') : say('update.notGit', { repo }),
      `  npx -y ${npxSpec(url, tag)} sync${merge ? ' --merge' : ''}`,
      say('update.reapply')
    )
    return { code: 0, lines, tag }
  }
  const dirty = git(['status', '--porcelain'], { cwd: repo, env })
  if (!dirty.ok || dirty.out)
    return {
      code: 1,
      tag,
      lines: [...lines, say('update.dirty', { repo })]
    }
  const branch = git(['symbolic-ref', '-q', '--short', 'HEAD'], { cwd: repo, env })
  const how = branch.ok ? say('update.howBranch', { branch: branch.out, tag }) : say('update.howDetached', { tag })
  if (dryRun) {
    lines.push(say('update.dry', { tag, how }))
    return { code: 0, lines, tag }
  }
  const fetched = git(['fetch', '--no-tags', '--quiet', url, `refs/tags/${tag}:refs/tags/${tag}`], { cwd: repo, env })
  if (!fetched.ok) throw new Error(say('update.fetchFailed', { tag, url, error: fetched.err.split('\n')[0] }))
  if (branch.ok) {
    if (!git(['merge-base', '--is-ancestor', 'HEAD', tag], { cwd: repo, env }).ok)
      return {
        code: 1,
        tag,
        lines: [...lines, say('update.diverged', { branch: branch.out, tag, repo })]
      }
    const merged = git(['merge', '--ff-only', '--quiet', tag], { cwd: repo, env })
    if (!merged.ok) throw new Error(say('update.mergeFailed', { tag, error: merged.err.split('\n')[0] }))
  } else {
    const checkout = git(['checkout', '--quiet', '--detach', tag], { cwd: repo, env })
    if (!checkout.ok) throw new Error(say('update.checkoutFailed', { tag, error: checkout.err.split('\n')[0] }))
  }
  lines.push(say('update.moved', { repo, tag, how }))
  const command = [path.join(repo, 'cli', 'agent-skills.mjs'), 'sync', ...(merge ? ['--merge'] : [])]
  const sync = spawnSync(process.execPath, command, {
    env: { ...env, AGENT_SKILLS_LANG: lang },
    encoding: 'utf8'
  })
  lines.push(...`${sync.stdout || ''}${sync.stderr || ''}`.trimEnd().split('\n').filter(Boolean))
  return { code: sync.status ?? 1, lines, tag }
}
