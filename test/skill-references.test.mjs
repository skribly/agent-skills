/*
 * Every skill's own words point at things that exist. In the code spans and fenced blocks of SKILL.md and the skill's
 * reference/*.md files: code that names a file of the skill (scripts/, reference/, templates/, assets/ or evals/
 * followed by a file name) names a file in that skill's folder, and code that runs `agent-skills <command>` names a
 * command the CLI dispatches (the `case` labels of cli/agent-skills.mjs and its `tasks` branch). The front matter, the
 * budgets, the links and `node scripts/...` are checked by validateSkill (manifest.test.mjs); this covers the paths and
 * commands the agent reads in prose, so a renamed script or a removed command fails here instead of in a person's
 * session.
 */

import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { loadSkills } from '../cli/lib/skills.mjs'
import { REPO } from './helpers.mjs'

const cliSource = readFileSync(path.join(REPO, 'cli', 'agent-skills.mjs'), 'utf8')
const COMMANDS = new Set([
  ...[...cliSource.matchAll(/case '([a-z][a-z-]*)':/g)].map((m) => m[1]),
  ...[...cliSource.matchAll(/command === '([a-z][a-z-]*)'/g)].map((m) => m[1])
])
const SPAN = /```[^\n]*\n([\s\S]*?)```|`([^`\n]+)`/g
const FILE_REF = /(?:^|[\s(])((?:scripts|reference|templates|assets|evals)\/[\w.-]+(?:\/[\w.-]+)*\.\w+)/g
const COMMAND_REF = /(?:^|\s)agent-skills ([a-z][a-z-]*)/g
const codeOf = (text) => [...text.matchAll(SPAN)].map((m) => m[1] ?? m[2]).join('\n')

const textsOf = (skill) => {
  const reference = path.join(skill.dir, 'reference')
  const extra = existsSync(reference)
    ? readdirSync(reference)
        .filter((f) => f.endsWith('.md'))
        .map((f) => path.join(reference, f))
    : []
  return [skill.file, ...extra].map((file) => ({ file, text: codeOf(readFileSync(file, 'utf8')) }))
}

describe('skill references', () => {
  const skills = loadSkills(REPO)

  it('reads the commands of the CLI', () => {
    for (const name of ['install', 'manifest', 'init', 'project', 'rules', 'hooks', 'agent-files', 'tasks'])
      assert.ok(COMMANDS.has(name), name)
  })

  for (const skill of skills) {
    it(`${skill.name}: named files and agent-skills commands exist`, () => {
      const problems = []
      for (const { file, text } of textsOf(skill)) {
        const where = path.relative(REPO, file)
        for (const m of text.matchAll(FILE_REF))
          if (!existsSync(path.join(skill.dir, m[1]))) problems.push(`${where}: names missing ${m[1]}`)
        for (const m of text.matchAll(COMMAND_REF))
          if (!COMMANDS.has(m[1])) problems.push(`${where}: runs unknown command agent-skills ${m[1]}`)
      }
      assert.deepEqual(problems, [])
    })
  }

  it('catches a missing file and an unknown command', () => {
    const text = 'Run `node scripts/gone.mjs` and `agent-skills frobnicate --all`, see `reference/none.md`.'
    const files = [...codeOf(text).matchAll(FILE_REF)].map((m) => m[1])
    const commands = [...codeOf(text).matchAll(COMMAND_REF)].map((m) => m[1])
    assert.deepEqual([...codeOf('the `x` of the agent-skills repository, `y`').matchAll(COMMAND_REF)], [])
    assert.deepEqual(files, ['scripts/gone.mjs', 'reference/none.md'])
    assert.deepEqual(commands, ['frobnicate'])
    assert.equal(COMMANDS.has('frobnicate'), false)
  })
})
