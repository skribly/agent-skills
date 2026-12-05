/*
 * This file tests the Polish output of `list`, `packs`, `scan`, `lock` and `tokens`, whose words live in
 * cli/lang/<lang>/list.json, scan.json and tokens.json: the summary lines and labels in Polish, English by default, and the
 * entries themselves (skill titles, pack descriptions, scan findings) as written.
 */

import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { cli, REPO, sandbox } from './helpers.mjs'

describe('list, packs, scan and lock in Polish', () => {
  it('lists the skills, the packs and the token table in Polish', () => {
    const list = cli(['list', '--lang', 'pl'])
    assert.equal(list.code, 0, list.out)
    assert.match(list.stdout, /^skille: \d+ · szczegóły: agent-skills list --json · instalacja: /m)
    assert.match(cli(['list']).stdout, /^\d+ skills · details: /m)
    const packs = cli(['packs', '--lang', 'pl'])
    assert.match(packs.stdout, /^ {2}instalacja: agent-skills install --pack frontend --target all$/m)
    const tokens = cli(['tokens', '--lang', 'pl'])
    assert.match(tokens.stdout, /^skill +lista +użycie +budżet +na żądanie +stosy$/m)
    assert.match(tokens.stdout, /^skille: \d+ · lista \d+ tokenów w każdej sesji/m)
    assert.match(cli(['tokens']).stdout, /^skill +listing +run +budget +on demand +stacks$/m)
  })

  it('scans and reads the lock in Polish', () => {
    const box = sandbox()
    try {
      const scan = cli(['scan', REPO, '--lang', 'pl'], { env: box.env })
      assert.equal(scan.code, 0, scan.out)
      assert.match(scan.stdout, /^Sprawdzone skille: \d+; błędy: 0, ostrzeżenia: \d+\.$/m)
      const empty = cli(['scan', '--lang', 'pl'], { env: box.env })
      assert.match(empty.stderr, /scan potrzebuje jednego lub więcej folderów skilli/)
      const lock = cli(['lock', '--project', box.project, '--lang', 'pl'], { env: box.env })
      assert.match(lock.stdout, /^brak skills-lock\.json w .* \(zapisuje go install --scope project albo init\)$/m)
      const installed = cli(
        ['install', '--target', 'claude', '--project', box.project, '--skills', 'task', '--no-detect'],
        {
          env: box.env
        }
      )
      assert.equal(installed.code, 0, installed.out)
      const tracked = cli(['lock', '--project', box.project, '--lang', 'pl'], { env: box.env })
      assert.match(tracked.stdout, /^= task zgodny$/m)
      assert.match(tracked.stdout, /^Skille w skills-lock\.json: 1\.$/m)
    } finally {
      box.cleanup()
    }
  })
})
