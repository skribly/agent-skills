#!/usr/bin/env node
/*
 * Builds the timeline of an incident from what already exists: notes a person or an agent wrote while it ran (lines
 * such as `14:32 errors on checkout`, `2026-05-04T14:32Z ...`, `[14:32] ...`), and the commits, merges and tags of
 * the repository in the same hours. Everything is printed in one zone (UTC, or --offset for notes written in local
 * time), sorted, with its source, as a Markdown table for templates/POSTMORTEM.md. A note line whose text starts with
 * one of the words started, detected, acknowledged, mitigated or resolved (or "event: ...") marks that moment, and
 * the script works out the times between them. `suspects` lists what reached the branch before the start, newest first.
 * Tokens, passwords, keys and logins in addresses are masked, in notes and in commit messages; the masking knows the
 * usual forms, not every one, so read the table before you share it. Nothing is written.
 * Usage: node timeline.mjs <notes.md...> --date <YYYY-MM-DD> [--offset +02:00] [--hours 24] [--json]
 *        node timeline.mjs suspects --before <ISO time> [--hours 24] [--path <folder>] [--json]
 *        exit 0, or 2 for wrong usage or no line with a time
 */
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { git, hasCommit, json, readArgs, repoRoot, shown } from './diff-lines.mjs';

