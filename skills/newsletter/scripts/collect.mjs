#!/usr/bin/env node
/*
 * Collects candidate items for a newsletter issue: reads the curated feed list (sources.json next to this folder:
 * RSS, Atom and GitHub release feeds, each with a topic), fetches each feed once with a timeout and a plain user
 * agent, keeps the items of the last N days, drops links already used in earlier issues (every link in
 * <issues>/<folder>/pl.md and en.md) and duplicates, and prints JSON: the items, the pages without a feed to open by hand,
 * and the feeds that failed. A feed may narrow its items (match, skip: regular expressions on the title), cap them
 * (max) or, when it carries no dates (dateless), give its newest items with date null. Items are leads only; each
 * one must be opened at its primary source, where its date is read, before it is used.
 * Usage: node collect.mjs [--days 14] [--issues <content/issues>] [--sources <file>] [--topic a,b] [--only id,id]
 *        [--timeout 15000] [--now <ISO date>]
 * Exit codes: 0 ok (some feeds may have failed, see "failed"), 1 every feed failed, 2 usage error.
 */

import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TOPICS = ['models', 'agents', 'tools', 'research', 'policy', 'open-source', 'skribly'];
export const USER_AGENT = 'agent-skills-newsletter/0.2 (+https://github.com/skribly/agent-skills)';
const MAX_BYTES = 8 * 1024 * 1024;
const SUMMARY = 280;
const CONCURRENCY = 4;

const HELP = `collect: candidate items for a newsletter issue from the curated feeds, as JSON

Usage: node collect.mjs [--days 14] [--issues <content/issues>] [--sources <file>] [--topic a,b] [--only id,id]
  --days <n>        keep items of the last n days (default 14)
  --issues <dir>    the content/issues folder; links used in earlier issues are left out
  --sources <file>  the feed list (default: sources.json of this skill)
  --topic a,b       only feeds of these topics (${TOPICS.join(', ')})
  --only id,id      only these feed ids
  --timeout <ms>    per-feed timeout (default 15000)
  --now <date>      the reference time (default: now)`;

export function parseArgs(argv) {
  const opts = { days: 14, issues: null, sources: path.join(HERE, '..', 'sources.json'), topics: null, only: null };
  opts.timeout = 15000;
  opts.now = new Date();
  const value = (i, flag) => {
    if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) throw new Error(`${flag} needs a value`);
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') opts.help = true;
    else if (a === '--days') {
      opts.days = Number(value(i, a));
      i++;
      if (!Number.isInteger(opts.days) || opts.days < 1 || opts.days > 90) throw new Error('--days must be 1 to 90');
    } else if (a === '--timeout') {
      opts.timeout = Number(value(i, a));
      i++;
      if (!Number.isInteger(opts.timeout) || opts.timeout < 100) throw new Error('--timeout must be at least 100 ms');
    } else if (a === '--issues') {
      opts.issues = path.resolve(value(i, a));
      i++;
    } else if (a === '--sources') {
      opts.sources = path.resolve(value(i, a));
      i++;
    } else if (a === '--topic') {
      opts.topics = value(i, a).split(',').map((s) => s.trim()).filter(Boolean);
      i++;
    } else if (a === '--only') {
      opts.only = value(i, a).split(',').map((s) => s.trim()).filter(Boolean);
      i++;
    } else if (a === '--now') {
      opts.now = new Date(value(i, a));
      i++;
      if (Number.isNaN(opts.now.getTime())) throw new Error('--now must be a date');
    } else throw new Error(`unknown argument ${a}`);
  }
  const badTopic = (opts.topics || []).find((t) => !TOPICS.includes(t));
  if (badTopic) throw new Error(`unknown topic ${badTopic} (use ${TOPICS.join(', ')})`);
  return opts;
}

