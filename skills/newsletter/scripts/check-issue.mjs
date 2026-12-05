#!/usr/bin/env node
/*
 * Validates one newsletter issue folder against the issue format of Skribly Newsletter: the folder name
 * (<four-digit number>-<slug>), the front matter of pl.md and en.md (number, date, title under 70 characters, lead,
 * topics from the fixed list, status), the same values in both languages, the four sections in order (a daily
 * digest, edition: daily, has the lead story and "In brief" only, in a folder named <number>-daily-<date>), the same
 * number of items per section in both languages, a source line with an http(s) link under every item and the same
 * sources in the same order, and no forbidden words (prices, offers, clients or an employer, conformance claims, plus
 * the words of an optional deny file, one per line, such as names that must never appear). Errors fail the check; warnings do not.
 * Usage: node check-issue.mjs <issue folder> [--deny <file>] [--json]
 * Exit codes: 0 valid, 1 errors found, 2 usage error.
 */

import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const TOPICS = ['models', 'agents', 'tools', 'research', 'policy', 'open-source', 'skribly'];
export const STATUSES = ['draft', 'approved', 'sent'];
export const FIELDS = ['number', 'date', 'title', 'lead', 'topics', 'status'];
export const OPTIONAL_FIELDS = ['edition', 'prepared'];
export const TITLE_MAX = 70;
export const SECTIONS = {
  en: ['In brief', 'From Skribly', 'One thing to try'],
  pl: ['W skrócie', 'Ze Skribly', 'Do wypróbowania']
};
export const DAILY_SECTIONS = { en: ['In brief'], pl: ['W skrócie'] };
export const EDITIONS = ['archive', 'daily'];
const LINK = String.raw`\[([^\]]+)\]\((\S+?)\)`;
const LINKS = String.raw`${LINK}(?:\s*,\s*${LINK})*`;
const SOURCE_LINE = { en: new RegExp(`^Source:\\s*${LINKS}\\s*$`), pl: new RegExp(`^Źródło:\\s*${LINKS}\\s*$`) };
const SOURCE_WORD = { en: 'Source', pl: 'Źródło' };

export const FORBIDDEN = [
  [/\d[\d\s.,]*\s?(?:zł|pln|eur|euro|usd|gbp|€|\$)(?!\p{L})|[€$£]\s?\d/iu, 'a price'],
  [/\b(pricing|price list|cennik|cena|ceny|cenie|discount|rabat\w*|promo code|kod rabatowy|coupon|kupon)\b/i, 'a price or offer'],
  [/\b(free trial|special offer|oferta specjalna|buy now|kup teraz|subscription plan|plan płatny|paid plan)\b/i, 'an offer'],
  [
    /\b(our clients?|our customers?|my employer|our employer|nasi klienci|naszych klientów|naszym klientom|mój pracodawca|mojego pracodawcy|nasz pracodawca|naszego pracodawcy)(?!\p{L})/iu,
    'clients or an employer'
  ],
  [/WCAG[^\n]{0,60}?\b(compliant|conformant|conforms|certified|zgodn\w*|spełnia\w*)/i, 'a conformance claim (WCAG only "as a target")'],
  [/\bco-authored-by\b/i, 'an AI trailer']
];

const HELP = `check-issue: validate a newsletter issue folder (pl.md and en.md) against the issue format

Usage: node check-issue.mjs <issue folder> [--deny <file>] [--json]
  --deny <file>  extra forbidden words or phrases, one per line (lines starting with # are skipped)
  --json         print { ok, errors, warnings, items } as JSON`;

export function parseArgs(argv) {
  const opts = { dir: null, deny: null, json: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--deny') {
      if (!argv[i + 1]) throw new Error('--deny needs a file');
      opts.deny = path.resolve(argv[++i]);
    } else if (a.startsWith('--')) throw new Error(`unknown argument ${a}`);
    else if (opts.dir) throw new Error('give one issue folder');
    else opts.dir = path.resolve(a);
  }
  if (!opts.help && !opts.dir) throw new Error('give the issue folder');
  return opts;
}

const unquote = (v) => {
  const t = v.trim();
  if ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'"))) {
    return t.slice(1, -1).replace(t[0] === '"' ? /\\"/g : /''/g, t[0]);
  }
  return t;
};

