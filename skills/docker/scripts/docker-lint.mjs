#!/usr/bin/env node
/*
 * Reviews Dockerfiles and compose files: pinned images, non-root user, layer caching, slim installs,
 * secrets, healthchecks, exposed databases. Adds hadolint findings when hadolint is installed.
 * Usage: node docker-lint.mjs [files...] [--json]      (default: every Dockerfile and compose file in the repo)
 */

import { runFile, runSync } from './launch.mjs';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseYaml } from './yaml-lite.mjs';

const SECRET_NAME = /(PASSWORD|PASSWD|SECRET|TOKEN|API_?KEY|PRIVATE_?KEY|ACCESS_?KEY)/i;
const DB_PORT = /^(5432|3306|27017|6379|9200|5672|1433|11211)$/;

export function instructions(text) {
  const out = [];
  let buffer = '';
  let start = 0;
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!buffer && (!line || line.startsWith('#'))) return;
    if (!buffer) start = i + 1;
    buffer += `${buffer ? ' ' : ''}${line.replace(/\\$/, '').trim()}`;
    if (!line.endsWith('\\')) {
      const m = buffer.match(/^(\w+)\s*(.*)$/);
      if (m) out.push({ line: start, instr: m[1].toUpperCase(), args: m[2] });
      buffer = '';
    }
  });
  return out;
}

export function lintDockerfile(file, text) {
  const list = instructions(text);
  const f = [];
  const add = (line, severity, rule, message) => f.push({ file, line, severity, rule, message });
  const froms = list.filter((i) => i.instr === 'FROM');
  const stageNames = new Set(froms.map((i) => i.args.match(/\bAS\s+(\S+)/i)?.[1]?.toLowerCase()).filter(Boolean));
  for (const from of froms) {
    const image = from.args.replace(/--platform=\S+\s+/, '').split(/\s+/)[0];
    if (stageNames.has(image.toLowerCase()) || image === 'scratch') continue;
    if (!image.includes(':') && !image.includes('@')) add(from.line, 'high', 'unpinned-image', `${image} has no tag: pin a version (and ideally a digest)`);
    else if (/:latest$/.test(image)) add(from.line, 'high', 'unpinned-image', `${image}: avoid :latest, pin a version`);
  }
  const lastFrom = froms.length ? froms[froms.length - 1].line : 0;
  const finalStage = list.filter((i) => i.line >= lastFrom);
  const user = finalStage.filter((i) => i.instr === 'USER').pop();
  if (!user || /^(root|0)(:|$)/.test(user.args.trim())) add(user?.line || lastFrom || 1, 'high', 'root-user', 'final stage runs as root: add a non-root USER (e.g. USER node / USER 1000)');
  if (!list.some((i) => i.instr === 'HEALTHCHECK') ) add(lastFrom || 1, 'low', 'no-healthcheck', 'no HEALTHCHECK (fine if the orchestrator probes the container; otherwise add one)');
  let copiedAll = null;
  for (const i of list) {
    const a = i.args;
    if (i.instr === 'FROM') copiedAll = null;
    if (i.instr === 'COPY' && /(^|\s)\.\s+\S+$/.test(a) && !/--from=/.test(a)) copiedAll = i;
    if (i.instr === 'RUN') {
      if (/apt-get install/.test(a) && !/--no-install-recommends/.test(a)) add(i.line, 'medium', 'apt-slim', 'apt-get install without --no-install-recommends');
      if (/apt-get install/.test(a) && !/rm -rf \/var\/lib\/apt\/lists/.test(a)) add(i.line, 'medium', 'apt-cache', 'apt lists not removed in the same RUN (rm -rf /var/lib/apt/lists/*)');
      if (/apt-get (dist-)?upgrade/.test(a)) add(i.line, 'low', 'apt-upgrade', 'apt-get upgrade in an image: prefer a newer base image');
      if (/apk add/.test(a) && !/--no-cache/.test(a)) add(i.line, 'medium', 'apk-cache', 'apk add without --no-cache');
      if (/pip3? install/.test(a) && !/--no-cache-dir/.test(a)) add(i.line, 'low', 'pip-cache', 'pip install without --no-cache-dir');
      const npmArgs = a.match(/\bnpm (?:install|i)\b([^&;|]*)/);
      if (npmArgs && !npmArgs[1].split(/\s+/).some((t) => t && !t.startsWith('-'))) add(i.line, 'medium', 'npm-ci', 'bare npm install in an image: use npm ci (reproducible, honours the lockfile)');
      if (/(curl|wget)[^|]*\|\s*(ba)?sh/.test(a)) add(i.line, 'medium', 'curl-pipe-sh', 'piping a download into a shell: download, verify a checksum, then run');
      if (/\bsudo\b/.test(a)) add(i.line, 'low', 'sudo', 'sudo inside a Dockerfile is unnecessary');
      if (copiedAll && /(npm ci|npm install|yarn install|pnpm install|pip3? install -r|poetry install|composer install|bundle install|go mod download|mvn .*dependency|gradle .*dependencies)/.test(a)) {
        add(copiedAll.line, 'medium', 'cache-busting', 'COPY . . before installing dependencies: copy the manifest and lockfile first, install, then copy the source');
        copiedAll = null;
      }
    }
    if (i.instr === 'ADD' && !/^https?:|\.tar(\.\w+)?(\s|$)/.test(a.split(/\s+/).find((x) => !x.startsWith('--')) || '')) add(i.line, 'low', 'add-vs-copy', 'ADD for local files: use COPY');
    if ((i.instr === 'ENV' || i.instr === 'ARG') && SECRET_NAME.test(a) && /=\s*\S+/.test(a) && !/=\s*(\$|""|''|$)/.test(a)) add(i.line, 'high', 'secret-in-image', `${i.instr} with a secret-looking value is baked into the image: pass it at runtime or use build secrets (RUN --mount=type=secret)`);
    if (i.instr === 'EXPOSE' && /\b22\b/.test(a)) add(i.line, 'medium', 'ssh', 'exposing SSH from an app container');
    if ((i.instr === 'CMD' || i.instr === 'ENTRYPOINT') && !a.trim().startsWith('[')) add(i.line, 'low', 'shell-form', `${i.instr} in shell form: signals do not reach the app; use the JSON form ["cmd", "arg"]`);
    if (i.instr === 'WORKDIR' && !a.trim().startsWith('/') && !a.trim().startsWith('$')) add(i.line, 'low', 'relative-workdir', 'relative WORKDIR');
  }
  if (froms.length === 1 && list.some((i) => i.instr === 'RUN' && /(npm run build|yarn build|pnpm build|go build|mvn .*package|gradle .*build|cargo build)/.test(i.args))) {
    add(froms[0].line, 'medium', 'single-stage', 'build tools end up in the runtime image: use a multi-stage build (build stage + slim runtime stage)');
  }
  return f;
}

