/*
 * The standard skill trims the lines of a failed tool's output in one pass: `/\s+$/` took about 7 s for a line with
 * 80 KB of blanks before its last character.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { REPO, sandbox } from './helpers.mjs'

const SCRIPT = path.join(REPO, 'skills', 'standard', 'scripts', 'standard.mjs')

const runFailing = (text) => {
  const box = sandbox()
  mkdirSync(path.join(box.project, '.tools'), { recursive: true })
  writeFileSync(
    path.join(box.project, '.tools', 'check-headers.mjs'),
    `process.stdout.write(${JSON.stringify(text)})\nprocess.exitCode = 1\n`
  )
  const started = Date.now()
  const r = spawnSync(process.execPath, [SCRIPT, '--project', box.project, '--json'], {
    env: box.env,
    encoding: 'utf8'
  })
  const ms = Date.now() - started
  const report = JSON.parse(r.stdout)
  return { output: report.checks.find((c) => c.name === 'check-headers.mjs').output, ms }
}

describe('standard output lines in one pass', () => {
  it('drops the blanks at the end of each line of a failed tool', () => {
    assert.deepEqual(runFailing('a  \nb\t\n\nc \n\n').output, ['a', 'b', '', 'c', ''])
  })

  it('trims a line with 200 KB of blanks before its last character in well under a second', () => {
    const r = runFailing(`a${' '.repeat(200_000)}b\n`)
    assert.deepEqual(r.output, [`a${' '.repeat(200_000)}b`])
    assert.ok(r.ms < 1000, `took ${r.ms} ms`)
  })
})