const stripComment = (v) => {
  let quote = null;
  for (let i = 0; i < v.length; i++) {
    const c = v[i];
    if (quote) {
      if (c === quote && v[i - 1] !== '\\') quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '#' && (i === 0 || /\s/.test(v[i - 1]))) return v.slice(0, i);
  }
  return v;
};

export function parseFrontMatter(text) {
  const m = String(text).match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!m) return { data: null, body: text, bodyStart: 1, problems: ['no front matter (--- block at the top)'] };
  const data = {};
  const problems = [];
  m[1].split(/\r?\n/).forEach((line, n) => {
    if (!line.trim() || line.trim().startsWith('#')) return;
    const kv = line.match(/^([a-z][\w-]*):\s*(.*)$/i);
    if (!kv) return problems.push(`front matter line ${n + 2}: expected "key: value"`);
    const raw = stripComment(kv[2]).trim();
    if (raw.startsWith('[')) {
      if (!raw.endsWith(']')) return problems.push(`front matter line ${n + 2}: list not closed`);
      data[kv[1]] = raw
        .slice(1, -1)
        .split(',')
        .map((s) => unquote(s))
        .filter(Boolean);
    } else data[kv[1]] = unquote(raw);
  });
  const bodyStart = m[0].split('\n').length;
  return { data, body: text.slice(m[0].length), bodyStart, problems };
}

export function parseBody(body, lang, offset = 1) {
  const lines = body.split(/\r?\n/);
  const sections = [];
  let section = null;
  let item = null;
  const close = () => {
    if (item && section) section.items.push(item);
    item = null;
  };
  lines.forEach((line, n) => {
    const at = n + offset;
    const h2 = line.match(/^##\s+(.+?)\s*#*\s*$/);
    const h3 = line.match(/^###\s+(.+?)\s*#*\s*$/);
    if (h2 && !h3) {
      close();
      if (section && !section.items.length && section.own.title) section.items.push(section.own);
      section = { title: h2[1], line: at, items: [], own: { title: h2[1], line: at, text: [], sources: [] } };
      sections.push(section);
      return;
    }
    if (h3) {
      close();
      item = { title: h3[1], line: at, text: [], sources: [] };
      return;
    }
    const target = item || section?.own;
    if (!target) return;
    const src = line.trim().match(SOURCE_LINE[lang]);
    if (src)
      for (const m of line.trim().matchAll(new RegExp(LINK, 'g'))) target.sources.push({ name: m[1], url: m[2], line: at });
    else if (new RegExp(`^${SOURCE_WORD[lang]}\\b`, 'i').test(line.trim()))
      target.sources.push({ bad: line.trim(), line: at });
    else if (line.trim()) target.text.push(line.trim());
  });
  close();
  if (section && !section.items.length) section.items.push(section.own);
  for (const s of sections) delete s.own;
  return sections;
}

export function loadDeny(file) {
  if (!file) return [];
  return readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
}

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export function forbiddenHits(text, deny = []) {
  const hits = [];
  const lines = String(text).split(/\r?\n/);
  const rules = [
    ...FORBIDDEN,
    ...deny.map((w) => [new RegExp(`(^|[^\\p{L}\\p{N}])${escape(w)}($|[^\\p{L}\\p{N}])`, 'iu'), `the denied word "${w}"`])
  ];
  lines.forEach((line, n) => {
    const scan = line.replace(/\]\([^)]*\)/g, ']').replace(/https?:\/\/\S+/g, '');
    for (const [re, what] of rules) {
      const m = scan.match(re);
      if (m) hits.push({ line: n + 1, what, text: m[0].trim() });
    }
  });
  return hits;
}

const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v);

