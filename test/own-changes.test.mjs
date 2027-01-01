/*
 * Tests of keeping own changes to an installed skill: `sync --merge` (and `install --merge`) joins the person's text
 * with the new version, leaves a skill whole where both changed the same place and names the file and the line, keeps
 * the person's text there with --mine, never writes through a symbolic link, and finds the starting version in the git
 * history when no copy of it was kept; `diff` shows both sides and speaks Polish. A small library in the sandbox plays
 * the part of the two versions.
 */

import assert from 'node:assert/strict'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, it } from 'node:test'
import { install, readRecord, sync, uninstall } from '../cli/lib/installer.mjs'
import { text, words } from '../cli/lib/lang.mjs'
import { formatOwnChanges, ownChanges } from '../cli/lib/own-changes.mjs'
import { basesDir } from '../cli/lib/paths.mjs'
import { lockStatus } from '../cli/lib/skills-lock.mjs'
import { cli, git, initRepo, sandbox } from './helpers.mjs'

const LINES = Array.from({ length: 12 }, (_, i) => `Step ${i + 1}: do it.`)

describe('own changes to an installed skill', () => {
  let box, library, dir

  const skillText = (version, lines = LINES, more = '') =>
    `---\nname: demo\ndescription: Shows a thing. Use when asked for a demo.\nlicense: MIT\nmetadata:\n${more}  version: "${version}"\n---\n\n# Demo\n\n${lines.join('\n')}\n`
  const lib = (rel) => path.join(library, 'skills', 'demo', rel)
  const own = (rel) => path.join(dir, rel)
  const read = (file) => readFileSync(file, 'utf8')
  const replace = (file, from, to) => {
    assert.ok(read(file).includes(from), `${file} has ${from}`)
    writeFileSync(file, read(file).replace(from, to))
  }
  const put = (options = {}) =>
    install({ repo: library, targets: ['claude'], scope: 'project', project: box.project, env: box.env, ...options })
  const again = (options = {}) => sync({ repo: library, env: box.env, ...options })[0]
  const newVersion = (change = () => {}) => {
    replace(lib('SKILL.md'), '"1.0.0"', '"1.1.0"')
    replace(lib('SKILL.md'), 'Step 12: do it.', 'Step 12: do it, then check it.')
    writeFileSync(lib('reference/new.md'), 'New page.\n')
    change()
  }

  beforeEach(() => {
    box = sandbox()
    library = path.join(box.dir, 'library')
    dir = path.join(box.project, '.claude', 'skills', 'demo')
    mkdirSync(lib('reference'), { recursive: true })
    mkdirSync(lib('scripts'), { recursive: true })
    writeFileSync(lib('SKILL.md'), skillText('1.0.0'))
    writeFileSync(lib('reference/page.md'), 'First page.\n')
    writeFileSync(lib('scripts/run.mjs'), "console.log('run')\n")
  })
  afterEach(() => box.cleanup())

  it('gives a changed copy the new version and keeps the changes', () => {
    put()
    replace(own('SKILL.md'), 'Step 2: do it.', 'Step 2: do it our way.')
    writeFileSync(own('reference/ours.md'), 'Our page.\n')
    newVersion(() => {
      writeFileSync(lib('scripts/more.mjs'), "console.log('more')\n")
      chmodSync(lib('scripts/more.mjs'), 0o755)
      rmSync(lib('reference/page.md'))
    })
    const kept = again()
    assert.match(kept.lines.join('\n'), /! .*demo was changed by hand; kept \(agent-skills diff demo shows/)
    assert.doesNotMatch(read(own('SKILL.md')), /check it/)

    const dry = again({ merge: true, dryRun: true })
    assert.match(dry.lines.join('\n'), /~ .*updated, your changes stay \(SKILL\.md, reference\/ours\.md\)/)
    assert.doesNotMatch(read(own('SKILL.md')), /check it/)

    const joined = again({ merge: true })
    assert.equal(joined.conflicts, 0)
    assert.match(read(own('SKILL.md')), /version: "1\.1\.0"/)
    assert.match(read(own('SKILL.md')), /Step 2: do it our way\./)
    assert.match(read(own('SKILL.md')), /Step 12: do it, then check it\./)
    assert.equal(read(own('reference/ours.md')), 'Our page.\n')
    assert.equal(read(own('reference/new.md')), 'New page.\n')
    assert.equal(existsSync(own('reference/page.md')), false)
    if (process.platform !== 'win32') assert.ok(statSync(own('scripts/more.mjs')).mode & 0o100)
    assert.deepEqual(
      lockStatus(box.project).entries.map((e) => e.state),
      ['tracked']
    )

    const after = read(own('SKILL.md'))
    assert.match(again({ merge: true }).lines.join('\n'), /= .*your changes stay .*nothing new for it/)
    assert.equal(read(own('SKILL.md')), after)
    assert.match(again().lines.join('\n'), /! .*changed by hand; kept/)

    replace(lib('SKILL.md'), 'Step 7: do it.', 'Step 7: do it twice.')
    again({ merge: true })
    assert.match(read(own('SKILL.md')), /our way[\s\S]*do it twice[\s\S]*check it/)
  })

  it('leaves the whole skill as it was where both changed the same place, and --mine keeps the text there', () => {
    put()
    replace(own('SKILL.md'), 'Step 2: do it.', 'Step 2: ours.')
    rmSync(own('reference/page.md'))
    newVersion(() => {
      replace(lib('SKILL.md'), 'Step 2: do it.', 'Step 2: theirs.')
      writeFileSync(lib('reference/page.md'), 'First page, second edition.\n')
    })
    const before = read(own('SKILL.md'))
    const met = again({ merge: true })
    assert.equal(met.conflicts, 1)
    const line = before.split('\n').indexOf('Step 2: ours.') + 1
    assert.ok(
      met.lines.join('\n').includes(`SKILL.md (your line ${line}); reference/page.md (you deleted it)`),
      met.lines.join('\n')
    )
    assert.equal(read(own('SKILL.md')), before)
    assert.equal(existsSync(own('reference/new.md')), false)

    assert.equal(again({ merge: true, keepMine: true }).conflicts, 0)
    assert.match(read(own('SKILL.md')), /Step 2: ours\.[\s\S]*check it/)
    assert.doesNotMatch(read(own('SKILL.md')), /theirs|<<<<|>>>>/)
    assert.equal(existsSync(own('reference/page.md')), false)
    assert.equal(read(own('reference/new.md')), 'New page.\n')
  })

  it('joins after the person takes the new text at the place that met', () => {
    put()
    replace(own('SKILL.md'), 'Step 2: do it.', 'Step 2: ours.')
    replace(own('SKILL.md'), 'Step 6: do it.', 'Step 6: ours.')
    newVersion(() => replace(lib('SKILL.md'), 'Step 2: do it.', 'Step 2: theirs.'))
    assert.equal(again({ merge: true }).conflicts, 1)
    replace(own('SKILL.md'), 'Step 2: ours.', 'Step 2: theirs.')
    assert.equal(again({ merge: true }).conflicts, 0)
    assert.match(read(own('SKILL.md')), /Step 2: theirs\.[\s\S]*Step 6: ours\.[\s\S]*check it/)
  })

  it('never writes through a symbolic link', { skip: process.platform === 'win32' }, () => {
    put()
    const outside = path.join(box.dir, 'outside.md')
    writeFileSync(outside, 'Outside.\n')
    symlinkSync(outside, own('reference/new.md'))
    replace(own('SKILL.md'), 'Step 2: do it.', 'Step 2: ours.')
    newVersion()
    const met = again({ merge: true, keepMine: true })
    assert.equal(met.conflicts, 1)
    assert.match(met.lines.join('\n'), /reference\/new\.md \(a symbolic link or a folder stands there\)/)
    assert.equal(read(outside), 'Outside.\n')
    assert.doesNotMatch(read(own('SKILL.md')), /check it/)
  })

  it('keeps the fields of a manual-only skill out of the changes of the person', () => {
    writeFileSync(lib('SKILL.md'), skillText('1.0.0', LINES, '  invocation: manual\n'))
    put()
    assert.match(read(own('SKILL.md')), /disable-model-invocation: true/)
    replace(own('SKILL.md'), 'Step 2: do it.', 'Step 2: ours.')
    newVersion()
    const report = ownChanges({ skill: 'demo', repo: library, env: box.env })
    assert.doesNotMatch(report.copies[0].yours + report.copies[0].incoming, /^[-+]disable-model/m)
    assert.equal(again({ merge: true }).conflicts, 0)
    assert.match(read(own('SKILL.md')), /disable-model-invocation: true[\s\S]*Step 2: ours\.[\s\S]*check it/)
  })

  it('finds the starting version in the history of the checkout, and leaves the copy alone without one', () => {
    initRepo(library, box.env)
    git(['add', '-A'], { cwd: library, env: box.env })
    git(['commit', '-q', '-m', 'one'], { cwd: library, env: box.env })
    put()
    rmSync(basesDir(box.env), { recursive: true })
    replace(own('SKILL.md'), 'Step 2: do it.', 'Step 2: ours.')
    newVersion()
    git(['add', '-A'], { cwd: library, env: box.env })
    git(['commit', '-q', '-m', 'two'], { cwd: library, env: box.env })
    const copy = read(own('SKILL.md'))
    const hidden = path.join(library, '.git-hidden')
    const history = path.join(library, '.git')
    renameSync(history, hidden)
    const unknown = again({ merge: true })
    assert.match(unknown.lines.join('\n'), /the version your changes started from is not known/)
    assert.equal(read(own('SKILL.md')), copy)
    assert.equal(ownChanges({ skill: 'demo', repo: library, env: box.env }).copies[0].state, 'unknown')
    renameSync(hidden, history)
    assert.equal(again({ merge: true }).conflicts, 0)
    assert.match(read(own('SKILL.md')), /Step 2: ours\.[\s\S]*check it/)
  })

  it('keeps one copy per version in use and drops it with the last install', () => {
    put()
    const other = path.join(box.dir, 'other')
    mkdirSync(other)
    put({ project: other })
    assert.equal(readdirSync(basesDir(box.env)).length, 1)
    newVersion()
    put({ project: other })
    assert.equal(readdirSync(basesDir(box.env)).length, 2)
    sync({ repo: library, env: box.env })
    assert.equal(readdirSync(basesDir(box.env)).length, 1)
    for (const project of [box.project, other])
      uninstall({ targets: ['claude'], scope: 'project', project, env: box.env })
    assert.deepEqual(readRecord(box.env).entries, [])
    assert.deepEqual(readdirSync(basesDir(box.env)), [])
  })

  it('shows both sides in a diff, names a place where they meet, and lists the changed skills', () => {
    put()
    const say = text('en')
    const list = () => formatOwnChanges(ownChanges({ repo: library, env: box.env }), say)
    const show = (words = say) => formatOwnChanges(ownChanges({ skill: 'demo', repo: library, env: box.env }), words)
    assert.equal(list(), 'No installed skill was changed by hand.')
    assert.match(show(), /demo \(1\.0\.0\): not changed$/)
    replace(own('SKILL.md'), 'Step 2: do it.', 'Step 2: ours.')
    assert.match(list(), /demo \(1\.0\.0\): changed by hand in SKILL\.md\n.*agent-skills diff <skill>/)
    assert.match(show(), /nothing new for the skill/)
    newVersion()
    assert.match(show(), /\(1\.0\.0 -> 1\.1\.0\)/)
    assert.match(show(), /Your changes:\n[\s\S]*^-Step 2: do it\.\n\+Step 2: ours\.$[\s\S]*New in this version:\n/m)
    assert.match(show(), /^\+Step 12: do it, then check it\.$/m)
    assert.match(show(), /The two do not meet: agent-skills sync --merge --skills demo/)
    replace(lib('SKILL.md'), 'Step 2: do it.', 'Step 2: theirs.')
    assert.match(show(), /Both changed the same place: SKILL\.md \(your line \d+\)/)
    assert.match(
      show(text('pl')),
      /Twoje zmiany:[\s\S]*Nowe w tej wersji:[\s\S]*to samo miejsce: SKILL\.md \(Twoja linia/
    )
    assert.throws(() => ownChanges({ skill: 'nope', repo: library, env: box.env }), /nope is not installed here/)
  })

  it('refuses --merge with --force and --mine alone, and says it in both languages', () => {
    const run = (...args) => cli([...args, '--project', box.project], { env: box.env })
    assert.match(run('install', '--target', 'claude', '--merge', '--force').stderr, /--merge .* or --force/)
    assert.match(cli(['sync', '--mine'], { env: box.env }).stderr, /--mine works together with --merge/)
    assert.match(cli(['sync', '--mine', '--lang', 'pl'], { env: box.env }).stderr, /--mine działa razem z --merge/)
    assert.equal(cli(['sync', '--skills', 'nope'], { env: box.env }).code, 1)
    assert.match(cli(['diff', '--lang', 'pl'], { env: box.env }).stdout, /Żaden zainstalowany skill/)
    assert.deepEqual(JSON.parse(cli(['diff', '--json'], { env: box.env }).stdout), { skill: null, copies: [] })
    for (const key of Object.keys(words('en'))) if (/^(merge|diff)\./.test(key)) assert.ok(words('pl')[key], key)
  })
})
