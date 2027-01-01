/*
 * Tests of agent-skills update against a local bare repository with release tags: dry run, a checkout with local
 * changes left alone, a fast-forward to the newest stable tag followed by sync, the beta channel, a copy outside git
 * that gets the npx command, a copy of Homebrew or Scoop that gets theirs, the same lines in Polish with --lang pl, and the version and tag helpers.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, lstatSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { compareVersions, installKind, newestTag, npxSpec, update } from '../cli/lib/update.mjs'
import { git, initRepo, REPO, sandbox } from './helpers.mjs'

const PARTS = ['cli', 'shared', 'templates', 'schema', 'package.json', 'skills/task', 'skills/commit']

function setVersion(dir, version) {
  const file = path.join(dir, 'package.json')
  const pkg = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, `${JSON.stringify({ ...pkg, version }, null, 2)}\n`)
}

const updateWords = (lang) => JSON.parse(readFileSync(path.join(REPO, 'cli', 'lang', lang, 'update.json'), 'utf8'))

describe('agent-skills update', () => {
  it('has the same update keys in English and Polish', () => {
    assert.deepEqual(Object.keys(updateWords('pl')).sort(), Object.keys(updateWords('en')).sort())
  })

  let box, src, bare, clone
  const run = (repo, ...args) =>
    spawnSync(process.execPath, [path.join(repo, 'cli', 'agent-skills.mjs'), ...args], {
      env: box.env,
      encoding: 'utf8'
    })
  const version = (dir) => JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).version
  const release = (v) => {
    setVersion(src, v)
    git(['commit', '-q', '-am', `chore(release): ${v}`], { cwd: src, env: box.env })
    git(['tag', `v${v}`], { cwd: src, env: box.env })
  }

  before(() => {
    box = sandbox()
    src = path.join(box.dir, 'src')
    for (const part of PARTS) cpSync(path.join(REPO, part), path.join(src, part), { recursive: true })
    setVersion(src, '1.0.0')
    initRepo(src, box.env)
    git(['add', '-A'], { cwd: src, env: box.env })
    git(['commit', '-q', '-m', 'chore: 1.0.0'], { cwd: src, env: box.env })
    git(['tag', 'v1.0.0'], { cwd: src, env: box.env })
    bare = path.join(box.dir, 'remote.git')
    git(['clone', '-q', '--bare', src, bare], { env: box.env })
    clone = path.join(box.dir, 'agent-skills')
    git(['clone', '-q', bare, clone], { env: box.env })
    const installed = run(clone, 'install', '--target', 'claude', '--skills', 'task')
    assert.equal(installed.status, 0, installed.stdout + installed.stderr)
    release('1.1.0')
    release('1.2.0-beta.1')
    git(['push', '-q', bare, 'main', '--tags'], { cwd: src, env: box.env })
  })

  after(() => box.cleanup())

  it('--dry-run names the newest stable tag and changes nothing', () => {
    const r = run(clone, 'update', '--dry-run')
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.stdout, /agent-skills 1\.0\.0 -> v1\.1\.0 \(stable, /)
    assert.match(r.stdout, /Dry run: would fetch v1\.1\.0, fast-forward main to v1\.1\.0/)
    assert.equal(version(clone), '1.0.0')
  })

  it('speaks Polish with --lang pl or AGENT_SKILLS_LANG=pl', () => {
    const r = run(clone, 'update', '--dry-run', '--lang', 'pl')
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.stdout, /Próba: pobrałoby v1\.1\.0, przesunięcie main do v1\.1\.0 \(fast-forward\)/)
    const bad = run(clone, 'update', '--channel', 'nightly', '--lang', 'pl')
    assert.match(bad.stderr, /--channel musi być stable albo beta/)
    assert.equal(version(clone), '1.0.0')
  })

  it('leaves a checkout with local changes alone', () => {
    const stray = path.join(clone, 'notes.txt')
    writeFileSync(stray, 'mine\n')
    try {
      const r = run(clone, 'update')
      assert.equal(r.status, 1)
      assert.match(r.stdout, /Not updated: .* has local changes/)
      assert.equal(version(clone), '1.0.0')
    } finally {
      rmSync(stray)
    }
  })

  it('fast-forwards to the newest stable tag and re-runs sync', () => {
    const r = run(clone, 'update')
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.stdout, /Moved .* to v1\.1\.0 \(fast-forward main to v1\.1\.0\)/)
    assert.match(r.stdout, /skills\/task/)
    assert.equal(version(clone), '1.1.0')
    assert.equal(
      git(['rev-parse', 'HEAD'], { cwd: clone, env: box.env }),
      git(['rev-parse', 'v1.1.0^{commit}'], { cwd: src, env: box.env })
    )
    assert.ok(lstatSync(path.join(box.home, '.claude', 'skills', 'task')).isSymbolicLink())
  })

  it('says up to date when no newer stable tag exists', () => {
    const r = run(clone, 'update')
    assert.equal(r.status, 0)
    assert.match(r.stdout, /agent-skills 1\.1\.0 is up to date \(newest stable tag in .*: v1\.1\.0\)/)
    const pl = spawnSync(process.execPath, [path.join(clone, 'cli', 'agent-skills.mjs'), 'update'], {
      env: { ...box.env, AGENT_SKILLS_LANG: 'pl' },
      encoding: 'utf8'
    })
    assert.match(pl.stdout, /agent-skills 1\.1\.0 jest aktualne \(najnowszy tag kanału stable w .*: v1\.1\.0\)/)
  })

  it('--channel beta takes a pre-release tag', () => {
    const r = run(clone, 'update', '--channel', 'beta')
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.equal(version(clone), '1.2.0-beta.1')
    assert.equal(run(clone, 'update', '--channel', 'nightly').status, 1)
  })

  it('a copy outside git prints the npx command instead of changing itself', () => {
    const copy = path.join(box.dir, 'cache', 'node_modules', 'agent-skills')
    for (const part of PARTS) cpSync(path.join(src, part), path.join(copy, part), { recursive: true })
    setVersion(copy, '1.0.0')
    const r = run(copy, 'update', '--remote', bare)
    assert.equal(r.status, 0, r.stdout + r.stderr)
    assert.match(r.stdout, /unpacked by npx or npm/)
    assert.ok(r.stdout.includes(`npx -y git+${bare}#v1.1.0 sync`), r.stdout)
    assert.equal(version(copy), '1.0.0')
  })

  it('names the command of Homebrew or Scoop for a copy that one of them installed', () => {
    const managed = {
      'brew upgrade agent-skills': ['homebrew', 'Cellar', 'agent-skills', '1.0.0', 'libexec'],
      'scoop update agent-skills': ['scoop', 'apps', 'agent-skills', 'current']
    }
    for (const [command, parts] of Object.entries(managed)) {
      const copy = path.join(box.dir, ...parts)
      mkdirSync(copy, { recursive: true })
      const pkg = { version: '1.0.0', repository: { url: bare.replace(/\.git$/, '') } }
      writeFileSync(path.join(copy, 'package.json'), JSON.stringify(pkg))
      const lines = (options) => update({ repo: copy, env: box.env, ...options }).lines
      assert.deepEqual(lines().slice(2, 4), [`  ${command}`, '  agent-skills sync'])
      assert.equal(lines({ merge: true })[3], '  agent-skills sync --merge')
      assert.doesNotMatch(lines().join('\n'), /npx/)
      assert.match(lines({ lang: 'pl' }).join('\n'), /Tę kopię zainstalował (Homebrew|Scoop)/)
      assert.match(lines({ channel: 'beta' }).join('\n'), /npx -y .*#v1\.2\.0-beta\.1 sync/)
      assert.match(lines({ remote: bare }).join('\n'), /npx -y .*#v1\.1\.0 sync/)
    }
    assert.equal(installKind('C:\\Users\\me\\scoop\\apps\\agent-skills\\0.7.0', box.env), 'scoop')
    assert.equal(installKind('/home/linuxbrew/.linuxbrew/Cellar/agent-skills/0.7.0/libexec', box.env), 'homebrew')
    assert.equal(installKind('/srv/apps/agent-skills/checkout', box.env), 'folder')
    assert.equal(installKind(clone, box.env), 'git')
  })
})

describe('version and tag helpers', () => {
  it('orders versions with pre-releases below their release', () => {
    assert.equal(compareVersions('1.2.0-beta.1', '1.2.0'), -1)
    assert.equal(compareVersions('1.2.0-beta.10', '1.2.0-beta.9'), 1)
    assert.equal(compareVersions('v0.10.0', '0.9.9'), 1)
    assert.equal(compareVersions('1.0.0', 'v1.0.0'), 0)
    assert.equal(compareVersions('1.2.0+build.7', '1.2.0'), 0)
    assert.equal(compareVersions('v1.0.0', '1.0'), 1)
    assert.equal(compareVersions('', 'v0.0.1'), -1)
    assert.equal(compareVersions('nonsense', undefined), 0)
  })

  it('picks the newest tag of a channel and ignores other tags', () => {
    const tags = ['v0.3.0', 'v0.4.0', 'v0.5.0-beta.2', 'latest', 'v0.4', 'release-1.0.0']
    assert.equal(newestTag(tags, 'stable'), 'v0.4.0')
    assert.equal(newestTag(tags, 'beta'), 'v0.5.0-beta.2')
    assert.equal(newestTag(['nightly'], 'stable'), null)
  })

  it('writes the npx spec for GitHub and other remotes', () => {
    assert.equal(npxSpec('https://github.com/skribly/agent-skills.git', 'v0.4.0'), 'github:skribly/agent-skills#v0.4.0')
    assert.equal(npxSpec('git@github.com:fork/agent-skills.git', 'v1.0.0'), 'github:fork/agent-skills#v1.0.0')
    assert.equal(
      npxSpec('https://git.example.com/a/agent-skills.git', 'v1.0.0'),
      'git+https://git.example.com/a/agent-skills.git#v1.0.0'
    )
  })
})
