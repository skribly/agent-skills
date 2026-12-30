#!/usr/bin/env node
/*
 * Reads a stack trace and shows only what helps to find the cause: the error, the frames that lie in this project (the
 * innermost first), the source line of each and the commit that last changed it. Frames of frameworks, the runtime and
 * installed packages are counted, not printed. Knows the traces of Node.js and browsers, Python, PHP, Java and Kotlin,
 * Go, Ruby, .NET and Rust, also with log prefixes in front. A path from another machine or a container
 * (/app/src/cart.ts) is matched to the tracked file with the longest equal end. A frame in built or minified code is
 * named as such: it needs a source map before its line means anything.
 * Usage: node trace.mjs [trace-file] [--max 8] [--json]      (reads stdin without a file)
 *        exit 0 project frames found, 1 a trace with no project frame, 2 no trace found or wrong usage
 */
import { readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, json, MAX_LINE, readArgs, readText, repoRoot, shown as safe, trackedFiles } from './diff-lines.mjs';

const FRAMES = [
  { lang: 'python', re: /File "([^"]{1,500})", line (\d+)(?:, in (\S+))?/, pick: (m) => ({ file: m[1], line: m[2], fn: m[3] }) },
  { lang: 'dotnet', re: /\bat (\S[^()]{0,300})\([^()]{0,500}\) in (.{1,500}):line (\d+)/, pick: (m) => ({ file: m[2], line: m[3], fn: m[1] }) },
  { lang: 'php', re: /#\d+ (\/[^():]{1,500}|[A-Z]:[^():]{1,500})\((\d+)\): (\S{1,200})/, pick: (m) => ({ file: m[1], line: m[2], fn: m[3] }) },
  { lang: 'jvm', re: /\bat ([\w$.<>/@]{1,400})\((\w+\.(?:java|kt|scala|groovy)):(\d+)\)/, pick: (m) => ({ file: `${m[1].replace(/^.*\//, '').split('.').slice(0, -2).join('/')}/${m[2]}`, line: m[3], fn: m[1].split('.').slice(-2).join('.') }) },
  { lang: 'js', re: /\bat (?:async )?([^\s()][^()]{0,200}) \(([^()\s][^()]{0,500}):(\d+):\d+\)/, pick: (m) => ({ file: m[2], line: m[3], fn: m[1] }) },
  { lang: 'js', re: /\bat (?:async )?((?:file:\/\/|https?:\/\/|\/|[A-Za-z]:[\\/]|\.{1,2}\/|node:)[^\s()]{1,500}):(\d+):\d+/, pick: (m) => ({ file: m[1], line: m[2] }) },
  { lang: 'js', re: /^([\w$.<>/]{0,100})@((?:https?|file):\/\/[^\s]{1,500}):(\d+):\d+/, pick: (m) => ({ file: m[2], line: m[3], fn: m[1] }) },
  { lang: 'ruby', re: /([^\s:'"`]{1,400}\.rb):(\d+):in ['`]([^'`]{1,200})'/, pick: (m) => ({ file: m[1], line: m[2], fn: m[3] }) },
  { lang: 'go', re: /^\s*((?:\/|[A-Z]:)[^\s:]{1,400}\.go):(\d+)(?: \+0x[0-9a-f]+)?/, pick: (m) => ({ file: m[1], line: m[2] }) },
  { lang: 'rust', re: /^\s*at (\S{1,400}\.rs):(\d+)(?::\d+)?/, pick: (m) => ({ file: m[1], line: m[2] }) },
  { lang: 'php', re: /\bin (\/[^\s:]{1,400}\.php)(?::| on line )(\d+)/, pick: (m) => ({ file: m[1], line: m[2] }) }
];
const ERROR = /(?:^|\s)((?:[\w$]+[.\\])*[A-Z][\w$]*(?:Error|Exception|Panic|Failure|Fault)\b(?: \[[^\]]{1,80}\])?(?::.*)?)|^(panic: .+)|(PHP (?:Fatal|Parse) error: .+)|(thread '[^']{1,80}' .{0,20}panicked at .+)|^(Caused by: .+)/;
const BUILT = /(^|\/)(?:dist|build|\.next|out|public\/build)\/|\.min\.js|-[A-Za-z0-9_-]{8}\.js$/;

