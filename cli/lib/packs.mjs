/*
 * Skill packs: collections that live in their own public repository and that agent-skills installs by name, the
 * same way as any third-party source (`agent-skills install --pack <name>` is `agent-skills install <owner/repo>`):
 * a shallow clone, the security scan, the shadowing check and the install record with the pack's repository as
 * origin; the same command again brings a pack up to date. Nothing of a pack is copied into this repository.
 * `frontend` is dawidolko/frontend-skills (MIT), the front-end skills of the Skribly ecosystem. The install label of
 * `agent-skills packs` speaks the language of `--lang` (cli/lang/<lang>/list.json).
 */

import { text } from './lang.mjs'

export const PACKS = {
  frontend: {
    repo: 'dawidolko/frontend-skills',
    url: 'https://github.com/dawidolko/frontend-skills',
    licence: 'MIT',
    about: 'front-end skills: accessibility, responsive layout, performance, frameworks, styling and audits'
  }
}

export function packSource(name) {
  const pack = PACKS[String(name || '').toLowerCase()]
  if (!pack) throw new Error(`unknown pack "${name}"; packs: ${Object.keys(PACKS).join(', ')}`)
  return pack.repo
}

export function formatPacks(say = text('en')) {
  const lines = Object.entries(PACKS).map(
    ([name, p]) =>
      `${name}  ${p.about} (${p.url}, ${p.licence})\n  ${say('packs.install', { command: `agent-skills install --pack ${name} --target all` })}`
  )
  return lines.join('\n')
}
