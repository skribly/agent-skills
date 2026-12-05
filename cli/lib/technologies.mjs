/*
 * The technology map: for every technology of the rule dictionary (rules.json), its display name, how many rules it
 * has, how many of them carry a line check, and the skills that cover it. A skill covers a technology when one of the
 * technology's rules names it (`skill` in rule.md) or when the skill lists the technology in its tags or stacks
 * (skills.json). A technology no skill covers is an error of `manifest --check`, so every rule is reachable from an
 * installed skill. A technology whose vendor publishes its own agent skills (VENDOR_SKILLS, same id) also names that
 * repository as `vendor`. `manifest --check --list` and `manifest --technologies` (with --json) print the map, one
 * short line per technology, so a person or an agent sees the whole coverage in a few hundred tokens; the lines speak
 * the language of `--lang` (cli/lang/<lang>/manifest.json).
 */

import { text } from './lang.mjs'
import { TECH_NAMES } from './rules.mjs'
import { VENDOR_SKILLS } from './vendor-skills.mjs'

const vendorOf = (tech) => {
  const vendor = VENDOR_SKILLS.find((v) => v.id === tech)
  return vendor ? { vendor: vendor.repo } : {}
}

export function technologyMap(manifest, index) {
  const skills = manifest?.skills ?? []
  return Object.entries(index?.technologies ?? {})
    .map(([tech, rules]) => {
      const named = rules.map((r) => r.skill).filter(Boolean)
      const tagged = skills.filter((s) => s.tags?.includes(tech) || s.stacks?.includes(tech)).map((s) => s.name)
      return {
        tech,
        name: TECH_NAMES[tech] ?? tech,
        rules: rules.length,
        checked: rules.filter((r) => r.check).length,
        skills: [...new Set([...named, ...tagged])].sort(),
        ...vendorOf(tech)
      }
    })
    .sort((a, b) => a.tech.localeCompare(b.tech))
}

export function technologyProblems(map) {
  return map
    .filter((t) => t.skills.length === 0)
    .map(
      (t) =>
        `rules/${t.tech}: no skill covers ${t.name}; name one with \`skill:\` in a rule.md, or add "${t.tech}" to a skill's tags`
    )
}

export function formatTechnologies(map, say = text('en')) {
  const rules = map.reduce((n, t) => n + t.rules, 0)
  return [
    ...map.map((t) =>
      say(t.vendor ? 'manifest.techVendor' : 'manifest.tech', {
        tech: t.tech,
        name: t.name,
        rules: t.rules,
        checked: t.checked,
        skills: t.skills.join(', ') || '-',
        vendor: t.vendor
      })
    ),
    say('manifest.techTotal', { count: map.length, rules })
  ]
}
