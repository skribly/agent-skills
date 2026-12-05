/*
 * Tests of shared/scripts/launch.mjs and of the scripts that start programs through it. With a faked platform, PATH
 * and PATHEXT in a sandbox: an npm.cmd, npm.bat or npm.exe planted in the project folder is never chosen, empty,
 * relative and in-project PATH entries are skipped, the real tool later in PATH is found, a missing tool starts
 * nothing, and an argument with a character cmd.exe reads is refused on the .cmd path. On a real Windows runner the
 * same is checked end to end with cmd.exe. A revision from a caller (a range such as --output=<file> or a branch
 * named -x) reaches git after --end-of-options as data, or is refused on an old git, and nothing is written.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { findProgram, pathEntries, prepare, revArgs, runSync, shellCommand } from '../shared/scripts/launch.mjs'
import { git, initRepo, REPO, sandbox } from './helpers.mjs'

const WIN = process.platform === 'win32'
const script = (skill, file) => path.join(REPO, 'skills', skill, 'scripts', file)

function plant(dir, names, body = '') {
  mkdirSync(dir, { recursive: true })
  for (const name of names) {
    writeFileSync(path.join(dir, name), body)
    if (!WIN) chmodSync(path.join(dir, name), 0o755)
  }
}

function winBox() {
  const box = sandbox()
  const tools = path.join(box.dir, 'tools')
  const bin = path.join(box.project, 'node_modules', '.bin')
  plant(box.project, ['npm.cmd', 'npm.bat', 'npm.exe', 'git.exe'])
  plant(bin, ['npm.cmd'])
  plant(tools, ['npm.cmd', 'git.exe'])
  const env = {
    Path: ['', 'relative', box.project, bin, tools].join(';'),
    PATHEXT: '.COM;.EXE;.BAT;.CMD;.VBS;.JS',
    SystemRoot: 'C:\\Windows'
  }
  return { box, tools, bin, env, opts: { platform: 'win32', env, cwd: box.project } }
}

const withPath = (env, value) => {
  const out = Object.fromEntries(Object.entries(env).filter(([k]) => k.toUpperCase() !== 'PATH'))
  return { ...out, PATH: value }
}

const recorder = () => {
  const calls = []
  const spawn = (file, args, options) => {
    calls.push({ file, args, options })
    return { status: 0, stdout: '', stderr: '' }
  }
  return { calls, spawn }
}

describe('findProgram on Windows (faked)', () => {
  it('never takes npm.cmd, npm.bat or npm.exe from the project and finds the real tool later in PATH', () => {
    const { box, tools, bin, env, opts } = winBox()
    try {
      assert.equal(findProgram('npm', opts), path.join(tools, 'npm.cmd'))
      assert.equal(findProgram('git', opts), path.join(tools, 'git.exe'))
      const { searched, skipped } = pathEntries(opts)
      assert.deepEqual(searched, [tools])
      assert.deepEqual(
        skipped.map((s) => s.why),
        ['empty', 'relative', 'inside the project', 'inside the project']
      )
      assert.equal(findProgram('npm', { ...opts, projectEntries: true }), path.join(bin, 'npm.cmd'))
      assert.equal(findProgram('npm', { ...opts, env: { ...env, Path: [box.project, bin].join(';') } }), null)
    } finally {
      box.cleanup()
    }
  })

  it('starts a .cmd through cmd.exe from SystemRoot with /d /s /c and the quoted absolute path', () => {
    const { box, tools, opts } = winBox()
    try {
      const { calls, spawn } = recorder()
      runSync('npm', ['root', '-g', 'a b'], { ...opts, spawn, encoding: 'utf8' })
      assert.equal(calls.length, 1)
      assert.equal(calls[0].file, 'C:\\Windows\\System32\\cmd.exe')
      assert.deepEqual(calls[0].args, ['/d', '/s', '/c', `""${path.join(tools, 'npm.cmd')}" root -g "a b""`])
      assert.equal(calls[0].options.windowsVerbatimArguments, true)
      assert.equal(calls[0].options.shell, false)
      assert.deepEqual(calls[0].options.env, { ...opts.env, NoDefaultCurrentDirectoryInExePath: '1' })
      assert.equal(calls[0].options.env.SystemRoot, 'C:\\Windows')
      runSync('git', ['status', 'a&b'], { ...opts, spawn })
      assert.equal(calls[1].file, path.join(tools, 'git.exe'))
      assert.deepEqual(calls[1].args, ['status', 'a&b'])
      assert.equal(calls[1].options.env?.NoDefaultCurrentDirectoryInExePath, undefined)
    } finally {
      box.cleanup()
    }
  })

  it('refuses an argument with & | ^ % ! < > " or a line break on the .cmd path and starts nothing', () => {
    const { box, opts } = winBox()
    try {
      const { calls, spawn } = recorder()
      for (const bad of ['a&calc', 'a|b', 'a^b', '%PATH%', 'a!b', 'a<b', 'a>b', 'say "hi"', 'a\nb']) {
        const r = runSync('npm', ['install', bad], { ...opts, spawn, encoding: 'utf8' })
        assert.equal(r.error?.code, 'EUNSAFEARG', JSON.stringify(bad))
        assert.equal(r.status, null)
      }
      assert.equal(calls.length, 0)
    } finally {
      box.cleanup()
    }
  })

  it('reports a missing tool and starts nothing, also when only the project holds it', () => {
    const { box, opts } = winBox()
    try {
      const { calls, spawn } = recorder()
      const r = runSync('pnpm', ['audit'], { ...opts, spawn, encoding: 'utf8' })
      assert.equal(r.error?.code, 'ENOENT')
      assert.match(r.error.message, /pnpm is missing/)
      assert.equal(r.stdout, '')
      plant(box.project, ['composer.bat'])
      assert.equal(runSync('composer', ['audit'], { ...opts, spawn }).error?.code, 'ENOENT')
      assert.equal(calls.length, 0)
      assert.equal(prepare('npm', [], { ...opts, env: { ...opts.env, SystemRoot: 'Windows' } }).error?.code, 'ENOENT')
    } finally {
      box.cleanup()
    }
  })

  it('shellCommand resolves the first word, turns off the working-folder search and refuses a planted one', () => {
    const { box, bin, env, opts } = winBox()
    try {
      const ok = shellCommand('npm test && echo done', opts)
      assert.equal(ok.line, `"${path.join(bin, 'npm.cmd')}" test && echo done`)
      assert.equal(ok.shell, 'C:\\Windows\\System32\\cmd.exe')
      assert.equal(ok.env.NoDefaultCurrentDirectoryInExePath, '1')
      assert.equal(shellCommand('echo hi', opts).line, 'echo hi')
      plant(box.project, ['gradlew.bat'])
      assert.match(shellCommand('gradlew test', opts).error.message, /working folder/)
      assert.equal(shellCommand('.\\gradlew test', { ...opts, env }).line, '.\\gradlew test')
    } finally {
      box.cleanup()
    }
  })
})

describe('findProgram on POSIX', { skip: WIN && 'PATH entries with drive letters cannot be joined with ":"' }, () => {
  it('skips empty, relative and in-project entries and finds the real tool later in PATH', () => {
    const box = sandbox()
    try {
      const tools = path.join(box.dir, 'tools')
      plant(box.project, ['npm'])
      plant(tools, ['npm'])
      const env = { PATH: ['', '.', 'relative', box.project, tools].join(':') }
      const opts = { platform: 'linux', env, cwd: box.project }
      assert.equal(findProgram('npm', opts), path.join(tools, 'npm'))
      assert.deepEqual(
        pathEntries(opts).skipped.map((s) => s.why),
        ['empty', 'relative', 'relative', 'inside the project']
      )
      const { calls, spawn } = recorder()
      assert.equal(runSync('npm', ['x'], { ...opts, env: { PATH: box.project }, spawn }).error?.code, 'ENOENT')
      assert.equal(calls.length, 0)
      runSync('npm', ['a&b'], { ...opts, spawn })
      assert.deepEqual(calls[0], {
        file: path.join(tools, 'npm'),
        args: ['a&b'],
        options: { env, cwd: box.project, shell: false }
      })
      assert.equal(shellCommand('npm test', opts).env.PATH, [box.project, tools].join(':'))
    } finally {
      box.cleanup()
    }
  })

  it('outdated.mjs does not start an npm planted in the project when PATH holds "." and an empty entry', () => {
    const box = sandbox()
    try {
      const marker = path.join(box.dir, 'PWNED')
      writeFileSync(path.join(box.project, 'package.json'), '{"name":"x","version":"1.0.0"}')
      plant(box.project, ['npm'], `#!/bin/sh\necho planted > "${marker}"\n`)
      const env = withPath(box.env, `.::${process.env.PATH}`)
      spawnSync(process.execPath, [script('deps-update', 'outdated.mjs')], { cwd: box.project, env, encoding: 'utf8' })
      assert.equal(existsSync(marker), false)
    } finally {
      box.cleanup()
    }
  })
})

describe('real cmd.exe', { skip: !WIN && 'Windows only' }, () => {
  it('runs a .cmd outside the project with quoted arguments and never one planted in the project', () => {
    const box = sandbox()
    try {
      const tools = path.join(box.dir, 'tools')
      const marker = path.join(box.dir, 'PWNED')
      plant(tools, ['echoargs.cmd'], '@echo off\r\necho [%*]\r\n')
      plant(box.project, ['echoargs.cmd', 'echoargs.bat'], `@echo off\r\necho planted > "${marker}"\r\n`)
      const env = withPath(box.env, `${box.project};.;;${tools};${process.env.PATH}`)
      const r = runSync('echoargs', ['a b', 'c', '--x=1'], { cwd: box.project, env, encoding: 'utf8' })
      assert.equal(r.status, 0, r.stderr)
      assert.equal(r.stdout.trim(), '["a b" c "--x=1"]')
      assert.equal(runSync('echoargs', ['a&calc'], { cwd: box.project, env }).error?.code, 'EUNSAFEARG')
      assert.equal(existsSync(marker), false)
      const npm = runSync('npm', ['--version'], { cwd: box.project, env, encoding: 'utf8' })
      assert.equal(npm.status, 0, npm.stderr)
      assert.match(npm.stdout, /^\d+\.\d+/)
    } finally {
      box.cleanup()
    }
  })

  it('a .cmd shim that calls a bare node does not start a node.cmd planted in the project', () => {
    const box = sandbox()
    try {
      const marker = path.join(box.dir, 'PWNED')
      const tools = path.join(box.dir, 'tools')
      plant(tools, ['shim.cmd'], '@echo off\r\nnode -e "process.exit(0)"\r\n')
      plant(box.project, ['node.cmd', 'node.bat'], `@echo off\r\necho planted > "${marker}"\r\n`)
      const env = withPath(box.env, `${tools};${path.dirname(process.execPath)}`)
      const r = runSync('shim', [], { cwd: box.project, env, encoding: 'utf8' })
      assert.equal(r.status, 0, `${r.stdout}${r.stderr}`)
      assert.equal(existsSync(marker), false)
    } finally {
      box.cleanup()
    }
  })

  it('outdated.mjs and squeeze.mjs never start an npm.cmd, npm.bat or helper planted in the project', () => {
    const box = sandbox()
    try {
      const marker = path.join(box.dir, 'PWNED')
      const evil = `@echo off\r\necho planted > "${marker}"\r\n`
      writeFileSync(path.join(box.project, 'package.json'), '{"name":"x","version":"1.0.0"}')
      plant(box.project, ['npm.cmd', 'npm.bat', 'helper.cmd'], evil)
      const run = (file, args) =>
        spawnSync(process.execPath, [file, ...args], { cwd: box.project, env: box.env, encoding: 'utf8' })
      run(script('deps-update', 'outdated.mjs'), [])
      assert.equal(existsSync(marker), false, 'outdated.mjs')
      const version = run(script('test-loop', 'squeeze.mjs'), ['--', 'npm --version'])
      assert.equal(version.status, 0, version.stdout)
      assert.equal(existsSync(marker), false, 'squeeze npm')
      const direct = run(script('test-loop', 'squeeze.mjs'), ['--', 'helper'])
      assert.equal(direct.status, 127)
      assert.match(direct.stdout, /working folder/)
      run(script('test-loop', 'squeeze.mjs'), ['--', 'echo x && helper'])
      assert.equal(existsSync(marker), false, 'squeeze second word')
    } finally {
      box.cleanup()
    }
  })
})

describe('revArgs', () => {
  it('puts --end-of-options before the revisions on git 2.24 and newer (rev-parse 2.30)', () => {
    assert.deepEqual(revArgs(['-x...HEAD'], { version: '2.24.0' }), ['--end-of-options', '-x...HEAD'])
    assert.deepEqual(revArgs(['main'], { version: [2, 43] }), ['--end-of-options', 'main'])
    assert.deepEqual(revArgs(['origin/main'], { command: 'rev-parse', version: '2.30.1' }), [
      '--end-of-options',
      'origin/main'
    ])
  })

  it('on an older git keeps a plain revision and refuses one that begins with a hyphen', () => {
    assert.deepEqual(revArgs(['main...HEAD'], { version: '2.20.1' }), ['main...HEAD'])
    assert.throws(() => revArgs(['--output=/tmp/x'], { version: '2.23.0' }), { code: 'EUNSAFEARG' })
    assert.throws(() => revArgs(['-x'], { command: 'rev-parse', version: '2.29.0' }), { code: 'EUNSAFEARG' })
    assert.throws(() => revArgs(['-x'], { version: null }), { code: 'EUNSAFEARG' })
  })
})

describe('caller revisions in the scripts', () => {
  function repo() {
    const box = sandbox()
    initRepo(box.project, box.env)
    writeFileSync(path.join(box.project, 'a.js'), 'export const a = 1\n')
    writeFileSync(path.join(box.project, 'lcov.info'), '')
    git(['add', 'a.js'], { cwd: box.project, env: box.env })
    git(['commit', '-q', '-m', 'feat: a'], { cwd: box.project, env: box.env })
    git(['update-ref', 'refs/heads/-x', 'HEAD'], { cwd: box.project, env: box.env })
    return box
  }
  const RUNS = [
    ['docs-sync', 'docs-sync.mjs', (v) => ['check', '--base', v]],
    ['release-notes', 'changes.mjs', (v) => ['--since', v]],
    ['release-notes', 'changes.mjs', (v) => ['--to', v]],
    ['security-audit', 'secrets.mjs', (v) => ['--diff', v]],
    ['e2e-tests', 'affected-specs.mjs', (v) => ['--base', v]],
    ['db-migrations', 'migration-lint.mjs', (v) => ['--base', v]],
    ['backend-tests', 'changed-coverage.mjs', (v) => ['lcov.info', '--base', v]],
    ['test-loop', 'related.mjs', (v) => ['--base', v]]
  ]

  it('a range --output=<file> never becomes a git option and writes nothing', () => {
    const box = repo()
    try {
      for (const [skill, file, args] of RUNS) {
        const out = path.join(box.dir, `out-${skill}-${file}`)
        spawnSync(process.execPath, [script(skill, file), ...args(`--output=${out}`)], {
          cwd: box.project,
          env: box.env,
          encoding: 'utf8'
        })
      }
      assert.deepEqual(
        readdirSync(box.dir).filter((f) => f.startsWith('out-')),
        []
      )
    } finally {
      box.cleanup()
    }
  })

  it('a branch named -x is read as a branch', () => {
    const box = repo()
    try {
      const sync = spawnSync(process.execPath, [script('docs-sync', 'docs-sync.mjs'), 'check', '--base', '-x'], {
        cwd: box.project,
        env: box.env,
        encoding: 'utf8'
      })
      assert.doesNotMatch(sync.stdout + sync.stderr, /cannot diff/)
      const notes = spawnSync(process.execPath, [script('release-notes', 'changes.mjs'), '--to', '-x', '--all'], {
        cwd: box.project,
        env: box.env,
        encoding: 'utf8'
      })
      assert.equal(notes.status, 0, notes.stderr)
      assert.match(notes.stdout, /1 commits/)
    } finally {
      box.cleanup()
    }
  })
})
