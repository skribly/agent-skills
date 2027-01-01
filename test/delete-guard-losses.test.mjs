/*
 * The delete guard asks before work or data is lost that no commit gives back: a git command that throws unsaved changes
 * away (only when there are some, with their number), Docker volumes, databases, infrastructure, and a find with a filter
 * that deletes tracked files in bulk. Every case runs in a real repository of its own.
 */
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { after, describe, it } from 'node:test'
import { check } from '../shared/scripts/delete-guard.mjs'
import { sandbox } from './helpers.mjs'

const boxes = []
after(() => boxes.forEach((box) => box.cleanup()))

function repository({ files = 25 } = {}) {
  const box = sandbox()
  boxes.push(box)
  const dir = box.project
  const git = (...args) => {
    const r = spawnSync('git', args, { cwd: dir, env: box.env, encoding: 'utf8' })
    assert.equal(r.status, 0, `git ${args.join(' ')}: ${r.stderr}`)
  }
  const write = (name, text = 'x\n') => {
    mkdirSync(path.dirname(path.join(dir, name)), { recursive: true })
    writeFileSync(path.join(dir, name), text)
  }
  git('init', '-q', '-b', 'develop')
  for (let i = 0; i < files; i++) write(`src/f${i}.js`)
  write('docs/a.md')
  write('docs/b.md')
  git('add', '.')
  git('commit', '-qm', 'files')
  git('branch', 'other')
  return { dir, git, write, ask: (command, cwd = dir) => check(command, { cwd, env: box.env }) }
}

describe('unsaved changes in git', () => {
  const clean = repository()
  const dirty = repository()
  dirty.write('src/f1.js', 'changed\n')
  dirty.write('src/f2.js', 'changed\n')
  dirty.write('docs/a.md', 'staged\n')
  dirty.git('add', 'docs/a.md')
  rmSync(path.join(dirty.dir, 'docs/b.md'))

  for (const [command, reason] of [
    ['git reset --hard', /lose changes in 3 files/u],
    ['git reset --hard HEAD~3', /lose changes in 3 files/u],
    ['git reset --har', /lose changes in 3 files/u],
    ['git -C src reset --hard origin/develop', /lose changes in 3 files/u],
    ['cd src && git reset --hard', /lose changes in 3 files/u],
    ['bash -c "git reset --hard"', /lose changes in 3 files/u],
    ['sudo git reset --hard', /lose changes in 3 files/u],
    ['git checkout -- .', /git checkout would lose changes in 2 files/u],
    ['git checkout .', /lose changes in 2 files/u],
    ['git checkout src/f1.js', /lose changes in 1 file that/u],
    ['git checkout HEAD -- .', /lose changes in 3 files/u],
    ['git checkout HEAD docs', /lose changes in 1 file that/u],
    ['git checkout -f other', /lose changes in 3 files/u],
    ['git switch --discard-changes other', /git switch would lose changes in 3 files/u],
    ['git switch -f other', /lose changes in 3 files/u],
    ['git restore .', /git restore would lose changes in 2 files/u],
    ['git restore --source HEAD src', /lose changes in 2 files/u],
    ['git restore -SW .', /lose changes in 3 files/u],
    [`node -e "require('child_process').execSync('git reset --hard')"`, /lose changes in 3 files/u],
    ['cd "$DIR" && git reset --hard', /cannot resolve/u],
    ['cd "$DIR" && git checkout .', /cannot resolve/u],
    ['git -C "$DIR" restore .', /cannot resolve/u]
  ]) {
    it(`asks: ${command}`, () => assert.match(dirty.ask(command) ?? 'passed', reason))
    if (!command.includes('$DIR'))
      it(`passes in a clean tree: ${command}`, () => assert.equal(clean.ask(command), null))
  }

  for (const command of [
    'git reset',
    'git reset --soft HEAD~1',
    'git checkout other',
    'git checkout -b new',
    'git switch other',
    'git switch -c new',
    'git restore --staged .',
    'git restore docs/b.md',
    'git checkout -- docs/b.md',
    'git checkout -p',
    'git checkout "$BRANCH"',
    'cd "$DIR" && git checkout other',
    'git stash',
    'git stash pop',
    'git commit -m "git reset --hard is asked about"'
  ])
    it(`passes with unsaved changes: ${command}`, () => assert.equal(dirty.ask(command), null))
})