export function lintCompose(file, text) {
  const f = [];
  const add = (severity, rule, message) => f.push({ file, line: 0, severity, rule, message });
  let doc;
  try {
    doc = parseYaml(text) || {};
  } catch (error) {
    add('low', 'parse', `could not parse: ${error.message}`);
    return f;
  }
  const lineOf = (needle) => {
    const i = text.split('\n').findIndex((l) => l.includes(needle));
    return i >= 0 ? i + 1 : 0;
  };
  if (doc.version) add('low', 'obsolete-version', 'the top-level "version" key is obsolete in Compose v2');
  for (const [name, svc] of Object.entries(doc.services || {})) {
    if (!svc || typeof svc !== 'object') continue;
    const at = (needle, severity, rule, message) => f.push({ file, line: lineOf(needle) || lineOf(`${name}:`), severity, rule, message: `${name}: ${message}` });
    const image = String(svc.image || '');
    if (image && !image.includes('${') && (!image.includes(':') || /:latest$/.test(image))) at(image, 'medium', 'unpinned-image', `image ${image} is not pinned to a version`);
    for (const port of [].concat(svc.ports || [])) {
      const p = typeof port === 'object' ? `${port.published}:${port.target}` : String(port);
      const parts = p.split(':');
      const target = parts[parts.length - 1].split('/')[0];
      if (DB_PORT.test(target) && parts.length === 2) at(p, 'medium', 'exposed-db', `port ${p} publishes a data store on all interfaces: bind to 127.0.0.1 ("127.0.0.1:${p}") or do not publish it`);
    }
    const env = Array.isArray(svc.environment) ? Object.fromEntries(svc.environment.map((e) => String(e).split(/=(.*)/s))) : svc.environment || {};
    for (const [key, value] of Object.entries(env)) {
      if (SECRET_NAME.test(key) && value && !String(value).includes('${') && String(value).length >= 3) at(key, 'medium', 'plain-secret', `${key} has a literal value: use an env_file outside git, \${VAR} substitution or secrets`);
    }
    if (svc.privileged) at('privileged', 'high', 'privileged', 'privileged: true gives the container full host access');
    for (const v of [].concat(svc.volumes || [])) if (String(typeof v === 'object' ? v.source : v).includes('docker.sock')) at('docker.sock', 'high', 'docker-socket', 'mounting the Docker socket gives root on the host');
    const deps = svc.depends_on;
    if (deps && Array.isArray(deps)) {
      for (const dep of deps) {
        const target = doc.services?.[dep];
        if (target && !target.healthcheck && /postgres|mysql|mariadb|mongo|redis|rabbit/i.test(String(target.image || dep))) at('depends_on', 'low', 'startup-order', `depends_on ${dep} without a healthcheck + condition: service_healthy (the app may start before the DB accepts connections)`);
      }
    }
    if (!svc.restart && !svc.deploy && (svc.image || svc.build)) at(`${name}:`, 'low', 'restart', 'no restart policy (fine for dev; set restart: unless-stopped for long-running services)');
  }
  return f;
}