export function loadSources(file) {
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`cannot read ${file}: ${err.message}`);
  }
  const problems = [];
  const ids = new Set();
  const check = (entry, kind, n) => {
    const where = `${kind}[${n}]${entry?.id ? ` (${entry.id})` : ''}`;
    if (!entry || typeof entry !== 'object') return problems.push(`${where}: not an object`);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(entry.id || '')) problems.push(`${where}: id must be lowercase kebab-case`);
    else if (ids.has(entry.id)) problems.push(`${where}: id used twice`);
    ids.add(entry.id);
    if (!entry.name) problems.push(`${where}: name missing`);
    if (!/^https?:\/\//.test(entry.url || '')) problems.push(`${where}: url must be http or https`);
    if (!TOPICS.includes(entry.topic)) problems.push(`${where}: topic must be one of ${TOPICS.join(', ')}`);
    if (entry.max !== undefined && !(Number.isInteger(entry.max) && entry.max > 0))
      problems.push(`${where}: max must be a positive integer`);
    for (const key of ['match', 'skip']) {
      if (entry[key] === undefined) continue;
      try {
        new RegExp(entry[key], 'i');
      } catch {
        problems.push(`${where}: ${key} is not a valid regular expression`);
      }
    }
    if (entry.dateless !== undefined && typeof entry.dateless !== 'boolean') problems.push(`${where}: dateless must be true or false`);
  };
  if (!Array.isArray(data.feeds)) problems.push('feeds must be a list');
  (data.feeds || []).forEach((f, n) => check(f, 'feeds', n));
  (data.pages || []).forEach((p, n) => check(p, 'pages', n));
  if (problems.length) throw new Error(`${file}:\n  ${problems.join('\n  ')}`);
  return { feeds: data.feeds, pages: data.pages || [] };
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function unwrapCdata(text) {
  let out = '';
  let from = 0;
  for (;;) {
    const open = text.indexOf('<![CDATA[', from);
    if (open < 0) return out + text.slice(from);
    const close = text.indexOf(']]>', open + 9);
    if (close < 0) return out + text.slice(from);
    out += text.slice(from, open) + text.slice(open + 9, close);
    from = close + 3;
  }
}

function dropElement(html, name) {
  const lower = html.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));
  let out = '';
  let from = 0;
  for (;;) {
    const open = lower.indexOf(`<${name}`, from);
    if (open < 0) return out + html.slice(from);
    const close = lower.indexOf(`</${name}>`, open + name.length + 1);
    if (close < 0) return out + html.slice(from);
    out += `${html.slice(from, open)} `;
    from = close + name.length + 3;
  }
}

function stripTags(text, replace = '', empty = false) {
  let out = '';
  let from = 0;
  for (;;) {
    const open = text.indexOf('<', from);
    if (open < 0) return out + text.slice(from);
    const close = text.indexOf('>', open + 1);
    if (close < 0) return out + text.slice(from);
    if (close === open + 1 && !empty) {
      out += text.slice(from, open + 1);
      from = open + 1;
      continue;
    }
    out += text.slice(from, open) + (typeof replace === 'function' ? replace(text.slice(open, close + 1)) : replace);
    from = close + 1;
  }
}

export function decode(text) {
  return unwrapCdata(String(text))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeChar(Number(d)))
    .replace(/&([a-z]+);/gi, (m, name) => {
      const key = name.toLowerCase();
      return Object.hasOwn(ENTITIES, key) ? ENTITIES[key] : m;
    });
}

const safeChar = (code) => (code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '');

export function plain(html, limit = SUMMARY) {
  const text = stripTags(dropElement(dropElement(decode(decode(html)), 'script'), 'style'), ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;
}

const feedWord = (c) => c !== undefined && /[A-Za-z0-9_]/.test(c);
const feedLower = (text) => text.replace(/[A-Z]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 32));

function feedElements(text, name, { first = false, separated = false, tagsOnly = false } = {}) {
  name = feedLower(name);
  const lower = feedLower(text);
  const found = [];
  let search = 0;
  for (;;) {
    const start = lower.indexOf(`<${name}`, search);
    if (start < 0) break;
    const after = start + name.length + 1;
    const next = text[after];
    if (separated ? next !== '>' && !(next !== undefined && /\s/.test(next)) : feedWord(next)) {
      search = start + 1;
      continue;
    }
    const end = text.indexOf('>', after);
    if (end < 0) break;
    let attrs = text.slice(after, end);
    if (tagsOnly) {
      if (attrs.endsWith('/')) attrs = attrs.slice(0, -1);
      found.push({ attrs });
      search = end + 1;
      continue;
    }
    const close = lower.indexOf(`</${name}>`, end + 1);
    if (close < 0) break;
    found.push({ attrs, body: text.slice(end + 1, close) });
    if (first) break;
    search = close + name.length + 3;
  }
  return found;
}

