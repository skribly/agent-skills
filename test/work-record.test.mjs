/*
 * Tests the work record hook (shared/scripts/work-record.mjs) against a Tracker of the test's own: which tokens
 * and checks of a Claude Code and a Codex session leave the computer, on which issue, and when nothing does. The
 * transcripts are test/fixtures/work-record/: lines in the form the agents write them, with made-up numbers.
 *
 * Every body the hook sends in these tests is also held against `contract.json` beside the transcripts, the input
 * schemas of the Tracker's published API (`components.schemas` of its OpenAPI file, without titles and descriptions).
 * `misfits` knows the few keywords these schemas use, fails on any other, and takes a field the schema does not name as a
 * mistake, since the Tracker would drop it without a word. When the API changes, the file is copied again.
 */

import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { describe, it } from 'node:test'
import { checksOf, credentials, gitPlaces, issueOf, report, waitingForOther } from '../shared/scripts/work-record.mjs'
import { git, initRepo, REPO, sandbox } from './helpers.mjs'

const FIXTURES = path.join(REPO, 'test', 'fixtures', 'work-record')
const sample = (name) => readFileSync(path.join(FIXTURES, name), 'utf8')

const { schemas } = JSON.parse(sample('contract.json')).components
const INPUTS = {
  'agent-sessions': 'StartAgentSessionInput',
  usage: 'PostWorkUsageInput',
  checks: 'PostWorkCheckInput',
  rules: 'PostWorkRulesInput',
  finish: 'FinishAgentSessionInput'
}
const KNOWN_KEYWORDS =
  /^(?:\$ref|type|const|enum|properties|required|additionalProperties|items|maxItems|minLength|maxLength|minimum|maximum|pattern|format|default|oneOf|anyOf)$/u
const typeOf = (value) =>
  value === null ? 'null' : Array.isArray(value) ? 'array' : Number.isInteger(value) ? 'integer' : typeof value

function misfits(schema, value, at = 'body') {
  const unknown = Object.keys(schema).filter((name) => !KNOWN_KEYWORDS.test(name))
  if (unknown.length) return [`${at}: the test does not know the keyword ${unknown}`]
  if (schema.$ref) return misfits(schemas[schema.$ref.split('/').at(-1)], value, at)
  const ways = schema.oneOf ?? schema.anyOf
  if (ways) {
    const tried = ways.map((way) => misfits(way, value, at))
    return tried.some((found) => !found.length) ? [] : tried.flat()
  }
  const found = []
  const need = (holds, what) => {
    if (!holds) found.push(`${at}: ${what}`)
  }
  need(typeOf(value) === schema.type, `is ${typeOf(value)}, not ${schema.type}`)
  if (found.length) return found
  if ('const' in schema) need(value === schema.const, `is not ${schema.const}`)
  if (schema.enum) need(schema.enum.includes(value), `is not one of ${schema.enum}`)
  if (schema.pattern) need(new RegExp(schema.pattern, 'u').test(value), 'does not fit the pattern')
  if (value === null) return found
  need(!(value.length < schema.minLength) && !(value.length > schema.maxLength), 'has a wrong length')
  need(!(value < schema.minimum) && !(value > schema.maximum), 'is out of range')
  if (schema.type === 'array') return [...found, ...value.flatMap((entry) => misfits(schema.items, entry, `${at}[]`))]
  if (schema.type !== 'object') return found
  for (const name of schema.required ?? []) need(name in value, `has no ${name}`)
  for (const [name, part] of Object.entries(value)) {
    if (schema.properties[name]) found.push(...misfits(schema.properties[name], part, `${at}.${name}`))
    else need(false, `the API does not know ${name}`)
  }
  return found
}

function fitsContract(calls) {
  for (const { route, body } of calls) {
    const input = INPUTS[route.split('/').at(-1)]
    assert.ok(input, `the API has no input for ${route}`)
    assert.deepEqual(misfits(schemas[input], body), [], `${route} ${JSON.stringify(body)}`)
  }
}

function task(box, key, branch, tracker = 'skribly') {
  const dir = path.join(box.project, '.tasks', key)
  mkdirSync(dir, { recursive: true })
  writeFileSync(path.join(dir, '.fetch.json'), JSON.stringify({ tracker, key }))
  writeFileSync(path.join(dir, 'STATE.md'), `---\ntitle: A task\nbranch: ${branch}\n---\n`)
}

