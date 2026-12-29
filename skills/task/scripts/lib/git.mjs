/*
 * This file provides small helpers for reading repository information with Git.
 * It runs Git commands and parses repository roots, branches, and remotes for task workflows.
 * canonical gives the real, long form of a folder (Windows 8.3 short names such as RUNNER~1 expanded, symlinks
 * followed), so a root read from Git and a working folder given by the caller compare and relate.
 */

import { realpathSync } from 'node:fs';
import path from 'node:path';
import { runFile } from '../launch.mjs';

export function git(args, cwd) {
  try {
    return runFile('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).trim();
  } catch {
    return null;
  }
}

export const canonical = (p) => {
  const full = path.resolve(p);
  try { return realpathSync.native(full); } catch { return full; }
};

export const repoRoot = (cwd) => {
  const top = git(['rev-parse', '--show-toplevel'], cwd);
  return top ? canonical(top) : null;
};

export const currentBranch = (cwd) => git(['branch', '--show-current'], cwd) || '';

function remotePath(pathname) {
  let start = 0;
  while (start < pathname.length && pathname[start] === '/') start += 1;
  const value = pathname.slice(start).replace(/\.git$/, '');
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end -= 1;
  return value.slice(0, end);
}

export function parseRemote(url) {
  if (!url) return null;
  const scp = url.match(/^(?:[\w.-]+@)?([\w.-]+):(?!\/\/)(.+?)(?:\.git)?\/?$/);
  if (scp && !/^[a-z]+:\/\//i.test(url)) return { host: scp[1].toLowerCase(), path: scp[2] };
  try {
    const u = new URL(url);
    return { host: u.hostname.toLowerCase(), path: remotePath(u.pathname) };
  } catch {
    return null;
  }
}

export const originRemote = (cwd) => parseRemote(git(['remote', 'get-url', 'origin'], cwd));
