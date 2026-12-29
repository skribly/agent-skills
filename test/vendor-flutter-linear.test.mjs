/*
 * Vendor recommendations detect a Flutter project by reading each line of its manifest.
 */
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { VENDOR_SKILLS, vendorSkills } from '../cli/lib/vendor-skills.mjs'

describe('Flutter detection for vendor skills', () => {
  it('detects the same Flutter projects as the earlier pattern and reads a long manifest', () => {
    const root = mkdtempSync(path.join(tmpdir(), 'vendor-flutter-'))
    const detected = (text) => {
      writeFileSync(path.join(root, 'pubspec.yaml'), text)
      return vendorSkills(root).some((v) => v.id === 'flutter')
    }
    try {
      const parts = ['', ' ', '\t', '\n', '\r', '\u2028', '\u2029', 'x', '\u00a0']
      for (const before of parts) {
        for (const after of parts) {
          for (const middle of ['flutter:', 'Flutter:', 'flutter :', 'flutter: yes']) {
            const text = `${before}${middle}${after}\nname: sample`
            assert.equal(
              VENDOR_SKILLS.find((v) => v.id === 'flutter').pubspec.test(text),
              /^\s*flutter:\s*$/m.test(text),
              JSON.stringify(text)
            )
          }
        }
      }
      const blanks = '\n'.repeat(100_000)
      const started = Date.now()
      assert.equal(detected(`${blanks}name: sample`), false)
      assert.equal(detected(`${blanks}flutter:\n  sdk: flutter`), true)
      assert.ok(Date.now() - started < 1000)
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