function setUp({ paid = 'subscription', agent = 'claude' } = {}) {
  const box = sandbox()
  initRepo(box.project, box.env)
  git(['checkout', '-q', '-b', 'feat/web-1'], { cwd: box.project, env: box.env })
  writeFileSync(path.join(box.project, 'AGENTS.md'), '# Rules\n')
  task(box, 'WEB-1', 'feat/web-1')
  const config = box.env.AGENT_SKILLS_CONFIG_DIR
  mkdirSync(config, { recursive: true })
  const root = gitPlaces(box.project).main
  if (paid) writeFileSync(path.join(config, 'work-record.json'), JSON.stringify({ projects: { [root]: { paid } } }))
  const env = { ...box.env, SKRIBLY_TRACKER_URL: 'https://tracker.test/', SKRIBLY_TRACKER_TOKEN: 'test-token' }
  delete env.SKRIBLY_TERMINAL
  const transcript = path.join(box.dir, 'talk.jsonl')
  writeFileSync(transcript, '')
  const calls = []
  const answers = []
  let sessions = 0
  const fetchImpl = async (url, init) => {
    const route = new URL(url).pathname.replace('/api/v1', '')
    const { authorization: token, 'idempotency-key': key } = init.headers
    calls.push({ route, body: JSON.parse(init.body), key, token, url: String(url) })
    const status = answers.shift() ?? 200
    if (status === 'offline') throw new TypeError('fetch failed')
    if (route.endsWith('/agent-sessions') && status === 200) sessions += 1
    return new Response(JSON.stringify({ data: { id: `ses-${sessions}` } }), { status })
  }
  const send = (hook_event_name, extra = {}) =>
    report({ session_id: 's1', transcript_path: transcript, cwd: box.project, hook_event_name, ...extra }, agent, {
      env,
      fetchImpl
    })
  const bash = (command, error) =>
    send(error ? 'PostToolUseFailure' : 'PostToolUse', { tool_name: 'Bash', tool_input: { command }, error })
  const add = (name) => appendFileSync(transcript, sample(name))
  const of = (kind) => calls.filter(({ route }) => route.endsWith(`/${kind}`)).map(({ body }) => body)
  return { box, env, transcript, calls, answers, send, bash, add, of, config }
}

async function removeFreed(dir) {
  const until = Date.now() + 10_000
  for (;;) {
    try {
      rmSync(dir, { recursive: true, force: true })
      return
    } catch (error) {
      if (error.code !== 'EBUSY' || Date.now() > until) throw error
      await new Promise((resolve) => {
        setTimeout(resolve, 100)
      })
    }
  }
}

async function inside(options, work) {
  const t = setUp(options)
  try {
    await work(t)
    fitsContract(t.calls)
  } finally {
    t.box.cleanup()
  }
}

