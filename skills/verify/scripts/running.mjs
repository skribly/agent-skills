#!/usr/bin/env node
/*
 * What already runs for this project, read from the framework's own runtime signals, so `verify` reuses a running
 * dev server instead of starting a second copy and asks it for errors instead of running a full build.
 * Next.js 16+: .next/dev/lock (JSON with pid, port, hostname, appUrl, startedAt), its log
 * .next/dev/logs/next-development.log (browser errors are forwarded there and to the terminal) and the MCP endpoint
 * <appUrl>/_next/mcp (get_compilation_issues). Rails: tmp/pids/server.pid. A signal counts only when its process is
 * alive (signal 0, nothing is sent to it); a stale lock is reported as stale. Nothing is started or stopped, and the
 * only network use is a TCP connect to the port the lock names on this machine.
 * Usage: node running.mjs [dir] [--log [lines]] [--json]
 */

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ISSUE = /(error|warn|⨯|failed|unhandled|exception)/i;

const read = (file) => {
  try { return readFileSync(file, 'utf8'); } catch { return null; }
};

export function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (error) { return error.code === 'EPERM'; }
}

export function answers(port, timeout = 800) {
  return new Promise((resolve) => {
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return resolve(false);
    const socket = net.connect({ port, host: '127.0.0.1' });
    const done = (ok) => { socket.destroy(); resolve(ok); };
    socket.setTimeout(timeout, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

export function logIssues(text, lines = 20) {
  if (!text) return [];
  return text.split(/\r?\n/).filter((l) => ISSUE.test(l)).slice(-lines).map((l) => l.slice(0, 300));
}

export async function running(dir, { log = 0 } = {}) {
  const out = [];
  const nextLock = path.join(dir, '.next', 'dev', 'lock');
  const raw = read(nextLock);
  if (raw !== null) {
    let info = null;
    try { info = JSON.parse(raw); } catch {}
    const pid = Number(info?.pid);
    const port = Number(info?.port);
    const up = alive(pid);
    const entry = { framework: 'Next.js', signal: '.next/dev/lock', pid: up ? pid : null, state: !info ? 'unreadable' : up ? 'running' : 'stale' };
    if (info && up) {
      entry.url = typeof info.appUrl === 'string' && /^https?:\/\/[^\s]+$/.test(info.appUrl) ? info.appUrl : `http://localhost:${port}`;
      entry.answers = await answers(port);
      entry.mcp = `${entry.url.replace(/\/$/, '')}/_next/mcp`;
      const logFile = path.join(dir, '.next', 'dev', 'logs', 'next-development.log');
      if (existsSync(logFile)) entry.log = '.next/dev/logs/next-development.log';
      if (log && entry.log) entry.issues = logIssues(read(logFile), log);
    }
    out.push(entry);
  }
  const railsPid = read(path.join(dir, 'tmp', 'pids', 'server.pid'));
  if (railsPid !== null) {
    const pid = Number(railsPid.trim());
    out.push({ framework: 'Rails', signal: 'tmp/pids/server.pid', pid: alive(pid) ? pid : null, state: alive(pid) ? 'running' : 'stale' });
  }
  return out;
}

export function format(list) {
  if (!list.length) return 'nothing running found from framework signals (check docker compose ps and the profile dev port)';
  return list.map((e) => {
    if (e.state !== 'running') return `${e.framework}: ${e.signal} is ${e.state}; no server of it runs, start one if you need it`;
    const lines = [`${e.framework}: running, pid ${e.pid}${e.url ? `, ${e.url}${e.answers ? '' : ' (port does not answer yet)'}` : ''} - reuse it, do not start a second copy`];
    if (e.mcp) lines.push(`  compile issues: ${e.mcp} (get_compilation_issues) instead of a full build`);
    if (e.log) lines.push(`  log with forwarded browser errors: ${e.log}`);
    for (const issue of e.issues || []) lines.push(`  ${issue}`);
    return lines.join('\n');
  }).join('\n');
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};

if (isMain()) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--log');
  const log = at === -1 ? 0 : Number(args[at + 1]) > 0 ? Math.min(Number(args[at + 1]), 200) : 20;
  const dir = path.resolve(args.find((a, i) => !a.startsWith('--') && !(at !== -1 && i === at + 1 && /^\d+$/.test(a))) || '.');
  const list = await running(dir, { log });
  console.log(args.includes('--json') ? JSON.stringify(list, null, 2) : format(list));
}