export function checkFront(data, lang, folderNumber) {
  const errors = [];
  const warnings = [];
  for (const f of FIELDS) if (data[f] === undefined || data[f] === '') errors.push(`${f} missing`);
  const extra = Object.keys(data).filter((k) => !FIELDS.includes(k) && !OPTIONAL_FIELDS.includes(k));
  if (data.edition !== undefined && !EDITIONS.includes(data.edition))
    errors.push(`edition must be ${EDITIONS.map((e) => `"${e}"`).join(' or ')} when given, got "${data.edition}"`);
  if (data.edition === 'archive' && !/^\d{4}-\d{2}-\d{2}$/.test(String(data.prepared ?? '')))
    errors.push('an archive edition needs prepared: <ISO date> (the day it was written)');
  if (data.edition !== 'archive' && data.prepared !== undefined) errors.push('prepared belongs only to an archive edition');
  if (extra.length) warnings.push(`unknown front matter fields: ${extra.join(', ')}`);
  if (data.number !== undefined) {
    if (!/^[1-9]\d*$/.test(String(data.number))) errors.push(`number must be a whole number, got "${data.number}"`);
    else if (folderNumber !== null && Number(data.number) !== folderNumber)
      errors.push(`number ${data.number} differs from the folder number ${folderNumber}`);
  }
  if (data.date && !isDate(data.date)) errors.push(`date must be an ISO date (YYYY-MM-DD), got "${data.date}"`);
  if (typeof data.title === 'string' && data.title) {
    const len = [...data.title].length;
    if (len >= TITLE_MAX) errors.push(`title has ${len} characters (must be under ${TITLE_MAX})`);
  }
  if (typeof data.lead === 'string' && data.lead) {
    const sentences = data.lead.split(/(?<=[.!?…])\s+(?=\p{Lu})/u).filter(Boolean).length;
    if (sentences > 2) warnings.push(`lead has ${sentences} sentences (one or two)`);
  }
  if (data.topics !== undefined) {
    if (!Array.isArray(data.topics)) errors.push('topics must be a list like [models, agents]');
    else {
      if (!data.topics.length) errors.push('topics is empty');
      const bad = data.topics.filter((t) => !TOPICS.includes(t));
      if (bad.length) errors.push(`unknown topics ${bad.join(', ')} (use ${TOPICS.join(', ')})`);
    }
  }
  if (data.status !== undefined && !STATUSES.includes(data.status))
    errors.push(`status must be one of ${STATUSES.join(', ')}, got "${data.status}"`);
  return { errors: errors.map((e) => `${lang}.md: ${e}`), warnings: warnings.map((w) => `${lang}.md: ${w}`) };
}

export function checkSections(sections, lang, edition) {
  const errors = [];
  const names = sections.map((s) => s.title);
  const fixed = edition === 'daily' ? DAILY_SECTIONS[lang] : SECTIONS[lang];
  if (!sections.length) errors.push(`${lang}.md: no ## sections`);
  else {
    if (fixed.includes(names[0])) errors.push(`${lang}.md:${sections[0].line}: the first section must be the lead story`);
    const rest = names.slice(1);
    if (rest.length !== fixed.length || rest.some((n, i) => n !== fixed[i]))
      errors.push(`${lang}.md: sections after the lead story must be ${fixed.map((s) => `"${s}"`).join(', ')} in this order, found ${rest.map((s) => `"${s}"`).join(', ') || 'none'}`);
  }
  for (const s of sections) {
    for (const item of s.items) {
      const where = `${lang}.md:${item.line} "${item.title}"`;
      for (const bad of item.sources.filter((x) => x.bad))
        errors.push(`${lang}.md:${bad.line}: source line must be "${SOURCE_WORD[lang]}: [name](https://...)", got "${bad.bad}"`);
      const good = item.sources.filter((x) => !x.bad);
      if (!good.length && !item.sources.length) errors.push(`${where}: no "${SOURCE_WORD[lang]}: [name](url)" line`);
      for (const src of good) {
        let ok = false;
        try {
          ok = /^https?:$/.test(new URL(src.url).protocol);
        } catch {}
        if (!ok) errors.push(`${lang}.md:${src.line}: source link must be http or https, got "${src.url}"`);
      }
      if (!item.text.length) errors.push(`${where}: no text`);
    }
  }
  return errors;
}