describe('work record of Claude Code', () => {
  it('sends what a turn and its subagents used, once, and never what was there before', () =>
    inside({}, async (t) => {
      t.add('claude-before.jsonl')
      await t.send('SessionStart', { source: 'resume' })
      assert.equal(t.calls.length, 0)
      t.add('claude-turn.jsonl')
      const agents = path.join(t.transcript.replace('.jsonl', ''), 'subagents')
      mkdirSync(agents, { recursive: true })
      copyFileSync(path.join(FIXTURES, 'claude-subagent.jsonl'), path.join(agents, 'agent-a1.jsonl'))
      await t.send('Stop')
      await t.send('Stop')
      assert.deepEqual(
        t.calls.map(({ route }) => route),
        [
          '/issues/WEB-1/agent-sessions',
          '/agent-sessions/ses-1/rules',
          '/agent-sessions/ses-1/usage',
          '/agent-sessions/ses-1/usage'
        ]
      )
      assert.deepEqual(t.calls[0].body, { agent: 'claude-code' })
      assert.equal(t.of('rules')[0].name, 'AGENTS.md')
      const [main, sub] = t.of('usage')
      assert.deepEqual(
        { ...main, at: '' },
        {
          source: 'subscription',
          model: 'claude-opus-5-6',
          input_tokens: 6,
          output_tokens: 500,
          cache_read_tokens: 71013,
          cache_write_tokens: 20289,
          amount: null,
          at: ''
        }
      )
      assert.equal(sub.model, 'claude-haiku-5-5')
      assert.equal(sub.output_tokens, 20)
      assert.equal(new Set(t.calls.map(({ key }) => key)).size, t.calls.length)
      assert.doesNotMatch(JSON.stringify(t.calls), /never leaves the computer/)
      await t.send('SessionEnd', { reason: 'other' })
      assert.equal(t.calls.at(-1).route, '/agent-sessions/ses-1/finish')
      assert.deepEqual(t.calls.at(-1).body, { outcome: 'completed' })
    }))

  it('adds only the difference when a line is written again with a higher count', () =>
    inside({ paid: 'api' }, async (t) => {
      await t.send('SessionStart')
      const [, first, second] = sample('claude-turn.jsonl').split('\n')
      appendFileSync(t.transcript, `${first}\n${second.slice(0, 40)}`)
      await t.send('Stop')
      appendFileSync(t.transcript, `${second.slice(40)}\n`)
      await t.send('Stop')
      assert.deepEqual(
        t.of('usage').map((use) => [use.output_tokens, use.cache_read_tokens, use.source, use.amount]),
        [
          [1, 25512, 'api', null],
          [397, 0, 'api', null]
        ]
      )
    }))

  it('sends the checks it can be certain of', () =>
    inside({}, async (t) => {
      await t.bash('npm test 2>&1')
      await t.bash('npm run lint', 'Exit code 1\nfound a problem')
      await t.bash('ls -la')
      assert.deepEqual(
        t.of('checks').map(({ command, passed }) => [command, passed]),
        [
          ['npm test', true],
          ['npm run lint', false]
        ]
      )
    }))

  it('follows the branch to another issue and counts nothing without one', () =>
    inside({}, async (t) => {
      await t.send('SessionStart')
      t.add('claude-before.jsonl')
      git(['checkout', '-q', '-b', 'other'], { cwd: t.box.project, env: t.box.env })
      await t.send('Stop')
      assert.equal(t.of('usage')[0].input_tokens, 900)
      assert.equal(t.calls.at(-1).route, '/agent-sessions/ses-1/finish')
      const before = t.calls.length
      t.add('claude-turn.jsonl')
      await t.send('Stop')
      assert.equal(t.calls.length, before)
      task(t.box, 'WEB-2', 'other')
      await t.bash('npm test')
      assert.equal(t.calls[before].route, '/issues/WEB-2/agent-sessions')
      assert.equal(t.of('usage').length, 1)
    }))
})

describe('work record of Codex', () => {
  it('sends the difference of the running totals and no checks', () =>
    inside({ agent: 'codex' }, async (t) => {
      t.add('codex-before.jsonl')
      await t.send('SessionStart', { source: 'resume' })
      t.add('codex-turn.jsonl')
      await t.bash('npm test')
      await t.send('Stop')
      assert.deepEqual(t.calls[0].body, { agent: 'codex' })
      const { model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens } = t.of('usage')[0]
      assert.deepEqual(
        [model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens],
        ['gpt-5.2-codex', 300, 45, 400, 0]
      )
      assert.equal(t.of('checks').length, 0)
    }))
})

describe('when the Tracker does not take it', () => {
  it('keeps an entry while offline and sends the same one again', () =>
    inside({}, async (t) => {
      t.answers.push(200, 200, 'offline')
      await t.bash('npm test')
      const lost = t.calls.at(-1)
      assert.match(readFileSync(path.join(t.config, 'work-record', 'last.json'), 'utf8'), /fetch failed/)
      await t.send('Stop')
      assert.deepEqual(t.calls.at(-1), lost)
      assert.equal(JSON.parse(readFileSync(path.join(t.config, 'work-record', 'last.json'))).problem, null)
    }))

  it('asks again under a new key after a refusal that can pass, and drops one that cannot', () =>
    inside({}, async (t) => {
      t.answers.push(409)
      await t.bash('npm test')
      t.answers.push(200, 200, 422)
      await t.bash('npm run build')
      assert.deepEqual(
        t.calls.map(({ route }) => route.split('/').at(-1)),
        ['agent-sessions', 'agent-sessions', 'rules', 'checks', 'checks']
      )
      assert.notEqual(t.calls[0].key, t.calls[1].key)
      await t.send('Stop')
      assert.equal(t.calls.length, 5)
    }))
})

