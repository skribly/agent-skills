/*
 * Reads what package.json, composer.json and requirements.txt ask for, and says for every entry where it comes from:
 * "registry" (a name to look up, an npm: alias under its real name), "local" (workspace, file and link entries) or
 * "other" (git, URL, GitHub shorthand, pip options and every line that is not fully understood). Nothing is dropped
 * without a word: what cannot be vetted comes back with the reason. An address can hold a password, so only its host is
 * ever repeated.
 * A requirements line has to be understood whole, overrides count when they lead to another name or address, and a new
 * version alone is no new entry (keyOf).
 */

export function clean(value, max = 160) {
  const line = String(value ?? '')
    .slice(0, max * 4)
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}\p{Co}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return line.length > max ? `${line.slice(0, max - 3)}...` : line;
}

const UNVETTED = 'cannot be vetted here; read the source and pin a commit or a hash';

export function hostOf(address) {
  const m = /^(?:[a-z][a-z0-9+.-]*:)?\/\/(?:[^/\s]*@)?([a-z0-9.-]{1,100})(?=[:/?#\s]|$)/i.exec(address) || /^(?:[^/\s@]*@)([a-z0-9.-]{1,100}):/i.exec(address);
  if (m) return m[1];
  if (/^(github|gitlab|bitbucket|gist):/.test(address)) return `${address.split(':')[0].replace('gist', 'gist.github')}.${address.startsWith('bitbucket') ? 'org' : 'com'}`;
  return null;
}
const other = (name, spec, why) => {
  const host = hostOf(spec);
  return { name: clean(name, 100), version: null, from: 'other', spec, why: why || `not from the registry (${host ? `an address on ${host}` : 'its origin is not one this script knows'}): ${UNVETTED}` };
};
const local = (name, spec) => ({ name: clean(name, 100), version: null, from: 'local', spec, why: 'a folder, file or workspace of the project; not looked up' });

const RANGE = /^[\w\s.*^~<>=|+-]*$/;
const STARTS_AS_RANGE = /^[v=^~<>\s]*(\d+|[xX*])([\s.|<>=^~+-]|$)/;
const exact = (v) => (/^[\w.+-]+$/.test(v) && !/^[xX]$/.test(v) ? v : null);

export function npmEntry(name, value) {
  if (typeof value !== 'string' || value.length > 2000) return other(name, '', `its version is not a short text: ${UNVETTED}`);
  const spec = value.trim();
  if (/^npm:/.test(spec)) {
    const rest = spec.slice(4);
    const alias = /^(@[^/@\s]+\/[^/@\s]+|[^/@\s]+)(?:@(.*))?$/.exec(rest);
    if (STARTS_AS_RANGE.test(rest) && alias?.[2] === undefined) return npmEntry(name, rest);
    if (!alias || !RANGE.test(alias[2] || '')) return other(name, spec);
    return { name: alias[1], version: exact(alias[2] || ''), from: 'registry', spec, ...(alias[1] === name ? {} : { alias: clean(name, 100) }) };
  }
  if (/^catalog:/.test(spec)) return { name, version: null, from: 'registry', spec, note: 'its version stands in the workspace catalog; check there that it is no alias or address' };
  if (/^(workspace|file|link|portal):|^(\.\.?|~)?\/|^\.\.?$|^[^:/]+\.(tgz|tar|tar\.gz)$/.test(spec)) return local(name, spec);
  if (RANGE.test(spec)) return { name, version: exact(spec), from: 'registry', spec };
  return /^[\w.-]+\/[\w.-]+(#.*)?$/.test(spec) ? { ...other(name, `github:${spec}`), spec } : other(name, spec);
}

const SPECIFIER = /^(===|==|~=|!=|<=|>=|<|>)\s*([A-Za-z0-9._*+!-]+)$/;
const MARKER = /^[\w\s.'"<>=!~(),+*-]+$/;
const OPTION = {
  '-r': 'reads another requirements file; vet that file too',
  '--requirement': 'reads another requirements file; vet that file too',
  '-c': 'reads a constraints file; vet that file too',
  '--constraint': 'reads a constraints file; vet that file too',
  '-e': `an editable install from a folder or an address: ${UNVETTED}`,
  '--editable': `an editable install from a folder or an address: ${UNVETTED}`
};
const INDEX_OPTION = /^(-i|-f|--index-url|--extra-index-url|--find-links|--no-index|--trusted-host|--pypi-url)$/;

const OPTION_SPACE = /\s/;

function splitOptions(rest) {
  const words = [];
  let copied = 0;
  let at = 0;
  while (at < rest.length) {
    if (!OPTION_SPACE.test(rest[at])) {
      at += 1;
      continue;
    }
    const start = at;
    while (at < rest.length && OPTION_SPACE.test(rest[at])) at += 1;
    if (rest.startsWith('--', at)) {
      words.push(rest.slice(copied, start));
      copied = at;
    }
  }
  words.push(rest.slice(copied));
  return words;
}

export function requirement(raw) {
  if (raw.length > 20000) return other('a line', '', `a line of ${raw.length} characters: ${UNVETTED}`);
  const text = raw.replace(/(^|\s)#.*$/, '').trim();
  if (!text) return null;
  if (text.startsWith('-')) {
    const flag = /^(--[a-z-]+|-[a-z])/i.exec(text)?.[1] || '-';
    const why = OPTION[flag] || (INDEX_OPTION.test(flag) ? 'changes where every package of this file comes from; ask who runs that source' : 'an option that changes how packages are installed');
    return { ...other(flag, text, why), index: INDEX_OPTION.test(flag) };
  }
  const name = /^[A-Za-z0-9][A-Za-z0-9._-]{0,213}/.exec(text)?.[0];
  if (!name) return other('a path or an address', text);
  let rest = text.slice(name.length).trim();
  const unread = () => other(name, text, `the line is not a plain requirement (name, extras, versions, markers, hashes): ${UNVETTED}`);
  const extras = /^\[[A-Za-z0-9._,\s-]*\]/.exec(rest);
  if (extras) rest = rest.slice(extras[0].length).trim();
  if (rest.startsWith('@') || /^(:|\+)/.test(rest) || (!extras && /^[/\\]/.test(rest))) return other(name, rest.startsWith('@') ? rest.slice(1).trim() : text);
  if (/\.(whl|zip|tar\.gz|tgz)$/i.test(name)) return other(name, text);
  const words = splitOptions(rest);
  if (/^--/.test(rest)) words.unshift('');
  if (!words.slice(1).filter(Boolean).every((w) => /^--hash[=\s]\s*(sha256|sha384|sha512):[0-9a-f]{64,128}\s*$/i.test(w))) return unread();
  const cut = words[0].indexOf(';');
  const marker = cut === -1 ? null : words[0].slice(cut + 1).trim();
  if (marker !== null && (!MARKER.test(marker) || !/\b(python_version|python_full_version|os_name|sys_platform|platform_\w+|implementation_\w+|extra)\b/.test(marker))) return unread();
  let versions = (cut === -1 ? words[0] : words[0].slice(0, cut)).trim();
  if (versions.startsWith('(') && versions.endsWith(')')) versions = versions.slice(1, -1).trim();
  const parts = versions ? versions.split(',').map((p) => SPECIFIER.exec(p.trim())) : [];
  if (parts.some((p) => !p)) return unread();
  const pinned = parts.length === 1 && /^={2,3}$/.test(parts[0][1]) && !parts[0][2].includes('*') ? parts[0][2] : null;
  return { name, version: pinned, from: 'registry', spec: text };
}

function overridden(group, name = '') {
  return Object.entries(group || {}).flatMap(([key, value]) => {
    if (value && typeof value === 'object') return overridden(value, key === '.' ? name : key);
    const entry = npmEntry(key === '.' ? name : key, String(value).startsWith('$') ? '*' : value);
    return entry.from === 'registry' && !entry.alias ? [] : [entry];
  });
}

export function dependencies(file, content) {
  if (file === 'requirements.txt') return String(content).replace(/\\\r?\n/g, ' ').split(/\r?\n/).map(requirement).filter(Boolean);
  let doc;
  try {
    doc = JSON.parse(content.replace(/^\uFEFF/, ''));
  } catch {
    throw new Error(`${file} is not valid JSON, so its dependencies cannot be read`);
  }
  const entries = (...groups) => groups.flatMap((g) => Object.entries(g || {}));
  if (file === 'composer.json')
    return entries(doc?.require, doc?.['require-dev'])
      .filter(([n]) => n.includes('/'))
      .map(([name, v]) => ({ name, version: /^v?\d+\.\d+\.\d+[\w.+-]*$/.test(v) ? v : null, from: 'registry', spec: String(v) }));
  return [
    ...entries(doc?.dependencies, doc?.devDependencies, doc?.optionalDependencies, doc?.peerDependencies).map(([n, v]) => npmEntry(n, v)),
    ...overridden(doc?.overrides), ...overridden(doc?.resolutions), ...overridden(doc?.pnpm?.overrides)
  ];
}

export const keyOf = (e) => [e.from, e.name.toLowerCase().replace(/[._-]+/g, '-'), e.alias || '', e.from === 'registry' ? '' : e.spec].join('\n');

export function typed(spec, ecosystem) {
  if (ecosystem === 'pypi') return requirement(spec.replace(/^([A-Za-z0-9._-]+)@([\w.!+-]+)$/, '$1==$2')) || other('a line', spec);
  const m = (ecosystem === 'npm' ? /^((?:@[^/@\s:]+\/)?[^/@\s:]+)(?:@(.*))?$/ : /^([^@:\s]+)(?:[@:](.*))?$/).exec(spec);
  if (ecosystem === 'npm') {
    const entry = m ? npmEntry(m[1], m[2] || '') : npmEntry('an address', spec);
    return entry.from === 'local' ? other('a path', spec, 'a folder or file, not a valid package name') : entry;
  }
  return m ? { name: m[1], version: m[2] && /^v?\d/.test(m[2]) ? m[2] : null, from: 'registry', spec } : other('an address', spec);
}
