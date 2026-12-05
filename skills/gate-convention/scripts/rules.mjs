#!/usr/bin/env node
/*
 * Collects the project's own conventions as a numbered checklist for the gate-convention skill: the bullets of the
 * rule sections of AGENTS.md (headings with rule, convention, never, must, style, forbidden, do not), of every nested
 * AGENTS.md above the changed paths given, and of CLAUDE.md when it is more than a pointer, plus the conventions of
 * .skribly/project.json. Each item keeps its source (file:line), so a finding can cite the rule it breaks.
 * Usage: node rules.mjs [changed path...] [--project <dir>] [--json]
 */
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RULE_HEADING = /\b(rules?|conventions?|never|must|style|forbidden|do not|don't|guidelines?|standards?)\b/i;
const MAX_TEXT = 240;

export function rulesFromMarkdown(markdown, source) {
  const out = [];
  let inRules = false;
  let fence = false;
  markdown.split('\n').forEach((line, i) => {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; return; }
    if (fence) return;
    const head = line.match(/^#{1,6}\s+(.+)$/);
    if (head) { inRules = RULE_HEADING.test(head[1]); return; }
    if (!inRules) return;
    const item = line.match(/^(?:- |\* |\d+\. )(.+)$/);
    if (item) out.push({ source: `${source}:${i + 1}`, text: item[1].trim().slice(0, MAX_TEXT) });
  });
  return out;
}

export function agentFiles(root, changed = []) {
  const files = new Set(['AGENTS.md']);
  for (const rel of changed) {
    const parts = String(rel).replace(/\\/g, '/').split('/').filter((p) => p && p !== '.');
    if (parts.includes('..')) continue;
    for (let i = parts.length - 1; i > 0; i--) files.add(`${parts.slice(0, i).join('/')}/AGENTS.md`);
  }
  const claude = path.join(root, 'CLAUDE.md');
  if (existsSync(claude) && !/^\s*@AGENTS\.md\s*$/.test(readFileSync(claude, 'utf8'))) files.add('CLAUDE.md');
  return [...files].filter((f) => existsSync(path.join(root, f))).sort((a, b) => a.split('/').length - b.split('/').length || a.localeCompare(b));
}

export function profileRules(root) {
  const file = path.join(root, '.skribly', 'project.json');
  if (!existsSync(file)) return [];
  let conventions;
  try { conventions = JSON.parse(readFileSync(file, 'utf8')).conventions || {}; } catch { return [{ source: '.skribly/project.json', text: 'not valid JSON: fix it with the project skill' }]; }
  const out = [];
  for (const key of ['commitStyle', 'commitLanguage', 'codeLanguage', 'defaultBranch']) if (conventions[key]) out.push({ source: `.skribly/project.json conventions.${key}`, text: `${key}: ${conventions[key]}` });
  for (const [i, note] of (Array.isArray(conventions.notes) ? conventions.notes : []).entries()) out.push({ source: `.skribly/project.json conventions.notes[${i}]`, text: String(note).slice(0, MAX_TEXT) });
  return out;
}

export function collect(root, changed = []) {
  const rules = [];
  for (const f of agentFiles(root, changed)) rules.push(...rulesFromMarkdown(readFileSync(path.join(root, f), 'utf8'), f));
  rules.push(...profileRules(root));
  return rules.map((r, i) => ({ id: `R${i + 1}`, ...r }));
}

function main(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--project') opts.project = argv[++i];
    else if (argv[i] === '--json') opts.json = true;
    else opts._.push(argv[i]);
  }
  const root = path.resolve(opts.project || '.');
  const rules = collect(root, opts._);
  if (opts.json) console.log(JSON.stringify(rules, null, 2));
  else if (!rules.length) console.log('no conventions found: no rule section in AGENTS.md and no conventions in .skribly/project.json; review against the code around the change instead');
  else console.log(`${rules.length} convention(s)\n${rules.map((r) => `${r.id}  ${r.source}  ${r.text}`).join('\n')}`);
  return 0;
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