describe('the end of a session that was offline', () => {
  const after = (t, session_id, event) => t.send(event, { session_id })
  const offlineEnd = async (t) => {
    await t.send('SessionStart')
    t.add('claude-turn.jsonl')
    t.answers.push('offline')
    await t.send('SessionEnd')
    t.calls.length = 0
  }

  it('is sent by the next session, once', () =>
    inside({}, async (t) => {
      await offlineEnd(t)
      await after(t, 's2', 'SessionStart')
      assert.deepEqual(
        t.calls.map(({ route }) => route.split('/').at(-1)),
        ['agent-sessions', 'rules', 'usage', 'finish']
      )
      assert.equal(t.of('usage')[0].output_tokens, 500)
      const last = JSON.parse(readFileSync(path.join(t.config, 'work-record', 'last.json'), 'utf8'))
      assert.equal(last.problem, null)
      await after(t, 's3', 'SessionStart')
      assert.equal(t.calls.length, 4)
    }))

  it('waits on while the next session is offline too', () =>
    inside({}, async (t) => {
      await offlineEnd(t)
      t.answers.push('offline')
      await after(t, 's2', 'SessionStart')
      assert.equal(t.calls.length, 1)
      await after(t, 's3', 'SessionStart')
      assert.equal(t.calls.at(-1).route, '/agent-sessions/ses-1/finish')
      assert.equal(t.calls[0].key, t.calls[1].key)
    }))

  it('waits for its own project, while that is switched on', () =>
    inside({}, async (t) => {
      await offlineEnd(t)
      const file = path.join(t.config, 'work-record.json')
      const own = gitPlaces(t.box.project).main
      const other = path.join(t.box.dir, 'other')
      mkdirSync(other)
      initRepo(other, t.box.env)
      const on = { [gitPlaces(other).main]: { paid: 'api' }, [own]: { paid: 'subscription' } }
      writeFileSync(file, JSON.stringify({ projects: on }))
      await t.send('SessionStart', { session_id: 's2', cwd: other })
      assert.equal(t.calls.length, 0)
      await after(t, 's3', 'SessionStart')
      assert.equal(t.of('usage').length, 1)
    }))

  it('never goes to another address', () =>
    inside({}, async (t) => {
      await offlineEnd(t)
      t.env.SKRIBLY_TRACKER_URL = 'https://another.test'
      await after(t, 's2', 'SessionStart')
      assert.equal(t.calls.length, 0)
    }))
})

describe('two tokens for one address', () => {
  const unsent = (t) => waitingForOther(t.env, credentials(t.env))
  const stored = (t) => {
    const dir = path.join(t.config, 'work-record')
    return readdirSync(dir)
      .map((name) => readFileSync(path.join(dir, name), 'utf8'))
      .join('\n')
  }

  it('sends nothing of the first with the second, says so, and sends it with the first again', () =>
    inside({}, async (t) => {
      await t.send('SessionStart')
      t.add('claude-turn.jsonl')
      t.answers.push('offline')
      await t.send('SessionEnd')
      assert.equal(unsent(t), 0)
      t.calls.length = 0
      t.env.SKRIBLY_TRACKER_TOKEN = 'second-token'
      await t.send('SessionStart', { session_id: 's2' })
      await t.send('SessionEnd', { session_id: 's2' })
      assert.equal(t.calls.length, 0)
      assert.equal(unsent(t), 1)
      t.env.SKRIBLY_TRACKER_TOKEN = 'test-token'
      assert.equal(unsent(t), 0)
      await t.send('SessionStart', { session_id: 's3' })
      assert.equal(t.of('usage')[0].output_tokens, 500)
      assert.ok(t.calls.every(({ token }) => token === 'Bearer test-token'))
    }))

  it('starts again after a token was replaced during a session, a rotated one too', () =>
    inside({}, async (t) => {
      await t.send('SessionStart')
      t.answers.push('offline')
      await t.bash('npm test')
      t.add('claude-turn.jsonl')
      t.calls.length = 0
      t.env.SKRIBLY_TRACKER_TOKEN = 'second-token'
      await t.send('Stop')
      assert.equal(t.calls.length, 0)
      await t.bash('npm run build')
      t.add('claude-before.jsonl')
      await t.send('SessionEnd')
      assert.ok(t.calls.every(({ token }) => token === 'Bearer second-token'))
      assert.deepEqual(
        t.of('checks').map(({ command }) => command),
        ['npm run build']
      )
      assert.deepEqual(
        t.of('usage').map(({ input_tokens }) => input_tokens),
        [900]
      )
      assert.equal(unsent(t), 1)
    }))

  it('keeps neither the token nor a plain hash of it', () =>
    inside({}, async (t) => {
      t.answers.push('offline')
      await t.bash('npm test')
      const hash = (text) => createHash('sha256').update(text).digest('hex')
      const { url, token } = credentials(t.env)
      for (const text of [token, hash(token), hash(`${url}${token}`), hash(`${url}\0${token}`)])
        assert.equal(stored(t).includes(text), false)
    }))
})

