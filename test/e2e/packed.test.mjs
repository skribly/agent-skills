/*
 * The end-to-end test of `npm run test:e2e`: the library as a user gets it. `npm pack` builds the package from the
 * `files` list of package.json, the tarball is unpacked into a temp folder with a fake HOME, and the CLI of the
 * unpacked copy (through the shell launcher in bin/ on macOS and Linux) lists the same skills as skills.json,
 * sets up the Node fixture project with `init` for Claude Code, and passes its own `doctor`. A file the CLI needs
 * but the `files` list leaves out fails here, not on a user's machine.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { after, before, describe, it } from 'node:test'
import { REPO, sandbox } from '../helpers.mjs'

const box = sandbox()
let pkg = ''

const run = (args, cwd = box.dir) => {
  const launcher =
    process.platform === 'win32'
      ? [process.execPath, path.join(pkg, 'cli', 'agent-skills.mjs')]
      : ['sh', path.join(pkg, 'bin', 'agent-skills')]
  const result = spawnSync(launcher[0], [...launcher.slice(1), ...args], { cwd, env: box.env, encoding: 'utf8' })
  return { code: result.status, stdout: result.stdout, out: `${result.stdout}${result.stderr}` }
}

before(() => {
  const packed = spawnSync('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', box.dir], {
    cwd: REPO,
    encoding: 'utf8',
    shell: process.platform === 'win32'
  })
  assert.equal(packed.status, 0, packed.stderr)
  const [{ filename }] = JSON.parse(packed.stdout)
  const untar = spawnSync('tar', ['-xzf', filename], { cwd: box.dir, encoding: 'utf8' })
  assert.equal(untar.status, 0, untar.stderr)
  pkg = path.join(box.dir, 'package')
})

after(() => box.cleanup())

describe('the packed library', () => {
  it('ships only the files list and lists every skill of skills.json', () => {
    const shipped = readdirSync(pkg).toSorted()
    assert.ok(
      !shipped.includes('test') && !shipped.includes('.docs') && !shipped.includes('node_modules'),
      shipped.join(' ')
    )
    const listed = run(['list', '--json'])
    assert.equal(listed.code, 0, listed.out)
    const expected = JSON.parse(readFileSync(path.join(REPO, 'skills.json'), 'utf8')).skills.map((s) => s.name)
    assert.deepEqual(
      JSON.parse(listed.stdout).skills.map((s) => s.name),
      expected
    )
  })

  it('sets up a project for Claude Code and passes its doctor', () => {
    const project = path.join(box.dir, 'node-api')
    cpSync(path.join(REPO, 'test', 'fixtures', 'projects', 'node-api'), project, { recursive: true })
    const init = run(['init', '--project', project, '--agents', 'claude', '--json'])
    assert.equal(init.code, 0, init.out)
    const report = JSON.parse(init.stdout)
    assert.ok(report.skills.length > 0)
    for (const skill of report.skills)
      assert.ok(existsSync(path.join(project, '.claude', 'skills', skill, 'SKILL.md')), skill)
    const doctor = run(['doctor', '--project', project])
    assert.equal(doctor.code, 0, doctor.out)
  })
})