const EVENTS = ['started', 'detected', 'acknowledged', 'mitigated', 'resolved'];
const OFFSET = /^[+-](?:0\d|1[0-4]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const STAMP = /^[\s>*|-]{0,10}\[?(\d{4}-\d{2}-\d{2})[T ](\d{1,2}:\d{2}(?::\d{2})?)(?:\.\d{1,6})?\s?(Z|UTC|[+-]\d{2}:?\d{2})?\]?[\s|:,-]{0,5}(.*)$/;
const CLOCK = /^[\s>*|-]{0,10}\[?(\d{1,2}:\d{2}(?::\d{2})?)\]?[\s|:,-]{0,5}(.*)$/;
const NAMES = 'bearer|password|passwd|passphrase|pwd|secret|token|credentials?|cookie|api[_-]?key|access[_-]?key|private[_-]?key|signing[_-]?key|encryption[_-]?key|client[_-]?key';
const QUOTE = '\\\\{0,8}["\']';
const VALUE = '(?<slashes>\\\\{1,8})(?<quote>["\']).*?(?:(?<!\\\\)\\k<slashes>\\k<quote>|$)|"(?:[^"\\\\]|\\\\.)*"?|\'(?:[^\'\\\\]|\\\\.)*\'?|\\S+';
const SCHEME = '(?:(?:bearer|basic|digest|negotiate|apikey|token)\\s{1,3}){0,2}';
const PLAIN = 'expir(?:ed|es|y|ing|ation)|rotat(?:ed|ion|ing)|refresh(?:ed|es|ing)?|renew(?:ed|al)|revoked|invalid|missing|leaked|changed|rejected|required|incorrect|failed|failure|errors|bucket|tokens|service|server|manager|storage|header|banner|policy|length|validation|endpoint';
const SECRETS = [
  [/-----BEGIN [A-Z ]{0,40}PRIVATE KEY.*/g, '***'],
  [/([a-z][a-z0-9+.-]{0,20}:\/\/)[^\s/]{1,500}@/gi, '$1***@'],
  [new RegExp(`((?:authorization|cookies?)(?:${QUOTE})?\\s{0,3}[:=]\\s{0,3}).+`, 'gi'), '$1***'],
  [/(authorization\s{1,3}(?:basic|digest|negotiate|ntlm|apikey|hmac[\w-]{0,40}|aws4[\w-]{0,40})\s{1,3}).+/gi, '$1***'],
  [new RegExp(`((?:${NAMES})[\\w-]{0,40}(?:${QUOTE})?\\s{0,3}(?:=>|[:=])\\s{0,3})${SCHEME}(?:${VALUE})`, 'gi'), '$1***'],
  [new RegExp(`(--[\\w-]{0,40}(?:${NAMES})[\\w-]{0,40}\\s{1,3})${SCHEME}(?:${VALUE})`, 'gi'), '$1***'],
  [new RegExp(`((?:(?:authorization|${NAMES})\\s{1,3}(?:(?:is|was|to)[\\s:]{1,4})?){1,4})(?!(?:${PLAIN}|${NAMES})(?:[\\s.,;:!?)]|$))\\S{6,}`, 'gi'), '$1***'],
  [/([?&](?:key|sig|signature|auth|code|session|sid)=)[^\s&]+/gi, '$1***'],
  [/\beyJ[\w-]{5,}(?:\.[\w-]+){0,4}/g, '***'],
  [/\b(?:gh[pousr]_|github_pat_|glpat-|npm_|xox[abeoprs]-|sk-|sk_live_|sk_test_|rk_live_|whsec_|AIza)[\w-]{10,}/g, '***'],
  [/\b(?:AKIA|ASIA)[0-9A-Z]{12,}\b/g, '***']
];

const zone = (raw) => (!raw || raw === 'Z' || raw === 'UTC' ? 'Z' : raw.includes(':') ? raw : `${raw.slice(0, 3)}:${raw.slice(3)}`);
const clock = (raw) => (raw.length === 4 || raw.length === 7 ? `0${raw}` : raw);
const clip = (text, max) => (text.length > max ? `${text.slice(0, max)}...` : text);
export const mask = (text) => SECRETS.reduce((out, [re, to]) => out.replace(re, to), text.replace(/[\t\r\u2028\u2029]/g, ' '));

export function parseNotes(text, { date, offset = 'Z', source = 'notes' }) {
  const out = [];
  let day = date;
  let last = null;
  for (const raw of text.split(/\r?\n/)) {
    const line = clip(mask(clip(raw, 20000)), 1000);
    const full = line.match(STAMP);
    const short = !full && line.match(CLOCK);
    if (!full && !short) continue;
    if (full) day = full[1];
    let at = Date.parse(`${day}T${clock(full ? full[2] : short[1])}${full?.[3] ? zone(full[3]) : offset}`);
    if (Number.isNaN(at)) continue;
    if (short && last !== null && at < last - 12 * 3600 * 1000) {
      day = new Date(Date.parse(`${day}T00:00Z`) + 86400000).toISOString().slice(0, 10);
      at += 86400000;
    }
    last = at;
    const text_ = (full ? full[4] : short[2]).replace(/\s?\|\s?$/, '').trim();
    const word = text_.toLowerCase().replace(/^event:\s?/, '').match(/^[a-z]+/)?.[0];
    if (text_) out.push({ at, source, text: text_, event: EVENTS.includes(word) ? word : undefined });
  }
  return out;
}

export function commits(root, since, until, folder) {
  const args = ['log', '--first-parent', `--since=${new Date(since).toISOString()}`, `--until=${new Date(until).toISOString()}`, '--format=%ct%x09%h%x09%D%x09%s', '--'];
  if (folder) args.push(folder);
  if (!hasCommit(root)) return [];
  let text = '';
  try { text = git(args, root); } catch { throw new Error('reading the commits failed (git log)'); }
  return text.split('\n').filter(Boolean).map((l) => {
    const [time, sha, refs, ...subject] = l.split('\t');
    const tag = refs.split(', ').find((r) => r.startsWith('tag: '))?.slice(5);
    return { at: Number(time) * 1000, source: tag ? `release ${tag}` : 'commit', text: clip(mask(clip(`${sha} ${subject.join(' ')}`, 20000)), 160) };
  });
}

export function spans(entries) {
  const first = (event) => entries.find((e) => e.event === event)?.at;
  const pairs = [['time to detect', 'started', 'detected'], ['time to acknowledge', 'detected', 'acknowledged'], ['time to mitigate', 'started', 'mitigated'], ['time to resolve', 'started', 'resolved']];
  return pairs.flatMap(([name, from, to]) => {
    const [a, b] = [first(from), first(to)];
    return a === undefined || b === undefined || b < a ? [] : [{ name, minutes: Math.round((b - a) / 60000) }];
  });
}

const cell = (text) => text.replace(/\|/g, '\\|');
const when = (at) => new Date(at).toISOString().replace('T', ' ').slice(0, 16);
const human = (m) => (m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`);

export function format(entries, durations) {
  const missing = EVENTS.filter((e) => !entries.some((x) => x.event === e));
  const lines = ['| UTC | Source | What |', '| --- | --- | --- |', ...entries.map((e) => `| ${when(e.at)} | ${cell(e.source)} | ${e.event ? `**${e.event}** ` : ''}${cell(e.event ? e.text.replace(/^(?:event:\s?)?[a-z]+[:,]?\s?/i, '') : e.text)} |`)];
  if (durations.length) lines.push('', ...durations.map((d) => `- ${d.name}: ${human(d.minutes)}`));
  if (missing.length) lines.push('', `Not marked in the notes: ${missing.join(', ')}.`);
  return lines.map(shown).join('\n');
}

function main(argv) {
  let opts;
  try {
    opts = readArgs(argv, ['date', 'offset', 'hours', 'before', 'path']);
    const hours = Number(opts.hours ?? 24);
    if (!(hours > 0 && hours <= 24 * 90)) throw new Error('--hours takes a number from 1 to 2160');
    const root = repoRoot();
    if (opts._[0] === 'suspects') {
      const before = Date.parse(opts.before || '');
      if (Number.isNaN(before) || !/(?:Z|[+-]\d{2}:?\d{2})$/.test(opts.before)) throw new Error('usage: timeline.mjs suspects --before <time with a zone, such as 2026-05-04T14:32Z> [--hours 24] [--path <folder>]');
      if (!root) throw new Error('not a git repository');
      const list = commits(root, before - hours * 3600000, before, opts.path).sort((a, b) => b.at - a.at);
      if (opts.json) console.log(json(list));
      else console.log([`suspects: ${list.length} change(s) reached this branch in the ${hours} h before ${when(before)} UTC (the time of a commit is not the time of its deploy)`, ...list.slice(0, 30).map((c) => `${when(c.at)}  ${String(Math.round((before - c.at) / 60000)).padStart(5)} min before  ${c.source}  ${c.text}`), ...(list.length > 30 ? [`... ${list.length - 30} more (--json lists all)`] : [])].map(shown).join('\n'));
      return 0;
    }
    if (!opts._.length || !DATE.test(opts.date || '') || (opts.offset && !OFFSET.test(opts.offset))) throw new Error('usage: timeline.mjs <notes.md...> --date <YYYY-MM-DD> [--offset +02:00] [--hours 24] [--json]');
    const notes = opts._.flatMap((f) => parseNotes(readFileSync(f, 'utf8'), { date: opts.date, offset: opts.offset || 'Z', source: opts._.length > 1 ? f.split(/[\\/]/).pop() : 'notes' }));
    if (!notes.length) throw new Error('no line starts with a time');
    const times = notes.map((n) => n.at);
    const start = notes.find((n) => n.event === 'started')?.at ?? Math.min(...times);
    const entries = [...notes, ...(root ? commits(root, Math.min(start, ...times) - Math.min(hours, 6) * 3600000, Math.max(...times)) : [])].sort((a, b) => a.at - b.at);
    const durations = spans(entries);
    console.log(opts.json ? json({ entries, durations }) : format(entries, durations));
    return 0;
  } catch (error) { console.error(error.message.startsWith('usage') ? error.message : `timeline: ${error.message}`); return 2; }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