describe('the contract with the Tracker', () => {
  it('refuses what the Tracker would refuse, so a body that passes says something', () => {
    const usage = { source: 'subscription', model: 'm', amount: null, at: '2026-12-26T10:00:00.000Z' }
    const counts = { input_tokens: 1, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 }
    const wrong = (body) => misfits(schemas.PostWorkUsageInput, body).length > 0
    assert.equal(wrong({ ...usage, ...counts }), false)
    assert.equal(wrong(usage), true)
    assert.equal(wrong({ ...usage, ...counts, input_tokens: 1.5 }), true)
    assert.equal(wrong({ ...usage, ...counts, tokens: 1 }), true)
    assert.equal(wrong({ ...usage, ...counts, at: 'today' }), true)
    assert.equal(wrong({ ...usage, ...counts, amount: { micros: 1, currency: 'USD', prices_of: '2026-12-01' } }), true)
  })
})

describe('when nothing may leave the computer', () => {
  const quiet = (options, change) =>
    inside(options, async (t) => {
      await change(t)
      await t.send('SessionStart')
      t.add('claude-turn.jsonl')
      await t.bash('npm test')
      await t.send('Stop')
      await t.send('SessionEnd')
      assert.equal(t.calls.length, 0)
    })

  it('is silent for a project the person did not choose', () => quiet({ paid: null }, () => {}))
  it('is silent inside Skribly Agent, which reports itself', () =>
    quiet({}, (t) => {
      t.env.SKRIBLY_TERMINAL = 'p1'
    }))
  it('is silent without a token and with an address that is not encrypted', async () => {
    await quiet({}, (t) => {
      t.env.SKRIBLY_TRACKER_TOKEN = ''
    })
    await quiet({}, (t) => {
      t.env.SKRIBLY_TRACKER_URL = 'http://tracker.test'
    })
  })
  it('is silent for a task of another tracker and for two tasks on one branch', async () => {
    await quiet({}, (t) => task(t.box, 'WEB-1', 'feat/web-1', 'jira'))
    await quiet({}, (t) => task(t.box, 'WEB-2', 'feat/web-1'))
  })
})