const clean = (file) => decodeURI(file.replace(/^(?:webpack(?:-internal)?|file|https?):\/\/(?:[^/]*\/)?/, (m) => (m.startsWith('file') ? '/' : '')).replace(/\\/g, '/').replace(/[?#].*$/, '').replace(/%(?![0-9a-f]{2})/gi, '%25'));

export function parseTrace(text) {
  const frames = [];
  const errors = [];
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.slice(0, MAX_LINE);
    let hit = null;
    for (const f of FRAMES) {
      const m = line.match(f.re);
      if (!m) continue;
      hit = { lang: f.lang, fn: '', ...f.pick(m) };
      hit.fn ||= '';
      hit.line = Number(hit.line);
      try { hit.file = clean(hit.file); } catch { hit.file = hit.file.replace(/\\/g, '/'); }
      break;
    }
    if (hit) frames.push(hit);
    const e = line.match(ERROR);
    if (e && !(hit && hit.lang === 'python')) {
      const message = (e[1] || e[2] || e[3] || e[4] || e[5]).trim().slice(0, 300);
      if (!errors.includes(message)) errors.push(message);
    }
  }
  const python = frames.length > 0 && frames.every((f) => f.lang === 'python');
  return { errors, frames: python ? frames.reverse() : frames };
}

export function matcher(files) {
  const byName = new Map();
  for (const file of files) {
    const name = file.split('/').pop();
    byName.set(name, [...(byName.get(name) || []), file]);
  }
  return (frame) => {
    const parts = frame.file.split('/').filter((p) => p && p !== '.');
    if (parts.some((p) => ['node_modules', 'vendor', 'site-packages', 'dist-packages', 'gems'].includes(p))) return null;
    let best = null;
    let score = 0;
    let tie = false;
    for (const file of byName.get(parts[parts.length - 1]) || []) {
      const own = file.split('/');
      let same = 0;
      while (same < own.length && same < parts.length && own[own.length - 1 - same] === parts[parts.length - 1 - same]) same += 1;
      if (same > score) { best = file; score = same; tie = false; } else if (same === score) tie = true;
    }
    if (!best) return null;
    const enough = score === best.split('/').length || score === parts.length || score >= 2;
    return enough && !(tie && score < parts.length) ? best : null;
  };
}

function lastChange(root, file, line) {
  try {
    const text = git(['blame', '-L', `${line},${line}`, '--porcelain', '--', file], root);
    const sha = text.slice(0, 8);
    if (/^0+$/.test(sha)) return 'not committed yet';
    const time = Number(text.match(/^author-time (\d+)$/m)?.[1]);
    return `${sha} ${new Date(time * 1000).toISOString().slice(0, 10)} ${(text.match(/^summary (.*)$/m)?.[1] || '').slice(0, 70)}`;
  } catch {
    return '';
  }
}

export function explain(root, text, { max = 8 } = {}) {
  const { errors, frames } = parseTrace(text);
  const find = matcher(trackedFiles(root));
  const own = [];
  let built = 0;
  const seen = new Set();
  for (const frame of frames) {
    const file = find(frame);
    if (!file) { if (BUILT.test(frame.file) && !frame.file.includes('node_modules')) built += 1; continue; }
    if (seen.has(`${file}:${frame.line}`)) continue;
    seen.add(`${file}:${frame.line}`);
    own.push({ ...frame, file });
  }
  const shown = own.slice(0, max).map((f) => {
    const source = readText(path.join(root, f.file))?.split(/\r?\n/)[f.line - 1];
    return { ...f, source: source === undefined ? null : source.replace(/\t/g, ' ').trim().slice(0, 160), changed: source === undefined ? '' : lastChange(root, f.file, f.line) };
  });
  return { errors, frames: frames.length, project: own.length, built, shown };
}

export function format(r) {
  const lines = [...r.errors.slice(0, 4).map((e) => `error: ${e}`), ...(r.errors.length > 4 ? [`... ${r.errors.length - 4} more error line(s)`] : []), `frames: ${r.frames}, in this project: ${r.project}${r.built ? `, in built code: ${r.built} (no source map: map them before trusting a line)` : ''}`];
  r.shown.forEach((f, i) => {
    lines.push(`${i + 1}. ${f.file}:${f.line}${f.fn ? `  ${f.fn}` : ''}`);
    lines.push(f.source === null ? '   the file is shorter than that: the trace comes from another version of the code' : `   ${f.source || '(blank line: the trace may come from another version)'}`);
    if (f.changed) lines.push(`   last changed: ${f.changed}`);
  });
  if (r.project > r.shown.length) lines.push(`... ${r.project - r.shown.length} more project frame(s)`);
  if (!r.project) lines.push('no frame lies in this repository: look at what the project passes in at the boundary, or run it where the trace was made');
  return lines.map(safe).join('\n');
}

function main(argv) {
  let opts;
  let text;
  try {
    opts = readArgs(argv, ['max']);
    if (opts.help || opts._.length > 1 || (opts.max && !/^\d{1,3}$/.test(opts.max))) throw new Error('usage: trace.mjs [trace-file] [--max 8] [--json]');
    text = readFileSync(opts._[0] ?? 0, 'utf8');
  } catch (error) { console.error(`trace: ${error.message}`); return 2; }
  let result;
  try { result = explain(repoRoot() || process.cwd(), text, { max: Number(opts.max || 8) }); } catch (error) { console.error(`trace: ${error.message}`); return 2; }
  const long = text.split('\n').filter((l) => l.length > MAX_LINE).length;
  if (long) console.error(`trace: ${long} line(s) over ${MAX_LINE} characters were read only up to there: put each frame on its own line`);
  if (!result.frames) { console.error('trace: no stack frame found in the input'); return 2; }
  console.log(opts.json ? json(result) : format(result));
  return result.project ? 0 : 1;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
