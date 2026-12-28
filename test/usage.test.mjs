/*
 * This file tests the command line around the commands (cli/lib/usage.mjs, cli/lang/<lang>/errors.json): `--help`
 * after any command prints its part of the help and writes nothing, an option no command knows stops before anything
 * is written and names the nearest one, the known options are the ones of the help and of the code, the errors speak
 * Polish on request and stay English with --json, no error shows a stack trace, and a dry run of the git hook says so.
 */

import assert from 'node:assert/strict'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { errorText, fail, words } from '../cli/lib/lang.mjs'
import { commandHelp, helpText, nearestOption, OPTIONS, parseArgs } from '../cli/lib/usage.mjs'
import { run as tasks, main as tasksMain } from '../skills/task/scripts/tasks.mjs'
import { cli, initRepo, REPO, sandbox } from './helpers.mjs'

const code = readFileSync(path.join(REPO, 'cli', 'agent-skills.mjs'), 'utf8')
const COMMANDS = [...code.matchAll(/^ {4}case '([a-z-]+)':/gm)].map((m) => m[1]).filter((c) => !c.startsWith('-'))
const tree = (dir) =>
  readdirSync(dir, { recursive: true })
    .map(String)
    .filter((name) => !name.startsWith('.git'))
    .sort()

function inSandbox(work) {
  const box = sandbox()
  try {
    initRepo(box.project, box.env)
    writeFileSync(path.join(box.project, 'package.json'), '{"name":"x","dependencies":{"react":"19.0.0"}}')
    const ask = (args, env = {}) => cli(args, { cwd: box.project, env: { ...box.env, ...env } })
    work({ box, ask, files: () => [tree(box.home), tree(box.project)] })
  } finally {
    box.cleanup()
  }
}

describe('the help of one command', () => {
  it('exists for every command, in both languages, and is only about it', () => {
    assert.ok(COMMANDS.length > 25, COMMANDS.join(' '))
    for (const lang of ['en', 'pl'])
      for (const command of [...COMMANDS, 'tasks']) {
        const help = commandHelp(lang, command)
        assert.match(help ?? '', new RegExp(`^ {2}.*\\b${command}\\b`), `${lang} ${command}`)
        assert.ok(help.length < helpText(lang).length / 3, `${command} is a part`)
      }
    assert.equal(commandHelp('en', 'nosuch'), null)
    assert.doesNotMatch(commandHelp('en', 'mcp'), /mcp-smoke/)
    assert.match(commandHelp('en', 'rules'), /rules --write/)
  })

  it('is all that --help does, after any command that would write or remove', () =>
    inSandbox(({ ask, files }) => {
      const before = files()
      for (const command of [
        'init',
        'install',
        'sync',
        'project',
        'hooks install',
        'agent-files',
        'statusline install'
      ]) {
        const r = ask([...command.split(' '), '--target', '--help'])
        assert.deepEqual([r.code, r.stdout], [0, `${commandHelp('en', command.split(' ')[0])}\n`], command)
      }
      assert.deepEqual(files(), before)
      assert.equal(ask(['help', 'init', '--lang', 'pl']).stdout, `${commandHelp('pl', 'init')}\n`)
      assert.equal(ask(['init', '-h'], { AGENT_SKILLS_LANG: 'pl' }).stdout, `${commandHelp('pl', 'init')}\n`)
      assert.match(ask(['tasks', 'validate', '--help']).stdout, /^tasks: tracker client/)
      assert.match(ask(['nosuch', '--help']).stderr, /^agent-skills: unknown command "nosuch"/)
    }))
})

describe('an option no command knows', () => {
  it('stops the command before it writes or removes anything', () =>
    inSandbox(({ ask, files }) => {
      assert.equal(ask(['install', '--target', 'claude', '--skills', 'task', '--copy']).code, 0)
      const before = files()
      for (const slip of ['--dryrun', '--dry_run', '--dry', '--DRY-RUN', '-dry-run']) {
        const r = ask(['uninstall', '--target', 'claude', slip])
        assert.equal(r.code, 1, slip)
        assert.equal(
          r.stderr.trim(),
          `agent-skills: unknown option ${slip} (did you mean --dry-run?); nothing was done`
        )
      }
      assert.match(ask(['init', '--zzz']).stderr, /unknown option --zzz; nothing was done\. Run: agent-skills help/)
      assert.deepEqual(files(), before)
    }))

  it('is told from the options of the help and of the code', () => {
    const named = [...helpText('en').matchAll(/--([a-z][a-z-]*)/g)].map((m) => m[1]).filter((name) => name !== 'help')
    const used = [...code.matchAll(/\bopts(?:\.([a-zA-Z]+)|\['([a-z-]+)'\])/g)].map((m) => m[1] ?? m[2])
    assert.deepEqual(
      [...new Set([...named, ...used])].filter((name) => !OPTIONS.includes(name)),
      []
    )
    assert.deepEqual(
      OPTIONS.filter((name) => !named.includes(name) && !used.includes(name)),
      []
    )
  })

  it('suggests only what is near', () => {
    assert.equal(nearestOption('--projet'), 'project')
    assert.equal(nearestOption('--targt'), 'target')
    for (const far of ['--colour', '--x', '--yes', '-n']) assert.equal(nearestOption(far), null, far)
  })

  it('leaves the words of a guarded command alone', () => {
    const opts = parseArgs(['rm', '-r', '--force', '/', '--project', '/x', '--lang=pl'], { command: true })
    assert.deepEqual(opts, { _: ['rm', '-r', '--force', '/'], project: '/x', lang: 'pl' })
    assert.deepEqual(parseArgs(['a', '--target=x=y', '--json']), { _: ['a'], target: 'x=y', json: true })
  })
})