describe('the parts', () => {
  it('finds the issue in .skribly/tasks/, by STATE.md first and by meta.json when that names no branch', () => {
    const box = sandbox()
    try {
      const put = (key, name, text) => {
        const dir = path.join(box.project, '.skribly', 'tasks', key)
        mkdirSync(dir, { recursive: true })
        writeFileSync(path.join(dir, name), text)
      }
      const on = (branch) => issueOf({ root: box.project, main: box.project, branch })
      put('WEB-1', '.fetch.json', '{"tracker":"skribly","key":"WEB-1"}')
      put('WEB-1', 'meta.json', '{"key":"WEB-1","branch":"feat/one"}')
      put('WEB-1', 'STATE.md', '# Stan: WEB-1 — One\n\nEtap: analiza\n')
      assert.equal(on('feat/one'), 'WEB-1')
      put('WEB-1', 'STATE.md', '---\nbranch: feat/two\n---\n')
      assert.deepEqual([on('feat/one'), on('feat/two')], [null, 'WEB-1'])
      put('WEB-2', 'meta.json', '{"key":"WEB-2","branch":"feat/three"}')
      assert.equal(on('feat/three'), null, 'a folder that did not say it came from Skribly Tracker is left alone')
      task(box, 'WEB-3', 'feat/two')
      assert.equal(on('feat/two'), null, 'two tasks on one branch')
    } finally {
      box.cleanup()
    }
  })

  const root = path.join(REPO, 'test', 'fixtures', 'work-record')
  const checks = (command, more = {}) =>
    checksOf({ hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command }, ...more }, root).map(
      ({ command: name, passed }) => `${passed ? '+' : '-'}${name}`
    )
  const failed = (command, error = 'Exit code 1') => checks(command, { hook_event_name: 'PostToolUseFailure', error })

  it('knows a check from a command whose result says nothing about it', () => {
    assert.deepEqual(checks('cd app && CI=1 npm run test:unit -- a.test.js && npm run lint'), [
      '+npm run test:unit …',
      '+npm run lint'
    ])
    assert.deepEqual(failed('cd app && npm test'), ['-npm test'])
    for (const command of ['npm test | tail -5', 'npm test; true', 'npm test || true', 'npm test\nls', '! npm test'])
      assert.deepEqual(checks(command), [], command)
    assert.deepEqual(checks('echo "npm test"'), [])
    assert.deepEqual(checks('npm run test -- -t "a && b"'), [])
    assert.deepEqual(failed('npm run lint && npm test'), [])
    assert.deepEqual(failed('cd nowhere && npm test', 'Exit code 1\ncd: no such file or directory: nowhere'), [])
    assert.deepEqual(failed('npm test', 'Command timed out after 2m 0s'), [])
    assert.deepEqual(checks('npm test', { tool_response: { backgroundTaskId: 'b1' } }), [])
  })

  it('sends the known part of a command and never its arguments', () => {
    assert.deepEqual(checks('npm test -- --token=abc123 --db https://me:pass@db.test "a secret"'), ['+npm test …'])
    assert.deepEqual(checks('npm test > out.txt 2>&1'), ['+npm test …'])
  })

  it('reads the credentials file the way the task skill does', () => {
    const box = sandbox()
    try {
      const file = path.join(box.home, 'credentials.env')
      writeFileSync(file, 'SKRYBA_TRACKER_URL=https://t.test/ # note\nexport SKRIBLY_TRACKER_TOKEN="a b" # note\n')
      assert.deepEqual(credentials({ ...box.env, AGENT_SKILLS_CREDENTIALS: file }), {
        url: 'https://t.test',
        token: 'a b'
      })
      const broken = { ...box.env, SKRIBLY_TRACKER_URL: 'https://t.test', SKRIBLY_TRACKER_TOKEN: 'a\nb' }
      assert.equal(credentials(broken), null)
    } finally {
      box.cleanup()
    }
  })
})

describe('the hook as a program', () => {
  it('prints nothing, exits 0 on any input, and sends the end from a process of its own', async () => {
    const t = setUp()
    const got = []
    const server = createServer((request, response) => {
      got.push(request.url)
      request.resume()
      response.end(JSON.stringify({ data: { id: 'ses-1' } }))
    })
    await new Promise((resolve) => {
      server.listen(0, '127.0.0.1', resolve)
    })
    try {
      const env = { ...t.env, SKRIBLY_TRACKER_URL: `http://127.0.0.1:${server.address().port}` }
      const hook = path.join(REPO, 'shared', 'scripts', 'work-record.mjs')
      const run = (input) => spawnSync(process.execPath, [hook, '--agent', 'claude'], { env, input, encoding: 'utf8' })
      const event = (hook_event_name) =>
        JSON.stringify({ session_id: 's1', transcript_path: t.transcript, cwd: t.box.project, hook_event_name })
      for (const input of ['', 'nonsense', 'null', '{}', event('SessionStart')]) {
        const { status, stdout, stderr } = run(input)
        assert.deepEqual([status, stdout, stderr], [0, '', ''])
      }
      t.add('claude-turn.jsonl')
      assert.equal(run(event('SessionEnd')).status, 0)
      const until = Date.now() + 10_000
      while (!got.some((url) => url.endsWith('/finish')) && Date.now() < until)
        await new Promise((resolve) => {
          setTimeout(resolve, 50)
        })
      assert.deepEqual(
        got.map((url) => url.split('/').at(-1)),
        ['agent-sessions', 'rules', 'usage', 'finish']
      )
      const kept = path.join(t.config, 'work-record')
      while (readdirSync(kept).some((name) => name.endsWith('.lock')) && Date.now() < until)
        await new Promise((resolve) => {
          setTimeout(resolve, 20)
        })
    } finally {
      server.close()
      await removeFreed(t.box.dir)
    }
  })
})
