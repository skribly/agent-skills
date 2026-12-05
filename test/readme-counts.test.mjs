/*
 * The counts the README states must match the code: the skills badge and the opening line name as many skills as
 * skills/ holds, and the agents badge names as many agents as the install targets of cli/lib/adapters.mjs and the
 * rows of the "Supported agents" table (Aider and Roo Code are explicit only and counted in neither).
 */

import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { TARGETS } from '../cli/lib/adapters.mjs'

const root = path.join(import.meta.dirname, '..')
const readme = readFileSync(path.join(root, 'README.md'), 'utf8')
const skills = readdirSync(path.join(root, 'skills'), { withFileTypes: true }).filter((entry) => entry.isDirectory())
const badge = (name) => Number(readme.match(new RegExp(`badge/${name}-(\\d+)-`))?.[1])

describe('README counts', () => {
  it('the skills badge and the opening line match skills/', () => {
    assert.equal(badge('skills'), skills.length)
    assert.match(readme, new RegExp(`<strong>${skills.length} portable skills`))
  })

  it('the agents badge matches the install targets and the supported agents table', () => {
    const table = readme.split('### Supported agents')[1]?.split('\n### ')[0] ?? ''
    const rows = table.split('\n').filter((line) => line.startsWith('| **'))
    assert.equal(badge('agents'), TARGETS.length)
    assert.equal(rows.length, TARGETS.length)
  })
})
