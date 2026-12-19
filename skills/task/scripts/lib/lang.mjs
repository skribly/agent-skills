/*
 * The language of the task skill's tracker client: English by default, Polish with `--lang pl` or
 * AGENT_SKILLS_LANG=pl, the same switch as the agent-skills CLI (the system LANG is not read). The words are
 * scripts/lang/<lang>.json, copies of the CLI's cli/lang/<lang>/tasks.json that `manifest --write` refreshes and
 * `manifest --check` keeps equal, so an installed skill speaks both without the CLI. `text(lang)` fills `{name}`
 * placeholders and falls back to English and then to the key.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RefError } from './ref.mjs';

export const LANGUAGES = ['en', 'pl'];
const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'lang');
const cache = {};

const words = (lang) => (cache[lang] ??= JSON.parse(readFileSync(path.join(DIR, `${lang}.json`), 'utf8')));

export function pickLanguage(flag, env = process.env) {
  const wanted = String(flag ?? env.AGENT_SKILLS_LANG ?? 'en').toLowerCase();
  if (!LANGUAGES.includes(wanted)) throw new RefError(`unknown language "${wanted}" (use ${LANGUAGES.join(' or ')})`);
  return wanted;
}

export function text(lang = 'en') {
  const own = words(lang);
  const en = words('en');
  return (key, values = {}) => String(own[key] ?? en[key] ?? key).replace(/\{(\w+)\}/g, (all, name) => (Object.hasOwn(values, name) ? String(values[name]) : all));
}