describe('the errors', () => {
  it('use every message of errors.json, and only those', () => {
    const lib = readdirSync(path.join(REPO, 'cli', 'lib')).map((n) =>
      readFileSync(path.join(REPO, 'cli', 'lib', n), 'utf8')
    )
    const thrown = new Set(
      [code, ...lib].flatMap((text) => [...text.matchAll(/fail\(\s*'(error\.\w+)'/g)].map((m) => m[1]))
    )
    const written = Object.keys(JSON.parse(readFileSync(path.join(REPO, 'cli', 'lang', 'en', 'errors.json'), 'utf8')))
    assert.deepEqual([...thrown].sort(), written.sort())
    const [en, pl] = [words('en'), words('pl')]
    for (const key of written) assert.notEqual(pl[key], en[key], `${key} is translated`)
  })

  it('read the same in both languages, in one line without a stack trace', () =>
    inSandbox(({ ask }) => {
      for (const [args, en, pl] of [
        [
          ['nosuch'],
          'unknown command "nosuch". Run: agent-skills help',
          'nieznane polecenie "nosuch". Uruchom: agent-skills help'
        ],
        [
          ['install', '--target', 'claude', '--skills', 'x'],
          'unknown skill x (see: agent-skills list)',
          'nieznany skill x (zobacz: agent-skills list)'
        ],
        [
          ['install', './none', '--target', 'claude'],
          'unknown source ./none (a folder, owner/repo or an https:// Git URL)',
          'nieznane źródło ./none (folder, owner/repo albo adres Git https://)'
        ],
        [['install', '--target'], '--target needs a value', '--target wymaga wartości'],
        [
          ['rules', '--severity', 'x'],
          '--severity must be one of critical, high, medium, low',
          '--severity musi być jednym z: critical, high, medium, low'
        ]
      ]) {
        const shown = [ask(args), ask(args, { AGENT_SKILLS_LANG: 'pl' }), ask([...args, '--lang=pl'])]
        assert.deepEqual(
          shown.map((r) => [r.code, r.stderr]),
          [en, pl, pl].map((line) => [1, `agent-skills: ${line}\n`])
        )
      }
      assert.match(ask(['project', 'disable', 'x', '--json', '--lang', 'pl']).stderr, /unknown skill x/)
      assert.match(ask(['list', '--lang', 'de']).stderr, /^agent-skills: unknown language "de"/)
    }))

  it('keep the English message for code and the key for the command line', () => {
    const error = fail('error.fileJsonKept', { file: 'a.json', reason: 'x' })
    assert.equal(error.message, 'a.json is not valid JSON (x); fix it by hand, nothing was changed')
    assert.equal(
      errorText(error, 'pl'),
      'a.json nie jest poprawnym plikiem JSON (x); popraw go ręcznie, nic nie zmieniono'
    )
    assert.equal(errorText(new Error('plain'), 'pl'), 'plain')
  })

  it('speak Polish about a task id too', async () => {
    const box = sandbox()
    const said = []
    const { error } = console
    console.error = (line) => said.push(line)
    try {
      const options = { cwd: box.project, env: box.env, print: () => {} }
      for (const args of [
        ['fetch', 'foo'],
        ['fetch', 'foo', '--lang', 'pl'],
        ['fetch', '12', '--lang=pl']
      ])
        assert.equal(await tasksMain(args, options), 1)
      const help = []
      await tasks(['fetch', '12', '--help'], { ...options, print: (line) => help.push(line) })
      assert.match(help.join('\n'), /^tasks: tracker client/)
    } finally {
      console.error = error
      box.cleanup()
    }
    assert.deepEqual(said.slice(0, 2), [
      'tasks: "foo" is not a task id. Free-text tasks do not need fetching.',
      'tasks: "foo" to nie jest identyfikator zadania. Zadań opisanych słowami nie trzeba pobierać.'
    ])
    assert.match(said[2], /^tasks: nie wiadomo, do którego trackera należy #12/)
  })
})

describe('a dry run of the git hook', () => {
  it('says that nothing was written', () =>
    inSandbox(({ ask }) => {
      assert.match(ask(['hooks', 'install', '--dry-run']).stdout, /Dry run: nothing was written or removed\.\n$/)
      assert.match(ask(['hooks', 'status']).stdout, /commit-msg hook not installed/)
      assert.doesNotMatch(ask(['hooks', 'install']).stdout, /Dry run/)
      assert.match(ask(['hooks', 'uninstall', '--dry-run', '--lang', 'pl']).stdout, /Na próbę: nic nie zapisano/)
      assert.match(ask(['hooks', 'status']).stdout, /commit-msg hook installed/)
    }))
})
