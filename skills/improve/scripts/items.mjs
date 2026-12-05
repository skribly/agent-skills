#!/usr/bin/env node
/*
 * The mechanical part of the improve skill: the numbered list of what bothers the user, kept in
 * `.tasks/improve.md` so it survives a long session and the agent never re-reads the chat to know where it is.
 * `add "<item>"...` numbers new items, `done <n> "<one-line result>"` closes one, `noticed "<thing>"` keeps what was
 * seen but not touched, `next` prints the first open item, and `summary` prints one line per item and the noticed
 * list (the skill's last step). At most 10 items, as the skill says; texts are one line of at most 200 characters.
 * Usage: node items.mjs add "<item>"... | done <n> "<result>" | noticed "<thing>" | next | summary [--project <dir>]
 */
import { existsSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ITEMS_PATH = '.tasks/improve.md';
export const MAX_ITEMS = 10;
const ITEM = /^(\d+)\. \[( |x)\] (.+?)(?: -> (.+))?$/;

export function parseItems(text) {
  const items = [];
  const noticed = [];
  let section = '';
  for (const line of String(text).split(/\r?\n/)) {
    if (/^## /.test(line)) section = line.slice(3).trim().toLowerCase();
    const m = ITEM.exec(line);
    if (section === 'items' && m) items.push({ n: Number(m[1]), done: m[2] === 'x', text: m[3], result: m[4] ?? null });
    else if (section === 'noticed' && /^- /.test(line)) noticed.push(line.slice(2));
  }
  return { items, noticed };
}

export function renderItems({ items, noticed }) {
  return [
    '# Improve',
    '',
    'Kept by the improve skill (`scripts/items.mjs`); one item at a time, in order.',
    '',
    '## Items',
    '',
    ...items.map((i) => `${i.n}. [${i.done ? 'x' : ' '}] ${i.text}${i.result ? ` -> ${i.result}` : ''}`),
    '',
    '## Noticed',
    '',
    ...noticed.map((t) => `- ${t}`),
    ''
  ].join('\n');
}

const line = (text) => {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (!t) throw new Error('the text is empty');
  if (t.length > 200) throw new Error('keep it to one line of at most 200 characters');
  return t.replace(/ -> /g, ' - ');
};

export function apply(state, command, args) {
  const next = { items: state.items.map((i) => ({ ...i })), noticed: [...state.noticed] };
  if (command === 'add') {
    if (!args.length) throw new Error('add needs at least one item');
    if (next.items.length + args.length > MAX_ITEMS) throw new Error(`at most ${MAX_ITEMS} items in one session; finish these first`);
    for (const a of args) next.items.push({ n: next.items.length + 1, done: false, text: line(a), result: null });
  } else if (command === 'done') {
    const item = next.items.find((i) => i.n === Number(args[0]));
    if (!item) throw new Error(`no item ${args[0]}`);
    item.done = true;
    item.result = line(args[1]);
  } else if (command === 'noticed') next.noticed.push(line(args[0]));
  else throw new Error(`unknown command "${command}"`);
  return next;
}

export function summaryLines({ items, noticed }) {
  return [
    ...items.map((i) => `${i.n}. ${i.done ? 'done' : 'open'}: ${i.text}${i.result ? ` -> ${i.result}` : ''}`),
    ...(noticed.length ? ['Noticed, not touched:', ...noticed.map((t) => `- ${t}`)] : [])
  ];
}

export function main(argv, { cwd = process.cwd() } = {}) {
  const at = argv.indexOf('--project');
  const root = path.resolve(cwd, at >= 0 ? argv[at + 1] ?? '.' : '.');
  const [command, ...args] = at >= 0 ? [...argv.slice(0, at), ...argv.slice(at + 2)] : argv;
  const file = path.join(root, ITEMS_PATH);
  const state = existsSync(file) ? parseItems(readFileSync(file, 'utf8')) : { items: [], noticed: [] };
  try {
    if (command === 'next') {
      const open = state.items.find((i) => !i.done);
      console.log(open ? `${open.n}. ${open.text}` : state.items.length ? 'all items done: run summary' : 'no items yet: add them');
      return 0;
    }
    if (command === 'summary') {
      console.log(summaryLines(state).join('\n') || 'no items yet');
      return 0;
    }
    if (!['add', 'done', 'noticed'].includes(command)) {
      console.error('usage: items.mjs add "<item>"... | done <n> "<result>" | noticed "<thing>" | next | summary [--project <dir>]');
      return 2;
    }
    const updated = apply(state, command, args);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, renderItems(updated));
    const open = updated.items.filter((i) => !i.done).length;
    console.log(`${ITEMS_PATH}: ${updated.items.length} item(s), ${open} open, ${updated.noticed.length} noticed`);
    return 0;
  } catch (error) {
    console.error(error.message);
    return 1;
  }
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) process.exitCode = main(process.argv.slice(2));
