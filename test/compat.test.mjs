/*
 * The matrix test of agent-skills (release-train.md 9.2 in the Skribly plan). .tools/compat.json is the copy of
 * core's compat.json that the train script writes; it must list the version of package.json under agent-skills in
 * one of its trains, and a copy without that version must fail the same test.
 */

import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { REPO } from './helpers.mjs'

const compat = JSON.parse(readFileSync(path.join(REPO, '.tools', 'compat.json'), 'utf8'))
const { version } = JSON.parse(readFileSync(path.join(REPO, 'package.json'), 'utf8'))

const listed = (matrix, id, wanted) => matrix.trains.some((entry) => entry.versions[id] === wanted)

describe('compat.json', () => {
  it('lists the version of agent-skills', () => {
    assert.equal(listed(compat, 'agent-skills', version), true)
  })

  it('fails on a copy without the version of agent-skills', () => {
    const copy = structuredClone(compat)
    copy.trains = copy.trains.filter((entry) => entry.versions['agent-skills'] !== version)
    assert.equal(listed(copy, 'agent-skills', version), false)
  })
})
