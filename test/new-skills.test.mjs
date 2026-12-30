/*
 * Tests the scripts of api-design, data-modeling, observability, incident and prompt-evals, api-coverage.mjs of
 * api-tests, the llm stack tag that decides who gets prompt-evals, and that the examples in the references are what
 * the scripts accept.
 */

import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { describe, it } from 'node:test'
import { projectTags } from '../cli/lib/fit.mjs'
import { coverage, matches } from '../skills/api-tests/scripts/api-coverage.mjs'
import { mask, parseNotes, spans } from '../skills/incident/scripts/timeline.mjs'
import { slo } from '../skills/observability/scripts/slo.mjs'
import {
  caseProblems,
  compare,
  grade,
  runCheck,
  signTest,
  testPattern,
  wilson
} from '../skills/prompt-evals/scripts/grade.mjs'
import { git, initRepo, REPO, sandbox } from './helpers.mjs'

const script = (skill, name) => path.join(REPO, 'skills', skill, 'scripts', name)
const run = (file, args, { cwd, env, input }) => {
  const r = spawnSync(process.execPath, [file, ...args], { cwd, env, input, encoding: 'utf8' })
  return { code: r.status, out: `${r.stdout}${r.stderr}` }
}
function box(t, files = {}) {
  const b = sandbox()
  t.after(b.cleanup)
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(b.project, name)), { recursive: true })
    writeFileSync(path.join(b.project, name), text)
  }
  return { ...b, cwd: b.project }
}

const SPEC = {
  openapi: '3.1.0',
  info: { title: 'Shop', version: '1' },
  security: [{ key: [] }],
  paths: {
    '/orders': {
      post: {
        operationId: 'createOrder',
        requestBody: {
          content: {
            'application/json': {
              schema: {
                type: 'object',
                required: ['items'],
                properties: { items: { type: 'array' }, note: { type: 'string' } }
              }
            }
          }
        },
        responses: { 201: { description: 'made' }, 422: { description: 'invalid' } }
      }
    },
    '/orders/{id}': {
      get: {
        operationId: 'getOrder',
        parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'string' } }],
        responses: {
          200: {
            description: 'ok',
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  properties: { id: { type: 'string' }, status: { type: 'string', enum: ['new', 'paid'] } }
                }
              }
            }
          }
        }
      }
    }
  }
}
const changed = (edit) => {
  const copy = structuredClone(SPEC)
  edit(copy)
  return JSON.stringify(copy)
}
const review = (t, edit) =>
  run(
    script('api-design', 'openapi-review.mjs'),
    ['new.json', '--against', 'old.json'],
    box(t, { 'old.json': JSON.stringify(SPEC), 'new.json': changed(edit) })
  )

describe('openapi-review.mjs', () => {
  const schema = (s) => s.paths['/orders/{id}'].get.responses[200].content['application/json'].schema
  const body = (s) => s.paths['/orders'].post.requestBody.content['application/json'].schema

  it('names what breaks a client', (t) => {
    const cases = {
      'operation-removed': (s) => delete s.paths['/orders/{id}'],
      'field-removed': (s) => delete schema(s).properties.status,
      'field-required': (s) => body(s).required.push('note'),
      enum: (s) => schema(s).properties.status.enum.push('refunded')
    }
    for (const [rule, edit] of Object.entries(cases)) {
      const { code, out } = review(t, edit)
      assert.equal(code, 1, `${rule}\n${out}`)
      assert.match(out, new RegExp(`breaking .*${rule}`))
    }
  })

  it('lets additions through', (t) => {
    const { code, out } = review(t, (s) => {
      schema(s).properties.total = { type: 'integer' }
      body(s).properties.gift = { type: 'boolean' }
      s.paths['/orders/latest'] = { get: { operationId: 'listItems', responses: { 200: { description: 'ok' } } } }
    })
    assert.equal(code, 0, out)
    assert.match(out, /0 breaking change/)
  })

  it('compares with a git revision and survives a schema that contains itself', (t) => {
    const loop = changed((s) => {
      s.components = {
        schemas: { Node: { type: 'object', properties: { child: { $ref: '#/components/schemas/Node' } } } }
      }
      s.paths['/orders/{id}'].get.responses[200].content['application/json'].schema = {
        $ref: '#/components/schemas/Node'
      }
    })
    const b = box(t, { 'openapi.json': loop })
    initRepo(b.project, b.env)
    git(['add', '.'], b)
    git(['commit', '-qm', 'feat: api'], b)
    const { code, out } = run(script('api-design', 'openapi-review.mjs'), ['openapi.json', '--base', 'HEAD'], b)
    assert.equal(code, 0, out)
  })
})

