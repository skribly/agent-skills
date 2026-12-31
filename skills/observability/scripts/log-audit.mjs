#!/usr/bin/env node
/*
 * Reads the logging of a code base (or of a change) and reports what makes it useless or dangerous on the day it is
 * needed: a password, token or whole request written to the log, an error that disappears in an empty catch, an error
 * logged without its stack, logged and thrown again so that it shows twice, values glued into the message so that it
 * cannot be searched, console output next to a real logger, a log line in a loop. Also prints which logger the code
 * uses and how many calls per level. JavaScript, TypeScript, Python, PHP, Java, Kotlin, Go, Ruby and C#, line by line;
 * every hit is a question. Test files are left out.
 * Usage: node log-audit.mjs [files or folders...] [--all] [--base <ref>] [--json]   (default: the changed lines)
 *        exit 0 no high finding, 1 a high finding, 2 usage
 */
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { codeOf, json, readArgs, shown, targetsOf, unreadNote } from './diff-lines.mjs';

const CODE = /\.(?:[cm]?[jt]sx?|py|php|java|kt|go|rb|cs)$/;
const LEFT_OUT = /(^|\/)(?:tests?|specs?|__tests__|e2e|fixtures?|scripts?|bin|cli|tools?|\.tools|migrations|seeds?)\/|[._-](?:test|spec)\.[a-z]+$|(^|\/)test_[^/]+\.py$|_test\.go$|\.min\.js$/;
const CALL = /\b(?:(?:this\.|self\.|app\.|req\.|request\.)?_?(?:log(?:ger)?|LOG(?:GER)?|Log|slog|logging|winston|pino|sentry))(?:\.|->|::)(trace|debug|info|notice|warn(?:ing)?|error|exception|critical|fatal|Trace|Debug|Info|Warn|Error|LogDebug|LogInformation|LogWarning|LogError)\w{0,3}\(/;
const CONSOLE = /\bconsole\.(log|info|warn|error|debug)\(|^\s*print\(|\bSystem\.(?:out|err)\.print|\bfmt\.Print(?:ln|f)?\(|\berror_log\(/;
const SECRET = /\b(?:password|passwd|secret|api_?key|access_?token|refresh_?token|id_?token|authorization|cookies?|credit_?card|card_?number|cvv|pesel|ssn|private_?key)\b/i;
const WHOLE = /[(,]\s?(?:req|request|req\.(?:body|headers)|request\.(?:data|headers|POST|body|json)|\$request(?:->all\(\))?|\$_(?:POST|SERVER|COOKIE)|user|\$user|ctx\.request|headers)\s?[),]/;
const REDACTED = /redact|mask|\*\*\*|\[hidden\]|omit\(|(?:has|is|missing|invalid|wrong|no|without|expired|reset|changed?|forgot)[ _-]?\w{0,12}[ _-]?(?:password|token|secret|cookie|api_?key)/i;
const GLUED = /\(\s?(?:`[^`]{0,400}\$\{|f["']|["'][^"']{0,400}["']\s?(?:\+|%|\.\s?\$|\.format\()|"[^"]{0,400}(?:\$\w|#\{|\{\$))/;
const CAUGHT = /\bcatch\s?(?:\(\s?(?:[\w\\| ]{0,80}\s)?\$?(\w{1,40})(?:\s?:\s?\w{1,40})?\s?\))?\s?\{|^\s*except\b[^:]{0,120}?(?:\bas (\w{1,40}))?\s?:/;
const LOOP = /^\s*(?:for|while|foreach)\b|\.(?:forEach|each|map)\(/;

const indentOf = (line) => line.length - line.trimStart().length;

export function bodyAfter(lines, index, limit = 12) {
  const line = lines[index];
  const open = line.indexOf('{', line.search(/\bcatch\b/));
  if (/\bcatch\b/.test(line) && open >= 0 && line.indexOf('}', open) > open) return line.slice(open + 1, line.lastIndexOf('}')).trim();
  const base = indentOf(line);
  const out = [];
  for (let i = index + 1; i < Math.min(lines.length, index + limit); i++) {
    if (!lines[i].trim()) continue;
    if (indentOf(lines[i]) <= base) break;
    out.push(lines[i].trim());
  }
  return out.join('\n');
}

export function audit(target) {
  const { file, text, lines } = target;
  const all = text.split(/\r?\n/).map((l) => l.slice(0, 2000));
  const findings = [];
  const levels = {};
  const seen = new Set();
  const add = (line, severity, rule, message) => seen.has(`${line} ${rule}`) || (seen.add(`${line} ${rule}`), findings.push({ file, line, severity, rule, message }));
  const hasLogger = all.some((l) => CALL.test(l));
  for (const row of lines) {
    const { line } = row;
    const raw = codeOf(row, file, all);
    if (!raw.trim()) continue;
    const call = raw.match(CALL);
    const print = !call && raw.match(CONSOLE);
    if (call || print) {
      const level = call ? call[1].toLowerCase().replace(/^log/, '').replace('information', 'info').replace('warning', 'warn').replace('exception', 'error') : 'console';
      levels[level] = (levels[level] || 0) + 1;
      const args = raw.slice((call || print).index + (call || print)[0].length - 1);
      const values = args.replace(/(["'])(?:(?!\1).){0,400}\1(?!\s?:)/g, '""');
      if (SECRET.test(values) && !REDACTED.test(args)) add(line, 'high', 'secret-in-log', 'a secret or personal number goes to the log: log an id, or redact in the logger so that nobody can forget it');
      else if (WHOLE.test(args)) add(line, 'high', 'whole-object-in-log', 'a whole request or user goes to the log, with its headers and fields: name the fields you need');
      if (call && GLUED.test(args)) add(line, 'low', 'glued-message', 'the values are inside the text: a constant message plus fields can be searched and counted');
      if (print && hasLogger) add(line, 'medium', 'console-next-to-logger', 'the file has a logger: this line has no level, no time and no request id');
      if (level === 'debug' || level === 'info' || level === 'console') for (let i = line - 2; i >= Math.max(0, line - 6); i--) {
        if (indentOf(all[i] || '') < indentOf(all[line - 1] || '') && LOOP.test(all[i])) { add(line, 'low', 'log-in-loop', 'one line per item: log the count once after the loop'); break; }
      }
    }
    const caught = raw.match(CAUGHT);
    if (!caught) continue;
    if (row.part && !raw.includes('}', caught.index)) continue;
    const body = row.part ? bodyAfter([raw.slice(caught.index)], 0) : bodyAfter(all, line - 1);
    const name = caught[1] || caught[2];
    const code = body.split('\n').filter((l) => !/^(?:\/\/|#|\*|\/\*)/.test(l)).join('\n');
    if (!code || /^(?:pass|return;?|continue;?|\.\.\.)$/.test(code)) add(line, 'high', 'swallowed-error', body ? 'the error is dropped; a comment does not reach the log' : 'the error disappears: handle it, log it, or let it rise');
    else {
      const logged = code.split('\n').find((l) => CALL.test(l) || CONSOLE.test(l));
      if (logged && /^(?:throw|raise)\b/m.test(code)) add(line, 'medium', 'logged-and-thrown', 'logged here and again where it is caught: do one of the two');
      if (logged && name && new RegExp(`\\b${name}(?:\\.|->)(?:message|getMessage\\(\\))`).test(logged) && !/stack|exc_info|exception|cause/i.test(logged)) add(line, 'medium', 'no-stack', `only the message of ${name} is kept: pass the error itself, the stack says where`);
    }
  }
  return { findings, levels, console: Boolean(levels.console) };
}

export function format(r) {
  const levels = Object.entries(r.levels).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(', ');
  const lines = [`log-audit: ${r.files} file(s) [${r.mode === 'diff' ? `changed against ${r.base}` : r.mode}], ${levels || 'no log call'}; ${r.findings.length} finding(s)`];
  lines.push(...r.findings.slice(0, 40).map((f) => `${f.severity.padEnd(6)} ${f.file}:${f.line}  ${f.rule}  ${f.message}`));
  if (r.findings.length > 40) lines.push(`... ${r.findings.length - 40} more (--json lists all)`);
  return lines.map(shown).join('\n');
}

function main(argv) {
  let opts;
  let picked;
  try {
    opts = readArgs(argv, ['base']);
    if (opts.help) throw new Error('usage: log-audit.mjs [files or folders...] [--all] [--base <ref>] [--json]');
    const named = new Set(opts._);
    picked = targetsOf({ paths: opts._, all: opts.all, base: opts.base, keep: (f) => CODE.test(f) && (named.has(f) || !LEFT_OUT.test(f)) });
  } catch (error) { console.error(error.message); return 2; }
  if (picked.unread.length || picked.left) console.error(unreadNote(picked.unread, picked.left));
  const parts = picked.targets.map(audit);
  const levels = {};
  for (const p of parts) for (const [k, v] of Object.entries(p.levels)) levels[k] = (levels[k] || 0) + v;
  const order = { high: 0, medium: 1, low: 2 };
  const findings = parts.flatMap((p) => p.findings).sort((a, b) => order[a.severity] - order[b.severity] || a.file.localeCompare(b.file) || a.line - b.line);
  const result = { mode: picked.mode, base: picked.base, files: picked.targets.length, unread: picked.unread, levels, findings };
  console.log(opts.json ? json(result) : format(result));
  return findings.some((f) => f.severity === 'high') ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