function hadolint(file) {
  const r = runSync('hadolint', ['-f', 'json', file], { encoding: 'utf8' });
  if (r.error) return null;
  try {
    return JSON.parse(r.stdout || '[]').map((h) => ({ file, line: h.line, severity: h.level === 'error' ? 'high' : h.level === 'warning' ? 'medium' : 'low', rule: h.code, message: `${h.message} (hadolint)` }));
  } catch {
    return null;
  }
}

function main(argv) {
  let root = process.cwd();
  try { root = runFile('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch {}
  let files = argv.filter((a) => !a.startsWith('--')).map((f) => path.resolve(f));
  if (!files.length) {
    let list = [];
    try { list = runFile('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).split('\n'); } catch {}
    files = list.filter((f) => /(^|\/)(Dockerfile[^/]*|Containerfile|(docker-)?compose[^/]*\.ya?ml)$/.test(f) && !/node_modules\//.test(f)).map((f) => path.join(root, f));
  }
  const findings = [];
  let usedHadolint = false;
  for (const full of files.filter((f) => existsSync(f))) {
    const rel = path.relative(root, full).replace(/\\/g, '/');
    const text = readFileSync(full, 'utf8');
    if (/\.ya?ml$/.test(full)) findings.push(...lintCompose(rel, text));
    else {
      findings.push(...lintDockerfile(rel, text));
      const extra = hadolint(full);
      if (extra) {
        usedHadolint = true;
        findings.push(...extra.map((h) => ({ ...h, file: rel })));
      }
    }
    const ctx = path.dirname(full);
    if (!/\.ya?ml$/.test(full) && !existsSync(path.join(ctx, '.dockerignore')) && !existsSync(path.join(root, '.dockerignore'))) findings.push({ file: rel, line: 0, severity: 'medium', rule: 'no-dockerignore', message: 'no .dockerignore: node_modules, .git and .env may be sent to the build context and copied into the image' });
  }
  if (argv.includes('--json')) {
    console.log(JSON.stringify({ files: files.length, hadolint: usedHadolint, findings }, null, 2));
  } else {
    console.log(`docker-lint: ${files.length} file(s), ${findings.length} finding(s)${usedHadolint ? ' (incl. hadolint)' : ' (hadolint not installed: built-in checks only)'}`);
    const order = { high: 0, medium: 1, low: 2 };
    for (const f of findings.sort((a, b) => order[a.severity] - order[b.severity] || a.file.localeCompare(b.file))) console.log(`${f.severity.padEnd(6)} ${f.file}${f.line ? `:${f.line}` : ''}  ${f.rule}  ${f.message}`);
  }
  process.exitCode = findings.some((f) => f.severity === 'high') ? 1 : 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