describe('api-coverage.mjs', () => {
  it('matches a path with parameters and a server prefix, not a longer path', () => {
    assert.equal(matches('/orders/{id}', '/orders/7'), true)
    assert.equal(matches('/orders', '/api/v1/orders'), true)
    assert.equal(matches('/orders', '/users/orders'), false)
    assert.equal(matches('/orders', '/orders/7'), false)
  })

  it('lists the operation without a test and the answer nobody expects', (t) => {
    const test = "test('makes one', async () => {\n  await request(app).post('/orders').send({}).expect(201);\n});\n"
    const b = box(t, { 'openapi.json': JSON.stringify(SPEC), 'test/a.test.js': test })
    const { code, out } = run(script('api-tests', 'api-coverage.mjs'), ['openapi.json', 'test'], b)
    assert.equal(code, 1, out)
    assert.match(out, /1 of 2 operation/)
    assert.match(out, /GET +\/orders\/\{id\}/)
    assert.match(out, /422/)
  })

  it('counts a call for the most literal path only', () => {
    const e = (p) => ({ method: 'GET', path: p, auth: 'public', responses: ['200'] })
    const rows = coverage(
      [e('/orders/{id}'), e('/orders/export')],
      [{ file: 'a.test.js', text: "request(app).get('/orders/export').expect(200)\n" }]
    )
    assert.deepEqual(
      rows.map((r) => r.tests),
      [0, 1]
    )
  })
})

