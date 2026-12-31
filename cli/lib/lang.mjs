/*
 * The language of the command line texts: English by default, Polish with `--lang pl` or AGENT_SKILLS_LANG=pl (the
 * system LANG is not read, so a test or a script never changes language by the machine it runs on). The words are
 * cli/lang/en.json and pl.json plus one file per command group in cli/lang/<lang>/ (install.json), with the same
 * keys in both (test/lang.test.mjs, test/lang-groups.test.mjs); `text(lang)` returns `t(key, values)`, which fills
 * `{name}` placeholders, falls back to English and then to the key. `init`, `doctor`, `project list|enable|disable`,
 * `rules --check`, `rules --write` (rules-files.json), `eval` (eval.json), `drift` (drift.json), `install`,
 * `uninstall`, `sync`, `diff` (own-changes.json), `update` (update.json), `vendors` (vendors.json), `manifest` (manifest.json), `list` and
 * `packs` (list.json), `scan` and `lock` (scan.json), `audit` (audit.json), `tokens` (tokens.json),
 * `project export|import` (project.json), `tasks` (tasks.json, copied into skills/task/scripts/lang/), `hooks` and `guard` (hooks.json),
 * `permissions`, `statusline install` and `config` (settings.json), `agent-files` (agent-files.json) and
 * `mcp-smoke` (mcp-smoke.json), `mcp` (mcp-server.json), `targets` and the install hints (targets.json) speak both, and `help` prints
 * cli/lang/<lang>/help.txt; .docs/reference/cli-language.md lists the rest. A module that does not know the language
 * throws `fail(key, values)` (errors.json): an error with the English message that also carries its key, which the
 * command line prints with `errorText(error, lang)` in the language of the person.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const LANGUAGES = ['en', 'pl']
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lang')
const files = {}

const read = (file) => JSON.parse(readFileSync(file, 'utf8'))

export function words(lang) {
  if (files[lang]) return files[lang]
  const own = path.join(DIR, lang)
  const parts = existsSync(own)
    ? readdirSync(own)
        .filter((n) => n.endsWith('.json'))
        .sort()
    : []
  files[lang] = Object.assign(read(path.join(DIR, `${lang}.json`)), ...parts.map((n) => read(path.join(own, n))))
  return files[lang]
}

export function pickLanguage(flag, env = process.env) {
  const wanted = String(flag ?? env.AGENT_SKILLS_LANG ?? 'en').toLowerCase()
  if (!LANGUAGES.includes(wanted)) throw new Error(`unknown language "${wanted}" (use ${LANGUAGES.join(' or ')})`)
  return wanted
}

export function errorText(error, lang = 'en') {
  return error?.words ? text(lang)(error.words.key, error.words.values) : String(error?.message ?? error)
}

export function text(lang = 'en') {
  const own = words(lang)
  const en = words('en')
  return (key, values = {}) =>
    (own[key] ?? en[key] ?? key).replace(/\{(\w+)\}/g, (_, name) =>
      String(Object.hasOwn(values, name) ? values[name] : '')
    )
}

export function fail(key, values = {}, options) {
  return Object.assign(new Error(text('en')(key, values), options), { words: { key, values } })
}
