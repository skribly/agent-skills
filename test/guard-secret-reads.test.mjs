/*
 * The portable guard refuses a command that prints a file of secrets: .env and its variants, private keys, and a
 * recursive grep of a folder that holds one. Loading or copying such a file, asking whether a name is in it, and
 * reading the example file pass.
 */
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { evaluateGuard } from '../shared/scripts/guard.mjs'
import { sandbox } from './helpers.mjs'

const box = sandbox()
const bare = sandbox()
after(() => [box, bare].forEach((one) => one.cleanup()))
for (const name of ['.env', '.env.example', 'a.js']) writeFileSync(path.join(box.project, name), 'x')
writeFileSync(path.join(bare.project, '.env.example'), 'x')

const judge = (command, cwd = box.project) =>
  evaluateGuard({ cwd, tool_name: 'Bash', tool_input: { command } }, { currentBranch: 'feat/x' }).reason

describe('a command that prints secrets', () => {
  for (const command of [
    'cat .env',
    'cat < .env',
    'head -5 config/.env.local',
    'sudo cat /srv/app/prod.env',
    'cd app && tail .env.production',
    'grep SECRET .env',
    'grep -n . .env .env.example',
    'grep -e x .env',
    'sed -n 1,5p .env',
    'awk -F= "{print $2}" .env',
    'base64 ~/.ssh/id_ed25519',
    'cat certs/server.key',
    'bash -c "cat .env"',
    'test -f .env && cat .env',
    'git show HEAD:.env',
    'git diff -- .env',
    'Get-Content .env',
    'grep -rn token .',
    'grep -R token',
    'rg --hidden token'
  ])
    it(`refuses: ${command}`, () => assert.match(judge(command) ?? 'allowed', /prints .*(?:env|key|id_ed25519)/u))

  for (const command of [
    'cat .env.example',
    'cp .env.example .env',
    'source .env && npm start',
    'node --env-file=.env server.mjs',
    'docker compose --env-file .env up -d',
    'grep -q "^API_KEY=" .env',
    'grep -c . .env',
    'sed -i "s/^A=.*/A=1/" .env',
    'grep -rn ".env" src',
    'grep -n "\\.env" .gitignore',
    'jq .env package.json',
    'cat vite-env.d.ts src/env.ts',
    'ls -la .env',
    'grep -rn token src',
    "grep -rn --exclude='.env*' token .",
    'grep -rn --include="*.js" token .',
    'git grep token',
    'git grep ".env"',
    'rg token',
    'echo "cat .env"'
  ])
    it(`allows: ${command}`, () => assert.equal(judge(command), null))

  it('allows a recursive grep where there is no such file', () => {
    assert.equal(judge('grep -rn token .', bare.project), null)
  })
})