const tag = (block, names) => {
  for (const name of names) {
    const [m] = feedElements(block, name, { first: true, separated: true });
    if (m) return m.body;
  }
  return '';
};

const atomLink = (block) => {
  const links = feedElements(block, 'link', { tagsOnly: true }).map((m) => m.attrs);
  const attr = (attrs, name) => attrs.match(new RegExp(`\\b${name}\\s*=\\s*["']([^"']*)["']`, 'i'))?.[1];
  const alternate = links.find((a) => !attr(a, 'rel') || attr(a, 'rel') === 'alternate');
  return decode(attr(alternate || links[0] || '', 'href') || '');
};

export function parseFeed(xml) {
  const text = String(xml);
  const entries = feedElements(text, 'entry').map((m) => m.body);
  if (entries.length) {
    return entries.map((e) => ({
      title: plain(tag(e, ['title']), 300),
      link: atomLink(e).trim(),
      date: decode(tag(e, ['published', 'updated'])).trim(),
      summary: plain(tag(e, ['summary', 'content']))
    }));
  }
  return feedElements(text, 'item').map((m) => {
    const block = m.body;
    const about = m.attrs.match(/rdf:about\s*=\s*["']([^"']*)["']/i)?.[1];
    let link = decode(tag(block, ['link'])).trim();
    if (!link) {
      const guid = decode(tag(block, ['guid'])).trim();
      if (/^https?:\/\//.test(guid)) link = guid;
    }
    return {
      title: plain(tag(block, ['title']), 300),
      link: link || decode(about || ''),
      date: decode(tag(block, ['pubDate', 'dc:date', 'published', 'updated'])).trim(),
      summary: plain(tag(block, ['description', 'content:encoded', 'summary']))
    };
  });
}

function withoutFinalSlashes(value) {
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}

function withoutFinalPunctuation(value) {
  let end = value.length;
  while (end > 0 && '.,;:'.includes(value[end - 1])) end -= 1;
  return value.slice(0, end);
}

export function normalizeLink(link) {
  try {
    const u = new URL(String(link).trim());
    if (!/^https?:$/.test(u.protocol)) return null;
    u.hash = '';
    for (const key of [...u.searchParams.keys()]) if (/^(utm_|ref$|source$)/i.test(key)) u.searchParams.delete(key);
    u.searchParams.sort();
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const pathname = withoutFinalSlashes(u.pathname) || '';
    return `${host}${pathname}${u.search}`;
  } catch {
    return null;
  }
}

export function usedLinks(issuesDir) {
  const seen = new Set();
  if (!issuesDir || !existsSync(issuesDir)) return seen;
  for (const entry of readdirSync(issuesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    for (const file of ['pl.md', 'en.md', 'sources.md']) {
      const full = path.join(issuesDir, entry.name, file);
      if (!existsSync(full)) continue;
      for (const m of readFileSync(full, 'utf8').matchAll(/https?:\/\/[^\s)<>\]"']+/g)) {
        const key = normalizeLink(withoutFinalPunctuation(m[0]));
        if (key) seen.add(key);
      }
    }
  }
  return seen;
}

export function selectItems(feed, entries, { since, now, used, taken }) {
  const match = feed.match ? new RegExp(feed.match, 'i') : null;
  const skip = feed.skip ? new RegExp(feed.skip, 'i') : null;
  const out = [];
  let old = 0;
  let undated = 0;
  let seen = 0;
  for (const e of entries) {
    const key = normalizeLink(e.link);
    if (!key || !e.title) continue;
    const time = Date.parse(e.date);
    if (Number.isNaN(time) && !feed.dateless) {
      undated++;
      continue;
    }
    if (!Number.isNaN(time) && (time < since.getTime() || time > now.getTime() + 2 * 86400000)) {
      old++;
      continue;
    }
    if (match && !match.test(`${e.title} ${e.summary}`)) continue;
    if (skip && skip.test(e.title)) continue;
    if (used.has(key)) {
      seen++;
      continue;
    }
    if (taken.has(key)) continue;
    taken.add(key);
    out.push({
      source: feed.id,
      topic: feed.topic,
      title: e.title,
      link: e.link,
      date: Number.isNaN(time) ? null : new Date(time).toISOString().slice(0, 10),
      summary: e.summary
    });
  }
  return { items: out.sort(byDate).slice(0, feed.max || 15), old, undated, seen };
}

const byDate = (a, b) => (b.date || '').localeCompare(a.date || '');

export async function fetchFeed(url, { timeout, fetchImpl = fetch }) {
  const res = await fetchImpl(url, {
    headers: {
      'user-agent': USER_AGENT,
      accept: 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5'
    },
    redirect: 'follow',
    signal: AbortSignal.timeout(timeout)
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const length = Number(res.headers.get('content-length') || 0);
  if (length > MAX_BYTES) throw new Error(`feed larger than ${MAX_BYTES} bytes`);
  const body = await res.text();
  if (body.length > MAX_BYTES) throw new Error(`feed larger than ${MAX_BYTES} bytes`);
  if (!/<(rss|feed|rdf:RDF)\b/i.test(body)) throw new Error('not an RSS or Atom feed');
  return body;
}

export async function collect(opts, { fetchImpl = fetch } = {}) {
  const { feeds, pages } = loadSources(opts.sources);
  const pick = (list) =>
    list.filter((f) => (!opts.topics || opts.topics.includes(f.topic)) && (!opts.only || opts.only.includes(f.id)));
  const chosen = pick(feeds);
  const unknown = (opts.only || []).filter((id) => ![...feeds, ...pages].some((f) => f.id === id));
  if (unknown.length) throw new Error(`unknown feed id ${unknown.join(', ')}`);
  const since = new Date(opts.now.getTime() - opts.days * 86400000);
  const used = usedLinks(opts.issues);
  const bodies = Array.from({ length: chosen.length });
  let next = 0;
  const worker = async () => {
    while (next < chosen.length) {
      const i = next++;
      try {
        bodies[i] = { body: await fetchFeed(chosen[i].url, { timeout: opts.timeout, fetchImpl }) };
      } catch (err) {
        const reason = err?.name === 'TimeoutError' ? `timeout after ${opts.timeout} ms` : err?.message || String(err);
        bodies[i] = { error: reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, chosen.length) }, worker));
  const taken = new Set();
  const items = [];
  const failed = [];
  const counts = { feeds: chosen.length, ok: 0, old: 0, undated: 0, seenInEarlierIssues: 0 };
  chosen.forEach((feed, i) => {
    const got = bodies[i];
    if (got.error) return failed.push({ source: feed.id, url: feed.url, error: got.error });
    const r = selectItems(feed, parseFeed(got.body), { since, now: opts.now, used, taken });
    counts.ok++;
    counts.old += r.old;
    counts.undated += r.undated;
    counts.seenInEarlierIssues += r.seen;
    items.push(...r.items);
  });
  items.sort((a, b) => byDate(a, b) || a.source.localeCompare(b.source));
  return {
    since: since.toISOString().slice(0, 10),
    until: opts.now.toISOString().slice(0, 10),
    counts: { ...counts, items: items.length },
    items,
    visit: pick(pages).map(({ id, name, url, topic }) => ({ id, name, url, topic })),
    failed
  };
}

async function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(`collect: ${err.message}\n\n${HELP}`);
    return 2;
  }
  if (opts.help) {
    console.log(HELP);
    return 0;
  }
  let result;
  try {
    result = await collect(opts);
  } catch (err) {
    console.error(`collect: ${err.message}`);
    return 2;
  }
  console.log(JSON.stringify(result, null, 2));
  return result.counts.feeds > 0 && result.counts.ok === 0 ? 1 : 0;
}

const isMain = () => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
};

if (isMain()) main(process.argv.slice(2)).then((code) => (process.exitCode = code));
