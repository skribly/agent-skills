#!/usr/bin/env node
/*
 * Drift check of a project's agent docs: AGENTS.md, CLAUDE.md, GEMINI.md, .github/copilot-instructions.md and the
 * Markdown files directly in .docs/ (not .docs/TODO.md, .docs/archive/ or .docs/plan/, which other tools own).
 * It reads the inline code spans and the shell lines of fenced blocks and reports two kinds of drift:
 *   path    a span that names a file or folder below a folder of the repository (`src/http/router.ts`,
 *           `.docs/development.md`) that is gone while its parent folder is still there, from the root or from the
 *           doc's own folder; a `:line` or `#anchor` suffix is dropped. A path whose parent is missing too names
 *           something made at run time or kept in another repository (`.tasks/12/`, `skribly/core`) and is skipped,
 *           as are names of one segment (`scripts/`), which are read relative to the text around them, and every
 *           path of a line that names another repository as `owner/name` ("Master plan in `skribly/core`:
 *           `.docs/plan/`");
 *   script  `npm run <name>`, `npm test`, `npm start`, `pnpm|yarn|bun run <name>` whose script is not in the root
 *           package.json (skipped when the line names a workspace with -w, --workspace, --filter or -C).
 * URLs, globs, placeholders (<name>, {x}, ...), home and absolute paths, package names (@scope/name) and spans with
 * spaces are not paths. A line with `drift: ignore` in it, or the line after `<!-- drift: ignore -->`, is skipped.
 * Read-only; nothing is started. Usage: node drift.mjs [dir] [--json]
 * Exit codes: 0 no drift, 1 drift found, 2 usage error. Zero dependencies, Node 20+.
 */

import { existsSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DOCS = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', path.join('.github', 'copilot-instructions.md')];
const SKIPPED_DOCS = new Set(['TODO.md']);
const SHELL_FENCE = /^(?:bash|sh|shell|zsh|console|powershell|ps1|cmd)?$/i;
const RUNNERS = /(?:^|[\s;&|(`])(npm|pnpm|yarn|bun)\s+(run\s+|run-script\s+)?([A-Za-z0-9][\w:.-]*)/g;
const NPM_BUILTIN_SCRIPTS = new Set(['test', 'start', 'stop', 'restart']);
const WORKSPACE_FLAG = /(?:^|\s)(?:-w|--workspace(?:s)?|--filter|-F|-C|--prefix|--cwd)(?:[\s=]|$)/;
const FILE_EXT = /\.[A-Za-z0-9]{1,8}$/;

const readText = (file) => {
  try { return readFileSync(file, 'utf8'); } catch { return null; }
};

export function docFiles(root) {
  const files = ROOT_DOCS.filter((f) => existsSync(path.join(root, f)));
  const docs = path.join(root, '.docs');
  if (existsSync(docs) && statSync(docs).isDirectory()) {
    for (const entry of readdirSync(docs, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.md') && !SKIPPED_DOCS.has(entry.name)) files.push(`.docs/${entry.name}`);
    }
  }
  return files.sort();
}

export function pathCandidate(span) {
  let s = span.trim();
  if (!s || /\s/.test(s)) return null;
  if (/^[a-z][\w+.-]*:\/\//i.test(s) || s.startsWith('mailto:')) return null;
  if (/[*?<>{}$|=,;'"`\\]/.test(s) || s.includes('...') || s.includes('…')) return null;
  if (s.startsWith('@') || s.startsWith('~') || s.startsWith('/') || s.startsWith('-') || /^[A-Za-z]:[\\/]/.test(s)) return null;
  s = s.replace(/#.*$/, '').replace(/:\d+(?::\d+)?(?:-\d+)?$/, '');
  if (s.startsWith('./')) s = s.slice(2);
  if (!s || s === '.' || s.startsWith('../')) return null;
  const trimmed = s.replace(/\/$/, '');
  const parts = trimmed.split('/');
  if (parts.length < 2 || parts.some((part) => part === '' || part === '.' || part === '..')) return null;
  if (!parts.every((part) => /^[\w.@()[\]-]+$/.test(part))) return null;
  if (!FILE_EXT.test(trimmed) && !s.endsWith('/') && !/^\.?[\w-]+(?:\/[\w.@()[\]-]+)+$/.test(trimmed)) return null;
  return trimmed;
}

export function scriptCalls(line) {
  if (WORKSPACE_FLAG.test(line)) return [];
  const calls = [];
  for (const m of line.matchAll(RUNNERS)) {
    const [, tool, run, name] = m;
    if (run) calls.push({ tool, name, text: `${tool} run ${name}` });
    else if (tool === 'npm' && NPM_BUILTIN_SCRIPTS.has(name)) calls.push({ tool, name, text: `npm ${name}` });
  }
  return calls;
}

export function foreignRepository(root, span) {
  const m = span.trim().match(/^([A-Za-z0-9][\w-]*)\/([A-Za-z0-9][\w.-]*)$/);
  return Boolean(m) && !FILE_EXT.test(m[2]) && !existsSync(path.join(root, m[1]));
}

function spans(line) {
  const out = [];
  for (const m of line.matchAll(/(`+)([^`]+?)\1/g)) out.push(m[2]);
  return out;
}

const DRIFT_LINE_END = /[\n\r\u2028\u2029]/;

function withoutCommandComment(line) {
  let lastEnd = line.length - 1;
  while (lastEnd >= 0 && !DRIFT_LINE_END.test(line[lastEnd])) lastEnd -= 1;
  for (let at = lastEnd + 1; at < line.length; at += 1) {
    if (at > 0 && line[at] === '#' && /\s/.test(line[at - 1])) return line.slice(0, at - 1);
  }
  return line;
}

export function scan(root, file) {
  const text = readText(path.join(root, file));
  if (text === null) return [];
  const pkg = (() => { try { return JSON.parse(readText(path.join(root, 'package.json')) ?? 'null'); } catch { return null; } })();
  const scripts = pkg && typeof pkg.scripts === 'object' && pkg.scripts ? pkg.scripts : null;
  const findings = [];
  let fence = null;
  let ignoreNext = false;
  const lines = text.split(/\r?\n/);
  lines.forEach((line, i) => {
    const at = i + 1;
    const open = line.match(/^\s*(`{3,}|~{3,})\s*([\w+-]*)/);
    if (open && (!fence || open[1][0] === fence.mark[0] && open[1].length >= fence.mark.length)) {
      fence = fence ? null : { mark: open[1], shell: SHELL_FENCE.test(open[2]) };
      return;
    }
    const ignored = ignoreNext || line.includes('drift: ignore');
    ignoreNext = /<!--\s*drift: ignore\s*-->/.test(line);
    if (ignored) return;
    const commandLines = fence ? (fence.shell ? [withoutCommandComment(line)] : []) : spans(line);
    if (scripts) {
      for (const command of commandLines) {
        for (const call of scriptCalls(command)) {
          if (!Object.hasOwn(scripts, call.name)) findings.push({ file, line: at, kind: 'script', value: call.text });
        }
      }
    }
    if (fence) return;
    const lineSpans = spans(line);
    if (lineSpans.some((span) => foreignRepository(root, span))) return;
    for (const span of lineSpans) {
      const candidate = pathCandidate(span);
      if (!candidate) continue;
      const bases = [root, path.join(root, path.dirname(file))];
      if (bases.some((base) => existsSync(path.join(base, candidate)))) continue;
      if (bases.some((base) => existsSync(path.dirname(path.join(base, candidate))))) {
        findings.push({ file, line: at, kind: 'path', value: candidate });
      }
    }
  });
  return findings;
}

export function check(root) {
  const files = docFiles(root);
  return { files, findings: files.flatMap((file) => scan(root, file)) };
}

function main(argv) {
  const json = argv.includes('--json');
  const rest = argv.filter((a) => a !== '--json');
  if (rest.includes('--help') || rest.includes('-h')) {
    console.log('Usage: node drift.mjs [dir] [--json]\nReports paths and npm scripts named in AGENTS.md, CLAUDE.md and .docs/*.md that no longer exist.');
    return 0;
  }
  if (rest.length > 1 || rest.some((a) => a.startsWith('-'))) {
    console.error('drift: usage: node drift.mjs [dir] [--json]');
    return 2;
  }
  const root = path.resolve(rest[0] ?? process.cwd());
  if (!existsSync(root) || !statSync(root).isDirectory()) {
    console.error(`drift: not a folder: ${root}`);
    return 2;
  }
  const { files, findings } = check(root);
  if (json) console.log(JSON.stringify({ files, findings }, null, 2));
  else if (!files.length) console.log('drift: no AGENTS.md, CLAUDE.md or .docs/*.md to check');
  else if (!findings.length) console.log(`drift: ${files.length} file(s) checked, nothing drifted`);
  else {
    for (const f of findings) console.log(`${f.file}:${f.line}  ${f.kind === 'path' ? 'missing path' : 'no such script'}  ${f.value}`);
    console.log(`drift: ${findings.length} finding(s) in ${files.length} file(s); fix the doc or the code`);
  }
  return findings.length ? 1 : 0;
}

function isEntry() {
  try {
    return realpathSync(process.argv[1] ?? '') === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (isEntry()) process.exitCode = main(process.argv.slice(2));