describe('stashes and worktrees', () => {
  const repo = repository({ files: 1 })
  it('asks about a stash only when there is one', () => {
    assert.equal(repo.ask('git stash clear'), null)
    repo.write('docs/a.md', 'one\n')
    repo.git('stash')
    assert.match(repo.ask('git stash drop'), /deletes a saved stash/u)
    repo.write('docs/a.md', 'two\n')
    repo.git('stash')
    assert.match(repo.ask('git stash clear'), /deletes 2 saved stashes/u)
    assert.equal(repo.ask('git stash list'), null)
  })

  it('asks about a forced removal of a worktree with changes or new files', () => {
    repo.git('worktree', 'add', '-q', '-b', 'tree', '../tree')
    assert.equal(repo.ask('git worktree remove --force ../tree'), null)
    writeFileSync(path.join(repo.dir, '../tree/new.txt'), 'x')
    assert.match(
      repo.ask('git worktree remove --force ../tree'),
      /worktree remove --force would lose changes in 1 file/u
    )
    assert.match(repo.ask('git worktree remove -f "$TREE"'), /cannot resolve/u)
    assert.equal(repo.ask('git worktree remove ../tree'), null)
    assert.equal(repo.ask('git worktree remove --force ../gone'), null)
  })

  it('says nothing outside a repository', () => {
    const box = sandbox()
    boxes.push(box)
    assert.equal(check('git reset --hard', { cwd: box.project, env: box.env }), null)
  })
})

describe('volumes, databases and infrastructure', () => {
  const { ask } = repository({ files: 1 })
  for (const command of [
    'docker compose down -v',
    'docker compose -f compose.yaml -p test down --volumes',
    'docker-compose down -v --remove-orphans',
    'docker volume prune -f',
    'docker volume rm app_data',
    'docker system prune -af --volumes',
    'dropdb app',
    'sudo -u postgres dropdb app',
    'docker compose exec -T db dropdb -U app app',
    'docker exec db sh -c "dropdb app"',
    'docker exec -i db psql -U app -c "DROP DATABASE app"',
    'psql -c "truncate notes"',
    'mysqladmin -f drop app',
    'redis-cli -n 1 FLUSHALL',
    'npm run db:reset',
    'npm run db:reset -- --yes',
    'pnpm db:drop',
    'yarn run reset-db',
    'npx prisma migrate reset --force',
    'pnpm exec prisma db push --force-reset',
    'php artisan migrate:fresh --seed',
    'bundle exec rails db:drop',
    'python manage.py flush --no-input',
    'terraform destroy -auto-approve',
    'terraform -chdir=infra destroy',
    'tofu apply -destroy',
    'bash -c "cd app && docker compose down -v"'
  ])
    it(`asks: ${command}`, () => assert.match(ask(command) ?? 'passed', /Docker volumes|a database|infrastructure/u))

  for (const command of [
    'docker compose down',
    'docker compose up -d',
    'docker run --rm -v data:/data alpine ls',
    'docker volume ls',
    'docker system prune -f',
    'npm run db:migrate',
    'npm run reset-styles',
    'npm run test -- db:reset',
    'npx prisma migrate dev',
    'php artisan migrate',
    'psql -c "select * from notes"',
    'terraform plan -destroy',
    'terraform apply',
    'terraform destroy --help',
    'grep -rn "docker compose down -v" docs',
    'echo dropdb app',
    'git commit -m "docs: npm run db:reset"'
  ])
    it(`passes: ${command}`, () => assert.equal(ask(command), null))
})

describe('find with a filter', () => {
  const { ask, dir } = repository()
  for (const [command, reason] of [
    ['find . -name "*.js" -delete', /a delete of 25 tracked files/u],
    ['find . -type f -iname "*.JS" -delete', /a delete of 25 tracked files/u],
    ['find src -name "f*" -exec rm {} +', /a delete of 25 tracked files/u],
    ['find . -name src -exec rm -rf {} +', /a delete of 25 tracked files/u],
    ['find . -path "./src/*" -delete', /a delete of 25 tracked files/u],
    ['find . -path "*/f1*" -o -name "*.js" -delete', /tracked files/u],
    ['find . -mtime +30 -delete', /a delete of up to 27 tracked files/u],
    ['find . -name "$X" -delete', /up to 27 tracked files/u],
    ['find . ! -name "*.md" -delete', /up to 27 tracked files/u],
    ['find . -name node_modules -prune -o -name "*.js" -delete', /a delete of 25 tracked files/u]
  ])
    it(`asks: ${command}`, () => assert.match(ask(command) ?? 'passed', reason))

  for (const command of [
    'find . -name "*.md" -delete',
    'find . -name "*.log" -delete',
    'find . -name node_modules -exec rm -rf {} +',
    'find . -path "*/__pycache__/*" -delete',
    'find docs -mtime +30 -delete',
    'find . -type d -empty -delete',
    'find . -name "*.js"'
  ])
    it(`passes: ${command}`, () => assert.equal(ask(command), null))

  it('counts from the folder the command runs in', () => {
    assert.match(ask('find . -name "*.js" -delete', path.join(dir, 'src')), /25 tracked files/u)
    assert.match(ask('find . -path "./f*" -delete', path.join(dir, 'src')), /25 tracked files/u)
    assert.equal(ask('find . -name "*.js" -delete', path.join(dir, 'docs')), null)
  })
})
