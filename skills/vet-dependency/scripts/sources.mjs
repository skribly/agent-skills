/*
 * Finds out whether this project or this user installs from a private source, so that no private name is sent to a
 * public registry: the npm configuration (project, user and global .npmrc, npm_config_* variables, yarn and pnpm
 * files), the index options of pip and uv, and the repositories of Composer. Of those files only the lines that name a
 * registry, a scope or an index are looked at; an address or a token is never kept, returned or printed.
 * Files are read in the project folder and the ones above it up to the root of the repository.
 */
import { existsSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PUBLIC = {
  npm: /^https?:\/\/registry\.(npmjs\.org|yarnpkg\.com)\/?$/,
  pypi: /^https:\/\/(pypi\.org|pypi\.python\.org)\/simple\/?$/,
  packagist: /^https:\/\/(repo\.)?packagist\.org\/?$/
};
const bare = (v) => String(v).trim().replace(/^(['"])(.*)\1$/, '$2').trim();
const lines = (file, keep) => {
  try {
    return readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => keep.test(l));
  } catch {
    return [];
  }
};

export function privateScopes(npmrc) {
  const scopes = [];
  let ownDefault = false;
  for (const line of String(npmrc).split(/\r?\n/)) {
    const m = /^\s*["']?(?:(@[^:\s]+):)?registry["']?\s*=\s*(\S.*)$/i.exec(line);
    if (!m || PUBLIC.npm.test(bare(m[2]))) continue;
    if (m[1]) scopes.push(m[1].toLowerCase());
    else ownDefault = true;
  }
  return { scopes, ownDefault };
}

function upwards(project) {
  const out = [];
  for (let dir = path.resolve(project); ; dir = path.dirname(dir)) {
    out.push(dir);
    if (existsSync(path.join(dir, '.git')) || dir === path.dirname(dir)) break;
  }
  return existsSync(path.join(out.at(-1), '.git')) ? out : [path.resolve(project)];
}

function npmSources(dirs, env, home) {
  const setting = (name) => Object.entries(env).find(([k]) => k.toLowerCase() === `npm_config_${name}`)?.[1];
  const prefix = setting('prefix') || env.PREFIX || (process.platform === 'win32' ? path.join(env.APPDATA || home, 'npm') : path.resolve(path.dirname(process.execPath), '..'));
  const files = [...dirs.map((d) => path.join(d, '.npmrc')), setting('userconfig') || path.join(home, '.npmrc'), setting('globalconfig') || path.join(prefix, 'etc', 'npmrc')];
  const text = files.flatMap((f) => lines(f, /registry["']?\s*=/i));
  for (const [key, value] of Object.entries(env)) {
    const m = /^npm_config_((?:@[^:]+:)?registry)$/i.exec(key);
    if (m && value) text.push(`${m[1]}=${value}`);
  }
  const own = privateScopes(text.join('\n'));
  let anyScope = false;
  for (const dir of [...dirs, home]) {
    for (const l of lines(path.join(dir, '.yarnrc.yml'), /^\s*(npmRegistryServer|npmScopes)\s*:/)) {
      if (/npmScopes/.test(l)) anyScope = true;
      else if (!PUBLIC.npm.test(bare(l.slice(l.indexOf(':') + 1)))) own.ownDefault = true;
    }
    for (const l of lines(path.join(dir, '.yarnrc'), /^\s*registry\s/)) if (!PUBLIC.npm.test(bare(l.trim().slice(8)))) own.ownDefault = true;
    if (lines(path.join(dir, 'pnpm-workspace.yaml'), /^registries\s*:/).length) anyScope = true;
  }
  return { ...own, anyScope };
}

function pipSources(dirs, env, home) {
  for (const key of ['PIP_INDEX_URL', 'PIP_EXTRA_INDEX_URL', 'UV_INDEX_URL', 'UV_EXTRA_INDEX_URL', 'UV_DEFAULT_INDEX', 'UV_INDEX'])
    if (env[key] && !env[key].trim().split(/\s+/).every((v) => PUBLIC.pypi.test(v))) return true;
  if (env.PIP_FIND_LINKS || env.PIP_NO_INDEX) return true;
  const config = env.XDG_CONFIG_HOME || path.join(home, '.config');
  const files = [
    env.PIP_CONFIG_FILE, '/etc/pip.conf', '/etc/xdg/pip/pip.conf', path.join(home, '.pip', 'pip.conf'), path.join(config, 'pip', 'pip.conf'),
    path.join(home, 'Library', 'Application Support', 'pip', 'pip.conf'), env.APPDATA && path.join(env.APPDATA, 'pip', 'pip.ini'),
    env.VIRTUAL_ENV && path.join(env.VIRTUAL_ENV, 'pip.conf'), ...dirs.flatMap((d) => [path.join(d, '.venv', 'pip.conf'), path.join(d, 'venv', 'pip.conf')])
  ].filter(Boolean);
  const own = (l) => !PUBLIC.pypi.test(bare(l.slice(l.indexOf('=') + 1)));
  if (files.some((f) => lines(f, /^\s*(index[-_]url|extra[-_]index[-_]url|find[-_]links|no[-_]index)\s*[=:]/i).some(own))) return true;
  const option = /^\s*(-i|-f|--index-url|--extra-index-url|--find-links|--no-index)\b/;
  if (dirs.some((d) => lines(path.join(d, 'requirements.txt'), option).some((l) => !PUBLIC.pypi.test(bare(l.replace(option, '').replace(/^\s*=?/, '')))))) return true;
  const tables = /^\s*\[\[(tool\.uv\.index|tool\.poetry\.source|tool\.pdm\.source|index)\]\]|^\s*(index-url|extra-index-url|find-links)\s*=/;
  return [...dirs, path.join(config, 'uv')].some((d) => ['pyproject.toml', 'uv.toml'].some((f) => lines(path.join(d, f), tables).length > 0));
}

function composerSources(dirs, env, home) {
  const homes = [env.COMPOSER_HOME, path.join(home, '.composer'), path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'composer'), env.APPDATA && path.join(env.APPDATA, 'Composer')].filter(Boolean);
  return [...dirs.map((d) => path.join(d, 'composer.json')), ...homes.map((d) => path.join(d, 'config.json'))].some((file) => {
    if (!existsSync(file)) return false;
    try {
      const { repositories } = JSON.parse(readFileSync(file, 'utf8'));
      return Object.values(repositories || {}).some((r) => r === false || !(r?.type === 'composer' && PUBLIC.packagist.test(r.url || '')));
    } catch {
      return true;
    }
  });
}

export function privateSources(project, { env = process.env, home = os.homedir() } = {}) {
  const dirs = upwards(project);
  return { npm: npmSources(dirs, env, home), pypi: pipSources(dirs, env, home), packagist: composerSources(dirs, env, home) };
}

export function heldBack(entry, ecosystem, sources, confirmed = false) {
  const scope = entry.name.startsWith('@') ? entry.name.split('/')[0].toLowerCase() : null;
  if (ecosystem === 'npm' && scope && sources.npm.scopes.includes(scope)) return `${scope} has a registry of its own; not looked up, so the name stays here`;
  if (confirmed) return null;
  const unclear = ecosystem === 'npm' ? sources.npm.ownDefault || (scope && sources.npm.anyScope) : sources[ecosystem];
  return unclear ? 'a private source is configured for this project or user, so the name was not looked up; ask whether it is a public package, then run again with --public' : null;
}
