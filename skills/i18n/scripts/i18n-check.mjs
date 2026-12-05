#!/usr/bin/env node
/*
 * Compares translation catalogs: missing and extra keys per locale, empty values, placeholder mismatches,
 * and (with --usage) keys used in code but missing from the base locale. JSON, YAML, gettext PO and
 * Laravel PHP arrays. Usage: node i18n-check.mjs [dir] [--base en] [--usage] [--json]
 */

import { runFile } from './launch.mjs';
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseYaml } from './yaml-lite.mjs';

const LOCALE = '([a-z]{2,3}(?:[-_][A-Za-z]{2,4})?)';
const PATTERNS = [
  [new RegExp(`(?:^|/)(?:locales?|lang|langs|i18n|translations|messages)/${LOCALE}\\.(json|ya?ml)$`), 1, 0],
  [new RegExp(`(?:^|/)(?:locales?|lang|langs|i18n|translations|messages)/${LOCALE}/([\\w.-]+)\\.(json|ya?ml|php)$`), 1, 2],
  [new RegExp(`(?:^|/)(?:resources/)?lang/${LOCALE}/([\\w.-]+)\\.php$`), 1, 2],
  [new RegExp(`(?:^|/)translations/([\\w-]+)\\.${LOCALE}\\.(ya?ml|xlf|json)$`), 2, 1],
  [new RegExp(`(?:^|/)config/locales/(?:[\\w-]+\\.)?${LOCALE}\\.ya?ml$`), 1, 0],
  [new RegExp(`(?:^|/)locale/${LOCALE}/LC_MESSAGES/([\\w-]+)\\.po$`), 1, 2],
  [new RegExp(`(?:^|/)${LOCALE}\\.po$`), 1, 0]
];

export function flatten(obj, prefix = '', out = {}) {
  for (const [k, v] of Object.entries(obj || {})) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = Array.isArray(v) ? v.join(' ') : v === null ? '' : String(v);
  }
  return out;
}

export function parsePo(text) {
  const out = {};
  let id = null;
  let str = null;
  let field = null;
  const flush = () => {
    if (id) out[id] = str ?? '';
    id = null;
    str = null;
  };
  const unquote = (s) => JSON.parse(s.trim());
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('msgid ')) {
      flush();
      id = unquote(line.slice(6));
      field = 'id';
    } else if (line.startsWith('msgstr ')) {
      str = unquote(line.slice(7));
      field = 'str';
    } else if (/^msgstr\[0\] /.test(line)) {
      str = unquote(line.slice(10));
      field = 'str';
    } else if (/^"/.test(line)) {
      if (field === 'id') id += unquote(line);
      else if (field === 'str') str += unquote(line);
    }
  }
  flush();
  return out;
}

