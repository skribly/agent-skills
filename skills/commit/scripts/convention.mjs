#!/usr/bin/env node
/*
 * Infers the commit message convention from git history so the model does not have to read dozens of commits.
 * Usage: node convention.mjs [--limit 60] [--json]
 */

import { runFile } from './launch.mjs';
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const SEP = '\u001f';
const END = '\u001e';

const git = (args, cwd) => runFile('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

export function readCommits(cwd = process.cwd(), limit = 60) {
  const raw = git(['log', '--no-merges', `-n${limit}`, `--format=%h${SEP}%ae${SEP}%s${SEP}%b${END}`], cwd);
  return raw.split(END).map((chunk) => chunk.replace(/^\n/, '')).filter(Boolean).map((chunk) => {
    const [hash, email, subject, body = ''] = chunk.split(SEP);
    return { hash, email, subject: subject.trim(), body: body.trim() };
  });
}

const CONVENTIONAL = /^([a-z]+)(\(([^)]*)\))?(!)?: (.+)$/i;
const TICKET = /(#\d+|\b[A-Z][A-Z0-9_]+-\d+\b)/;
const POLISH = /[ąćęłńóśźż]|\b(dodano|dodanie|poprawka|poprawiono|naprawa|naprawiono|zmiana|usunięto|aktualizacja|nowy|nowa)\b/i;
const TRAILER = /^(co-authored-by|signed-off-by|generated with|🤖)/im;

const pct = (n, total) => (total ? Math.round((n / total) * 100) : 0);
const median = (values) => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};
const top = (counts, n = 5) => Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, n);

export function analyse(commits, myEmail = '') {
  const mine = commits.filter((c) => myEmail && c.email.toLowerCase() === myEmail.toLowerCase());
  const sample = mine.length >= 5 ? mine : commits;
  const total = sample.length;
  const types = {};
  let conventional = 0;
  let scoped = 0;
  let scopeIsTicket = 0;
  let ticketPrefix = 0;
  let ticketSuffix = 0;
  let ticketAny = 0;
  let lowerStart = 0;
  let period = 0;
  let polish = 0;
  let bodies = 0;
  let trailers = 0;
  const lengths = [];

  for (const { subject, body } of sample) {
    lengths.push(subject.length);
    if (body) bodies++;
    if (TRAILER.test(body)) trailers++;
    if (POLISH.test(subject)) polish++;
    if (/\.$/.test(subject)) period++;
    const match = subject.match(CONVENTIONAL);
    let summary = subject;
    if (match) {
      conventional++;
      types[match[1].toLowerCase()] = (types[match[1].toLowerCase()] || 0) + 1;
      if (match[3] !== undefined) {
        scoped++;
        if (TICKET.test(match[3]) || /^\d+$/.test(match[3])) scopeIsTicket++;
      }
      summary = match[5];
    }
    const ticket = subject.match(TICKET);
    if (ticket || (match && /^\d+$/.test(match[3] || ''))) {
      ticketAny++;
      if (ticket && ticket.index <= 2) ticketPrefix++;
      else if (ticket && ticket.index + ticket[0].length >= subject.length - 2) ticketSuffix++;
    }
    const first = summary.replace(/^[^\p{L}]+/u, '').charAt(0);
    if (first && first === first.toLowerCase()) lowerStart++;
  }

  const style = pct(conventional, total) >= 60 ? 'conventional' : 'free';
  let template;
  if (style === 'conventional') {
    template = pct(scoped, total) >= 50
      ? (pct(scopeIsTicket, scoped) >= 50 ? '{type}({id}): {summary}' : '{type}({scope}): {summary}')
      : '{type}: {summary}';
  } else if (pct(ticketPrefix, total) >= 40) {
    const example = sample.find((c) => TICKET.test(c.subject) && c.subject.match(TICKET).index <= 2);
    const head = example ? example.subject.slice(0, example.subject.match(TICKET).index + example.subject.match(TICKET)[0].length + 3) : '#{id} ';
    template = `${head.replace(TICKET, (m) => (m.startsWith('#') ? '#{id}' : '{KEY}-{n}')).trimEnd()} {summary}`;
  } else if (pct(ticketSuffix, total) >= 40) {
    template = '{summary} ({id})';
  } else {
    template = '{Summary}';
  }

  return {
    analysed: commits.length,
    mine: mine.length,
    basis: sample === mine ? 'yours' : 'all authors',
    style,
    template,
    types: top(types),
    ticketRefs: pct(ticketAny, total),
    lowercase: pct(lowerStart, total) >= 50,
    trailingPeriod: pct(period, total) >= 50,
    language: pct(polish, total) >= 30 ? 'Polish' : 'English',
    medianLength: median(lengths),
    maxLength: Math.max(0, ...lengths),
    bodies: pct(bodies, total),
    trailers,
    examples: sample.slice(0, 6).map((c) => c.subject)
  };
}

export function format(result) {
  if (!result.analysed) return 'No commits yet: ask the user for the convention (or use "{type}: {summary}").';
  const lines = [
    `Commits analysed: ${result.analysed} (${result.mine} by you; using ${result.basis})`,
    `Template: ${result.template}   [${result.style}${result.types.length ? `; types ${result.types.map(([t, n]) => `${t} ${n}`).join(', ')}` : ''}]`,
    `Ticket reference: ${result.ticketRefs}% of commits · ${result.lowercase ? 'lowercase' : 'Capitalized'} start · ${result.trailingPeriod ? 'ends with a period' : 'no trailing period'} · ${result.language}`,
    `Subject length: median ${result.medianLength}, max ${result.maxLength} · bodies in ${result.bodies}% of commits`,
  ];
  if (result.trailers) lines.push(`Note: ${result.trailers} recent commit(s) carry trailers; do not add any.`);
  lines.push('Examples:', ...result.examples.map((s) => `  ${s}`));
  return lines.join('\n');
}

function main(argv) {
  const json = argv.includes('--json');
  const limitIndex = argv.indexOf('--limit');
  const limit = limitIndex >= 0 ? Number(argv[limitIndex + 1]) || 60 : 60;
  let commits;
  try {
    commits = readCommits(process.cwd(), limit);
  } catch {
    console.error('convention: not a git repository (or git is missing).');
    process.exit(1);
  }
  let email = '';
  try { email = git(['config', 'user.email']).trim(); } catch {}
  const result = analyse(commits, email);
  console.log(json ? JSON.stringify(result, null, 2) : format(result));
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
