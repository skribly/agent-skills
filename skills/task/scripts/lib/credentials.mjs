/*
 * Tracker credentials: environment variables win over ~/.config/agent-skills/credentials.env.
 * Nothing here is ever written to a repository or printed.
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const KEYS = [
  'AGENT_SKILLS_TRACKER',
  'REDMINE_URL', 'REDMINE_API_KEY',
  'JIRA_URL', 'JIRA_EMAIL', 'JIRA_API_TOKEN', 'JIRA_PAT',
  'GITHUB_TOKEN', 'GH_TOKEN', 'GITHUB_API_URL',
  'GITLAB_URL', 'GITLAB_TOKEN',
  'LINEAR_API_KEY',
  'SKRIBLY_TRACKER_URL', 'SKRIBLY_TRACKER_TOKEN',
  'SKRYBA_TRACKER_URL', 'SKRYBA_TRACKER_TOKEN'
];

const FALLBACKS = { SKRIBLY_TRACKER_URL: 'SKRYBA_TRACKER_URL', SKRIBLY_TRACKER_TOKEN: 'SKRYBA_TRACKER_TOKEN' };

export const homeDir = (env = process.env) => env.AGENT_SKILLS_HOME || os.homedir();

export function configDir(env = process.env) {
  if (env.AGENT_SKILLS_CONFIG_DIR) return path.resolve(env.AGENT_SKILLS_CONFIG_DIR);
  return path.join(env.XDG_CONFIG_HOME || path.join(homeDir(env), '.config'), 'agent-skills');
}

export const credentialsFile = (env = process.env) => (env.AGENT_SKILLS_CREDENTIALS ? path.resolve(env.AGENT_SKILLS_CREDENTIALS) : path.join(configDir(env), 'credentials.env'));

export function parseEnv(text) {
  const out = {};
  for (const raw of String(text).replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    const double = value.match(/^"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/);
    const single = value.match(/^'([^']*)'\s*(?:#.*)?$/);
    if (double) value = double[1].replace(/\\n/g, '\n').replace(/\\"/g, '"');
    else if (single) value = single[1];
    else value = value.replace(/\s+#.*$/, '');
    out[match[1]] = value;
  }
  return out;
}

export function loadCredentials(env = process.env) {
  const file = credentialsFile(env);
  let values = {};
  if (existsSync(file)) {
    try { values = parseEnv(readFileSync(file, 'utf8')); } catch { values = {}; }
  }
  for (const key of KEYS) if (env[key]) values[key] = env[key];
  for (const [key, former] of Object.entries(FALLBACKS)) if (!values[key] && values[former]) values[key] = values[former];
  Object.defineProperty(values, '__file', { value: file, enumerable: false });
  return values;
}

export function permissionWarning(file) {
  if (process.platform === 'win32' || !existsSync(file)) return '';
  try {
    const mode = statSync(file).mode & 0o777;
    return mode & 0o077 ? `${file} is readable by other users (mode ${mode.toString(8)}); run: chmod 600 "${file}"` : '';
  } catch {
    return '';
  }
}
