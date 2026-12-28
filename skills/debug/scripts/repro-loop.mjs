#!/usr/bin/env node
/*
 * Repro loop of the debug skill: reruns one reproduction command after each change and keeps the history in
 * .tasks/repro/<name>.json (kept out of git with the rest of .tasks/). `run` runs it once and compares with the run
 * before (reproduces, passes, same or changed output, by a fingerprint of the exit code and the last lines with digits
 * masked); `watch` reruns it on every file change in the project (for a person's terminal; .git, node_modules, .tasks
 * and build folders are ignored) until it passes or --max-runs; `answer` records what the person saw; `status` prints
 * the history. With --confirm "<question>" a passing run is not the end: what only a person can see (the page looks
 * right, the sound plays) must be confirmed. In a terminal the question is asked; otherwise the script prints CONFIRM
 * and exits 3 so the agent asks the person and records the reply with `answer yes|no`.
 * The command comes after --, is started without a shell with its arguments as an array (launch.mjs finds the program
 * by its absolute path; a relative program must lie inside the project). Exit codes: 0 passes (and confirmed when
 * asked), 1 still reproduces or the person said no, 2 usage, 3 waits for the person.
 * Usage: node repro-loop.mjs run|watch [--name n] [--confirm "question"] [--timeout s] [--max-runs n] -- <cmd> [args]
 *        node repro-loop.mjs answer yes|no [--name n] [note...]
 *        node repro-loop.mjs status [--name n]
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, watch, writeFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { runSync } from './launch.mjs';

const TAIL = 15;
const IGNORED = new Set(['.git', 'node_modules', '.tasks', '.skribly', 'dist', 'build', 'coverage', '.next', '.cache', 'target', 'vendor']);
const NAME = /^[a-z0-9][a-z0-9._-]{0,60}$/i;

export function parseArgs(argv) {
  const at = argv.indexOf('--');
  const head = at >= 0 ? argv.slice(0, at) : argv;
  const opts = { _: [], command: at >= 0 ? argv.slice(at + 1) : [] };
  for (let i = 0; i < head.length; i++) {
    const a = head[i];
    if (['--name', '--confirm', '--timeout', '--max-runs'].includes(a)) opts[a.slice(2)] = head[++i];
    else if (a.startsWith('--')) opts[a.slice(2)] = true;
    else opts._.push(a);
  }
  return opts;
}

function projectRoot(cwd) {
  const r = runSync('git', ['rev-parse', '--show-toplevel'], { cwd, project: cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  return r.status === 0 && r.stdout.trim() ? realpathSync(r.stdout.trim()) : realpathSync(cwd);
}

const stateFile = (root, name) => path.join(root, '.tasks', 'repro', `${name}.json`);

function load(root, name) {
  const file = stateFile(root, name);
  if (!existsSync(file)) return { name, runs: [] };
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { name, runs: [] };
  }
}

function save(root, state) {
  const file = stateFile(root, state.name);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`);
  const exclude = path.join(root, '.git', 'info', 'exclude');
  if (existsSync(path.dirname(exclude))) {
    const text = existsSync(exclude) ? readFileSync(exclude, 'utf8') : '';
    if (!text.split('\n').some((l) => l.trim() === '/.tasks/' || l.trim() === '.tasks/' || l.trim() === '.tasks'))
      writeFileSync(exclude, `${text}${text && !text.endsWith('\n') ? '\n' : ''}/.tasks/\n`);
  }
}

export function fingerprint(code, tail) {
  return createHash('sha256').update(`${code}\n${tail.replace(/\d+/g, '#')}`).digest('hex').slice(0, 12);
}

function resolveProgram(root, program) {
  if (!program.includes('/') && !program.includes('\\')) return program;
  const abs = path.resolve(root, program);
  const rel = path.relative(root, abs);
  if (!path.isAbsolute(program) && (rel.split(path.sep)[0] === '..' || path.isAbsolute(rel))) throw new Error(`${program} is outside the project`);
  return abs;
}

export function runOnce(root, command, { timeout } = {}) {
  const program = resolveProgram(root, command[0]);
  const r = runSync(program, command.slice(1), {
    cwd: root,
    project: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    timeout: timeout ? timeout * 1000 : undefined,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  if (r.error && r.error.code !== 'ETIMEDOUT') throw new Error(r.error.message);
  const code = r.error?.code === 'ETIMEDOUT' || r.signal ? 'timeout' : r.status;
  const lines = `${r.stdout ?? ''}${r.stderr ?? ''}`.trimEnd().split('\n');
  const tail = lines.slice(-TAIL).join('\n');
  return { code, tail, fingerprint: fingerprint(code, tail) };
}

export function record(state, result, { command, confirm, now = new Date() }) {
  const previous = state.runs.at(-1);
  const run = {
    n: (previous?.n ?? 0) + 1,
    at: now.toISOString(),
    code: result.code,
    passes: result.code === 0,
    fingerprint: result.fingerprint,
    tail: result.tail
  };
  state.command = command;
  if (confirm) state.confirm = confirm;
  state.runs = [...state.runs.slice(-19), run];
  const compare = !previous ? 'first run' : previous.fingerprint === run.fingerprint ? `same output as run ${previous.n}` : `changed since run ${previous.n}`;
  const verdict = run.passes ? 'passes' : `reproduces (exit ${run.code})`;
  return { run, line: `run ${run.n}: ${verdict}, ${compare}` };
}

async function ask(question) {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const reply = await new Promise((resolve) => rl.question(`${question} [y/N] `, resolve));
  rl.close();
  return /^y(es)?$/i.test(reply.trim());
}

async function iteration(root, state, opts, { print, interactive }) {
  const result = runOnce(root, opts.command, { timeout: opts.timeout ? Number(opts.timeout) : undefined });
  const { run, line } = record(state, result, { command: opts.command, confirm: opts.confirm });
  print(line);
  if (run.tail) print(run.tail.split('\n').map((l) => `  ${l}`).join('\n'));
  const question = opts.confirm || state.confirm;
  if (!run.passes || !question) {
    save(root, state);
    return run.passes ? 0 : 1;
  }
  if (interactive) {
    run.answer = (await ask(question)) ? 'yes' : 'no';
    save(root, state);
    print(run.answer === 'yes' ? 'confirmed by the person' : 'the person still sees the problem');
    return run.answer === 'yes' ? 0 : 1;
  }
  save(root, state);
  print(`CONFIRM: the command passes; ask the person: "${question}". Then run: node scripts/repro-loop.mjs answer yes|no --name ${state.name}`);
  return 3;
}

export async function main(argv = process.argv.slice(2), { cwd = process.cwd(), print = console.log, interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY) } = {}) {
  const opts = parseArgs(argv);
  const [action, ...rest] = opts._;
  const name = opts.name || 'repro';
  if (!NAME.test(name)) {
    print('repro-loop: --name takes letters, digits, . _ - (up to 61 characters)');
    return 2;
  }
  const root = projectRoot(cwd);
  const state = load(root, name);
  state.name = name;
  if (action === 'status') {
    if (!state.runs.length) print(`no runs yet for ${name}`);
    for (const r of state.runs) print(`run ${r.n} ${r.at} ${r.passes ? 'passes' : `exit ${r.code}`} ${r.fingerprint}${r.answer ? ` answer ${r.answer}` : ''}`);
    return 0;
  }
  if (action === 'answer') {
    const reply = String(rest[0] ?? '').toLowerCase();
    const last = state.runs.at(-1);
    if (!['yes', 'no'].includes(reply) || !last) {
      print(last ? 'usage: repro-loop.mjs answer yes|no [note]' : `no run to answer for ${name}`);
      return 2;
    }
    last.answer = reply;
    if (rest.length > 1) last.note = rest.slice(1).join(' ').slice(0, 500);
    save(root, state);
    print(reply === 'yes' ? `run ${last.n} confirmed by the person` : `run ${last.n}: the person still sees the problem; keep going`);
    return reply === 'yes' ? 0 : 1;
  }
  if (action !== 'run' && action !== 'watch') {
    print('usage: repro-loop.mjs run|watch [--name n] [--confirm "question"] [--timeout s] [--max-runs n] -- <cmd> [args]\n       repro-loop.mjs answer yes|no [--name n] | status [--name n]');
    return 2;
  }
  if (!opts.command.length) opts.command = state.command ?? [];
  if (!opts.command.length) {
    print('repro-loop: give the reproduction command after --');
    return 2;
  }
  if (action === 'run') return iteration(root, state, opts, { print, interactive });
  const max = opts['max-runs'] ? Number(opts['max-runs']) : Infinity;
  let runs = 1;
  let code = await iteration(root, state, opts, { print, interactive });
  if (code === 0 || code === 3 || runs >= max) return code;
  print('watching for changes (Ctrl+C stops)');
  return new Promise((resolve) => {
    let timer = null;
    let busy = false;
    const watcher = watch(root, { recursive: true }, (event, file) => {
      const parts = String(file ?? '').split(/[\\/]/);
      if (parts.some((p) => IGNORED.has(p))) return;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        if (busy) return;
        busy = true;
        runs++;
        code = await iteration(root, state, opts, { print, interactive });
        busy = false;
        if (code === 0 || code === 3 || runs >= max) {
          watcher.close();
          resolve(code);
        }
      }, 300);
    });
  });
}

const self = realpathSync(fileURLToPath(import.meta.url));
if (process.argv[1] && realpathSync(path.resolve(process.argv[1])) === self) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error) => {
      console.error(`repro-loop: ${error.message}`);
      process.exitCode = 2;
    }
  );
}