export function compareLanguages(pl, en) {
  const errors = [];
  for (const f of ['number', 'date', 'status', 'edition', 'prepared']) {
    if ((pl.data?.[f] !== undefined || en.data?.[f] !== undefined) && String(pl.data?.[f]) !== String(en.data?.[f]))
      errors.push(`${f} differs: pl "${pl.data[f]}", en "${en.data[f]}"`);
  }
  const tp = Array.isArray(pl.data?.topics) ? [...pl.data.topics].sort().join(',') : null;
  const te = Array.isArray(en.data?.topics) ? [...en.data.topics].sort().join(',') : null;
  if (tp !== null && te !== null && tp !== te) errors.push(`topics differ: pl [${tp}], en [${te}]`);
  const count = (secs) => secs.reduce((n, s) => n + s.items.length, 0);
  if (count(pl.sections) !== count(en.sections))
    errors.push(`item count differs: pl ${count(pl.sections)}, en ${count(en.sections)}`);
  const pairs = Math.min(pl.sections.length, en.sections.length);
  for (let i = 0; i < pairs; i++) {
    const a = pl.sections[i];
    const b = en.sections[i];
    if (a.items.length !== b.items.length) {
      errors.push(`section ${i + 1} ("${a.title}" / "${b.title}"): pl has ${a.items.length} items, en ${b.items.length}`);
      continue;
    }
    a.items.forEach((item, j) => {
      const hosts = (it) =>
        it.sources
          .filter((x) => !x.bad)
          .map((x) => {
            try {
              return new URL(x.url).hostname.replace(/^www\./, '');
            } catch {
              return x.url;
            }
          })
          .join(' ');
      if (hosts(item) !== hosts(b.items[j]))
        errors.push(`pl.md:${item.line} and en.md:${b.items[j].line}: the sources differ (same sites, same order; a language version of a page may differ)`);
    });
  }
  return errors;
}

export function checkIssue(dir, { deny = [] } = {}) {
  const errors = [];
  const warnings = [];
  const name = path.basename(dir);
  const folder = name.match(/^(\d{4})-([a-z0-9]+(?:-[a-z0-9]+)*)$/);
  if (!folder) errors.push(`folder name "${name}" must be <four-digit number>-<slug>, like 0001-agents-get-hands`);
  const folderNumber = folder ? Number(folder[1]) : null;
  const langs = {};
  for (const lang of ['pl', 'en']) {
    const file = path.join(dir, `${lang}.md`);
    if (!existsSync(file)) {
      errors.push(`${lang}.md missing`);
      continue;
    }
    const text = readFileSync(file, 'utf8');
    const fm = parseFrontMatter(text);
    errors.push(...fm.problems.map((p) => `${lang}.md: ${p}`));
    const data = fm.data || {};
    const front = checkFront(data, lang, folderNumber);
    errors.push(...front.errors);
    warnings.push(...front.warnings);
    const sections = parseBody(fm.body, lang, fm.bodyStart);
    errors.push(...checkSections(sections, lang, data.edition));
    if (data.edition === 'daily' && folder && name !== `${folder[1]}-daily-${data.date}`)
      errors.push(`${lang}.md: a daily digest lives in a folder named ${folder[1]}-daily-${data.date}, not ${name}`);
    for (const hit of forbiddenHits(text, deny)) errors.push(`${lang}.md:${hit.line}: ${hit.what}: "${hit.text}"`);
    langs[lang] = { data: fm.data, sections };
  }
  if (langs.pl && langs.en) errors.push(...compareLanguages(langs.pl, langs.en));
  const items = langs.en?.sections.reduce((n, s) => n + s.items.length, 0) ?? 0;
  return { ok: errors.length === 0, errors, warnings, items, status: langs.en?.data?.status ?? langs.pl?.data?.status ?? null };
}

function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(`check-issue: ${err.message}\n\n${HELP}`);
    return 2;
  }
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  if (!existsSync(opts.dir) || !statSync(opts.dir).isDirectory()) {
    console.error(`check-issue: ${opts.dir} is not a folder`);
    return 2;
  }
  let deny;
  try {
    deny = loadDeny(opts.deny);
  } catch (err) {
    console.error(`check-issue: cannot read the deny file: ${err.message}`);
    return 2;
  }
  const r = checkIssue(opts.dir, { deny });
  if (opts.json) console.log(JSON.stringify(r, null, 2));
  else {
    const name = path.basename(opts.dir);
    for (const e of r.errors) console.log(`error   ${e}`);
    for (const w of r.warnings) console.log(`warning ${w}`);
    console.log(r.ok ? `ok ${name}: ${r.items} items in each language, status ${r.status}` : `${name}: ${r.errors.length} errors`);
  }
  return r.ok ? 0 : 1;
}

const isMain = () => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};

if (isMain()) process.exitCode = main(process.argv.slice(2));