describe('schema-check.mjs', () => {
  const check = (t, sql, ...args) =>
    run(script('data-modeling', 'schema-check.mjs'), ['s.sql', ...args], box(t, { 's.sql': sql }))

  it('finds a missing key, an unindexed foreign key and money as float', (t) => {
    const { code, out } = check(
      t,
      'CREATE TABLE a (id int PRIMARY KEY);\nCREATE TABLE b (a_id int REFERENCES a (id), price float);\n'
    )
    assert.equal(code, 1, out)
    for (const rule of ['no-primary-key', 'foreign-key-without-index', 'money-as-float'])
      assert.match(out, new RegExp(rule))
  })

  it('accepts the worked example of the skill and draws it', (t) => {
    const text = readFileSync(path.join(REPO, 'skills/data-modeling/reference/example.md'), 'utf8')
    const sql = text.match(/```sql\n(CREATE TABLE[\s\S]*?)```/)[1]
    const { code, out } = check(t, sql)
    assert.equal(code, 0, out)
    assert.match(out, /0 finding/)
    assert.match(check(t, sql, '--mermaid').out, /customers \|\|--o\{ bookings/)
  })

  it('needs a table', (t) => assert.equal(check(t, 'SELECT 1;\n').code, 2))
})

describe('slo.mjs', () => {
  it('turns a target into minutes, requests and a burn rate', () => {
    assert.equal(slo({ target: 99.9, days: 30 }).minutes, 43.2)
    const r = slo({ target: 99.9, days: 30, requests: 1000000, failed: 400, elapsed: 6 })
    assert.equal(r.budget, 5000)
    assert.equal(r.burn, 0.4)
  })

  it('ends with 1 when the budget is spent and 2 for a target of 100', (t) => {
    const b = box(t)
    assert.equal(run(script('observability', 'slo.mjs'), ['99', '--requests', '1000', '--failed', '20'], b).code, 1)
    assert.equal(run(script('observability', 'slo.mjs'), ['100'], b).code, 2)
  })
})

describe('timeline.mjs', () => {
  it('reads times in a zone and goes over midnight', () => {
    const notes = parseNotes('- 23:50 started: errors\n- 00:10 mitigated: rolled back\nno time here\n', {
      date: '2026-05-04',
      offset: '+02:00'
    })
    assert.deepEqual(
      notes.map((n) => new Date(n.at).toISOString()),
      ['2026-05-04T21:50:00.000Z', '2026-05-04T22:10:00.000Z']
    )
    assert.deepEqual(spans(notes), [{ name: 'time to mitigate', minutes: 20 }])
  })

  it('masks the usual forms of a secret', () => {
    const x = 'Zx9'.repeat(8)
    const jwt = `${'ey'}J${x}.${x}.${x}`
    const forms = {
      'header, bearer': `Authorization: Bearer ${x}`,
      'header, basic': `authorization: Basic ${x}==`,
      'header in JSON': `{"Authorization": "Bearer ${x}"}`,
      'header without a scheme': `Authorization: ${x}`,
      'bearer alone': `sent bearer ${x}`,
      'bearer and a colon': `bearer: ${x}`,
      'bearer and an equals sign': `bearer=${x}`,
      'bearer with spaces': `Bearer = ${x}`,
      'bearer in JSON': `{"bearer":"${x}"}`,
      'token with a scheme': `token: Bearer ${x}`,
      'token equals a scheme': `access_token=Bearer ${x}`,
      'option with a scheme': `ran --token Bearer ${x}`,
      'bearer with a scheme': `bearer: token ${x}`,
      'secret with basic': `--secret=Basic ${x}`,
      'authorization alone': `authorization ${x}`,
      'authorization and a scheme': `sent authorization Basic ${x}`,
      'authorization and bearer': `authorization bearer ${x}`,
      'names in a row': `token secret is ${x}`,
      'authorization and a digest': `authorization digest username="a", response="${x}"`,
      cookie: `Cookie: a=${x}; sid=${x}`,
      'environment variable': `DB_PASSWORD=${x}`,
      'variable with a suffix': `export API_KEY_PROD='${x}'`,
      'short value': `password=${x.slice(0, 3)}`,
      'JSON pair': `{"password": "${x} ${x}", "a": 1}`,
      'escaped quote': `{"client_secret":"a\\"${x}"}`,
      'header with a scheme of its own': `Authorization: AWS4-HMAC-SHA256 Credential=${x}, Signature=${x}`,
      'header of a digest': `Proxy-Authorization: Digest username="a", response="${x}"`,
      'JSON inside JSON': `{\\"password\\": \\"a ${x}\\", \\"a\\": 1}`,
      'a quote inside JSON inside JSON': `{\\"token\\":\\"a\\\\\\"${x}\\"}`,
      'header inside JSON inside JSON': `{\\"Authorization\\": \\"Basic ${x}\\"}`,
      'a quote in a bare value': `password=ab"${x}'${x}`,
      'command line': `deploy --db-password ${x} --now`,
      'in words': `the password is ${x}`,
      'login in an address': `postgres://shop:${x}@db.example.test/shop`,
      'at sign in the password': `postgres://shop:p@${x}@db.example.test/shop`,
      'key in an address': `https://example.test/f?a=1&sig=${x}`,
      'a JWT': `got ${jwt} back`,
      'a GitHub token': `used ${'gh'}p_${x}`,
      'an AWS key': `key ${'AK'}IA${x.toUpperCase().slice(0, 16)}`,
      'an sk- key': `key ${'s'}k-${x}`,
      'a private key': `-----BEGIN RSA ${'PRIVATE'} KEY-----${x}`
    }
    for (const [name, text] of Object.entries(forms)) {
      const got = mask(text)
      assert.match(got, /\*\*\*/, name)
      for (const part of [x, x.slice(0, 3), x.toUpperCase().slice(0, 16)])
        assert.ok(!got.includes(part), `${name}: ${got}`)
    }
    assert.match(mask(forms['login in an address']), /@db\.example\.test/)
    assert.equal(mask(forms['JSON inside JSON']), '{\\"password\\": ***, \\"a\\": 1}')
  })

  it('masks a word after the name of a secret, unless it is a common one', () => {
    for (const text of ['the password is hunterhunter', 'db_password hunterhunter', 'token expired-hunterhunter'])
      assert.ok(!mask(text).includes('hunter'), mask(text))
  })

  it('leaves ordinary notes alone', () => {
    for (const text of [
      'rolled back v1.4.0',
      'the token bucket was empty',
      'authorization failed for two users, bearer tokens expired',
      'authorization bearer tokens expired',
      'the token expired, then the secret rotation ran',
      'token refresh failed; password is incorrect',
      'see https://example.test/@shop/a',
      'time to detect: 4 min'
    ])
      assert.equal(mask(text), text)
  })

  it('masks before it cuts a long line, in notes and in commits', () => {
    const secret = `${'gh'}p_${'Zx9'.repeat(10)}`
    const [note] = parseNotes(`14:00 ${'a'.repeat(980)} ${secret}`, { date: '2026-05-04' })
    assert.ok(!note.text.includes('Zx9'))
    const [odd] = parseNotes(`14:00 Authorization: a\u2028${secret} b\r${secret}`, { date: '2026-05-04' })
    assert.equal(odd.text, 'Authorization: ***')
  })

  it('lists the commits before the start', (t) => {
    const b = box(t, { a: 'a' })
    initRepo(b.project, b.env)
    git(['add', '.'], b)
    const env = { ...b.env, GIT_COMMITTER_DATE: '2026-05-04T10:00:00Z', GIT_AUTHOR_DATE: '2026-05-04T10:00:00Z' }
    git(['commit', '-qm', 'feat: risky'], { cwd: b.project, env })
    const args = ['suspects', '--before', '2026-05-04T12:00:00Z']
    const { code, out } = run(script('incident', 'timeline.mjs'), args, b)
    assert.equal(code, 0, out)
    assert.match(out, /120 min before .*feat: risky/)
    assert.equal(run(script('incident', 'timeline.mjs'), ['suspects', '--before', '2026-05-04 12:00'], b).code, 2)
  })
})

describe('grade.mjs', () => {
  it('runs every kind of check', () => {
    const table = [
      [{ equals: 'a' }, 'a\n', 'b'],
      [{ one_of: ['a', 'b'] }, 'b', 'c'],
      [{ contains: 'Refund' }, 'a refund', 'none'],
      [{ not_contains: ['secret'] }, 'fine', 'a Secret'],
      [{ regex: '^\\d+$' }, '12', 'x'],
      [{ max_chars: 3 }, 'abc', 'abcd'],
      [{ number: { value: 1299.5, tolerance: 0.1 } }, 'The total is 1,299.50 EUR', 'about 13'],
      [{ json: true }, '```json\n{"a": 1}\n```', 'Sure! {}'],
      [{ json_path: { path: 'a[0].b', equals: 2 } }, '{"a":[{"b":2}]}', '{"a":[]}'],
      [{ json_path: { path: 'a', type: 'array' } }, '{"a":[]}', '{"a":{}}'],
      [{ json_path: { path: 'constructor' } }, '{"constructor":1}', '{}']
    ]
    for (const [check, good, bad] of table) {
      assert.equal(runCheck(check, good).pass, true, JSON.stringify(check))
      assert.equal(runCheck(check, bad).pass, false, JSON.stringify(check))
    }
  })

  it('does the statistics', () => {
    const [low, high] = wilson(16, 20)
    assert.ok(Math.abs(low - 0.584) < 0.001 && Math.abs(high - 0.919) < 0.001)
    assert.equal(signTest(8, 1), 0.0390625)
    assert.equal(signTest(0, 0), 1)
  })

  it('fails a case that passes only sometimes and names what got worse', () => {
    const cases = ['a', 'b'].map((id) => ({ id, input: id, expect: [{ equals: 'ok' }] }))
    const before = grade(cases, [{ id: 'a', output: 'ok' }])
    const after = grade(cases, [
      { id: 'a', output: 'ok' },
      { id: 'a', output: 'no' },
      { id: 'b', output: 'ok' }
    ])
    assert.equal(after.rows[0].unstable, true)
    assert.deepEqual(before.rows[1].reasons, ['no answer'])
    const change = compare(before, after)
    assert.deepEqual([change.better, change.worse], [['b'], ['a']])
  })

  it('stops a pattern that backtracks without end, and goes on', () => {
    const evil = `${'a'.repeat(40)}!`
    for (const pattern of ['^(a+)+$', '^(a|aa)+$', '^(a|a?)+$']) {
      const start = performance.now()
      const got = runCheck({ regex: pattern }, evil)
      assert.equal(got.pass, false, pattern)
      assert.match(got.reason, /stopped after 1 s/, pattern)
      assert.ok(performance.now() - start < 14000, pattern)
    }
    assert.equal(testPattern('^b$', '', 'b'), 'match')
    assert.equal(runCheck({ regex: ['^B$', 'i'] }, 'b').pass, true)
    assert.match(runCheck({ regex: '^c$' }, 'b').reason, /does not match/)
  })

  it('ends by itself after a pattern was stopped', (t) => {
    const b = box(t, {
      'cases.jsonl': '{"id":"a","input":"x","expect":[{"regex":"^(a|aa)+$"}]}\n',
      'answers.jsonl': `{"id":"a","output":"${'a'.repeat(60)}!"}\n`
    })
    const { code, out } = run(script('prompt-evals', 'grade.mjs'), ['cases.jsonl', 'answers.jsonl'], b)
    assert.equal(code, 1, out)
    assert.match(out, /0 of 1 case/)
    assert.match(out, /stopped after 1 s/)
  })

  it('refuses a case file with mistakes', () => {
    const text = caseProblems([
      { id: 1, input: 'a', expect: [{ regex: '(a' }] },
      { id: 1, input: 'a', expect: [{ json_path: { path: 'a', one_of: [1] } }] },
      { id: 2, input: 'b', expect: [] }
    ]).join('\n')
    for (const part of [/does not compile/, /used twice/, /the same input/, /json_path takes/, /at least one check/])
      assert.match(text, part)
  })
})

describe('the llm stack tag', () => {
  const tags = (t, files) => projectTags(box(t, files).project).tags
  it('comes from the SDK of a model provider and from nothing else', (t) => {
    assert.ok(tags(t, { 'package.json': '{"dependencies":{"openai":"^6.0.0"}}' }).includes('llm'))
    assert.ok(tags(t, { 'requirements.txt': 'django==6.0\nanthropic>=0.70\n' }).includes('llm'))
    assert.ok(!tags(t, { 'package.json': '{"dependencies":{"express":"^5.0.0"}}' }).includes('llm'))
    assert.ok(!tags(t, { 'requirements.txt': 'mcp-something==1\n' }).includes('llm'))
  })
})
