/*
 * This file provides small helpers for reading repository information with Git.
 * It runs Git commands and parses repository roots, branches, and remotes for task workflows.
 */

import path from 'node:path';
import { runFile } from '../launch.mjs';

export function git(args, cwd) {
  try {
    return runFile('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).trim();
  } catch {
    return null;
  }
}

export const repoRoot = (cwd) => {
  const top = git(['rev-parse', '--show-toplevel'], cwd);
  return top ? path.resolve(top) : null;
};

export const currentBranch = (cwd) => git(['branch', '--show-current'], cwd) || '';

export function parseRemote(url) {
  if (!url) return null;
  const scp = url.match(/^(?:[\w.-]+@)?([\w.-]+):(?!\/\/)(.+?)(?:\.git)?\/?$/);
  if (scp && !/^[a-z]+:\/\//i.test(url)) return { host: scp[1].toLowerCase(), path: scp[2] };
  try {
    const u = new URL(url);
    return { host: u.hostname.toLowerCase(), path: u.pathname.replace(/^\/+/, '').replace(/\.git$/, '').replace(/\/+$/, '') };
  } catch {
    return null;
  }
}

export const originRemote = (cwd) => parseRemote(git(['remote', 'get-url', 'origin'], cwd));