export function parsePhpArray(text) {
  const body = text.slice(text.search(/return\s*(\[|array\()/));
  const out = {};
  const stack = [];
  const re = /(['"])((?:\\.|(?!\1).)*)\1\s*=>\s*(?:(['"])((?:\\.|(?!\3).)*)\3|(\[|array\())|(\]|\))/g;
  for (const m of body.matchAll(re)) {
    if (m[6]) {
      stack.pop();
    } else if (m[5]) {
      stack.push(m[2]);
    } else if (m[2] !== undefined) {
      out[[...stack, m[2]].join('.')] = m[4].replace(/\\(['"\\])/g, '$1');
    }
  }
  return out;
}

export function placeholders(value) {
  const found = [...String(value).matchAll(/\{\{\s*[\w.]+\s*\}\}|\{[\w.]+\}|(?<![\w:]):[a-zA-Z_]\w*|%(?:\d+\$)?[sd]|%\([\w]+\)s|\$\{[\w.]+\}/g)]
    .map((m) => m[0].replace(/\s+/g, ''))
    .filter((p) => !/^\{\d+\}$/.test(p));
  return [...new Set(found)].sort();
}

export function collect(files, read) {
  const catalogs = {};
  for (const file of files) {
    for (const [re, li, ni] of PATTERNS) {
      const m = file.match(re);
      if (!m) continue;
      const locale = m[li].replace('_', '-');
      const ns = ni ? m[ni] : '';
      let entries = {};
      try {
        const text = read(file);
        if (/\.json$/.test(file)) entries = flatten(JSON.parse(text));
        else if (/\.ya?ml$/.test(file)) {
          const doc = parseYaml(text) || {};
          const keys = Object.keys(doc);
          entries = flatten(keys.length === 1 && keys[0].replace('_', '-') === locale ? doc[keys[0]] : doc);
        } else if (/\.po$/.test(file)) entries = parsePo(text);
        else if (/\.php$/.test(file)) entries = parsePhpArray(text);
      } catch (error) {
        entries = { [`__parse_error__ ${file}`]: error.message };
      }
      catalogs[locale] ||= {};
      for (const [k, v] of Object.entries(entries)) catalogs[locale][ns ? `${ns}.${k}` : k] = v;
      break;
    }
  }
  return catalogs;
}

export function compare(catalogs, base) {
  const locales = Object.keys(catalogs);
  if (!locales.length) return { base: null, locales: [], report: [] };
  const baseLocale = base && catalogs[base] ? base : locales.sort((a, b) => Object.keys(catalogs[b]).length - Object.keys(catalogs[a]).length)[0];
  const baseKeys = catalogs[baseLocale];
  const report = [];
  for (const locale of locales.filter((l) => l !== baseLocale).sort()) {
    const cat = catalogs[locale];
    const missing = Object.keys(baseKeys).filter((k) => !(k in cat));
    const extra = Object.keys(cat).filter((k) => !(k in baseKeys));
    const empty = Object.keys(cat).filter((k) => k in baseKeys && !String(cat[k]).trim() && String(baseKeys[k]).trim());
    const mismatch = Object.keys(cat).filter((k) => k in baseKeys && String(cat[k]).trim() && placeholders(cat[k]).join() !== placeholders(baseKeys[k]).join());
    report.push({ locale, keys: Object.keys(cat).length, missing, extra, empty, mismatch });
  }
  const baseEmpty = Object.keys(baseKeys).filter((k) => !String(baseKeys[k]).trim());
  return { base: baseLocale, baseKeys: Object.keys(baseKeys).length, baseEmpty, locales: locales.sort(), report };
}

const USAGE = /(?:\$t|\bt|i18n\.t|\btc|__|trans|trans_choice|@lang|gettext|_)\(\s*(['"`])([\w.:-]+)\1/g;

export function usedKeys(texts) {
  const keys = new Set();
  for (const text of texts) for (const m of text.matchAll(USAGE)) if (/[.:]/.test(m[2])) keys.add(m[2].replace(':', '.'));
  return keys;
}

export function format(r, usage) {
  if (!r.base) return 'i18n-check: no translation catalogs found (locales/, lang/, i18n/, translations/, config/locales/, *.po)';
  const list = (arr, n = 8) => `${arr.slice(0, n).join(', ')}${arr.length > n ? ` … +${arr.length - n}` : ''}`;
  const out = [`locales: ${r.locales.join(', ')} · base ${r.base} (${r.baseKeys} keys)${r.baseEmpty.length ? ` · ${r.baseEmpty.length} empty in base` : ''}`];
  for (const l of r.report) {
    const parts = [];
    if (l.missing.length) parts.push(`missing ${l.missing.length}: ${list(l.missing)}`);
    if (l.empty.length) parts.push(`empty ${l.empty.length}: ${list(l.empty)}`);
    if (l.mismatch.length) parts.push(`placeholder mismatch ${l.mismatch.length}: ${list(l.mismatch)}`);
    if (l.extra.length) parts.push(`not in base ${l.extra.length}: ${list(l.extra, 5)}`);
    out.push(`  ${l.locale} (${l.keys} keys): ${parts.length ? parts.join(' | ') : 'complete'}`);
  }
  if (usage) {
    out.push(`code uses ${usage.used} dotted keys; missing in ${r.base}: ${usage.missing.length ? list(usage.missing, 12) : 'none'}`);
    if (usage.unused.length) out.push(`defined in ${r.base} but not found in code (check dynamic keys before deleting): ${usage.unused.length}`);
  }
  return out.join('\n');
}

function main(argv) {
  const dir = path.resolve(argv.find((a, i) => !a.startsWith('--') && argv[i - 1] !== '--base') || '.');
  let files = [];
  try {
    files = runFile('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).split('\n').filter((f) => f && !/node_modules\/|vendor\//.test(f));
  } catch {
    console.error('i18n-check: run inside a git repository');
    process.exit(2);
  }
  const read = (f) => readFileSync(path.join(dir, f), 'utf8');
  const result = compare(collect(files, read), argv.includes('--base') ? argv[argv.indexOf('--base') + 1] : '');
  let usage = null;
  if (argv.includes('--usage') && result.base) {
    const sources = files.filter((f) => /\.(m?[jt]sx?|vue|svelte|php|py|html|twig|erb)$/.test(f) && !/(^|\/)(locales?|lang|i18n|translations)\//.test(f)).slice(0, 5000);
    const used = usedKeys(sources.map((f) => { try { return read(f); } catch { return ''; } }));
    const baseKeys = Object.keys(collect(files, read)[result.base] || {});
    usage = { used: used.size, missing: [...used].filter((k) => !baseKeys.includes(k)), unused: baseKeys.filter((k) => !used.has(k)) };
  }
  console.log(argv.includes('--json') ? JSON.stringify({ ...result, usage }, null, 2) : format(result, usage));
  process.exitCode = result.report.some((l) => l.missing.length || l.mismatch.length) ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
