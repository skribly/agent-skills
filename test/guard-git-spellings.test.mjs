/*
 * The portable guard reads a git command as words: `git -C`, other options before the command, a `+` in front of a
 * branch, a deleted branch, a changed core.hooksPath, wrappers, `cd` and code given to a shell do not hide what git
 * does. A text that only names such a command passes. The branch is the one of the folder git works in.
 */
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { spawnSync } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluateGuard } from '../shared/scripts/guard.mjs'
import { sandbox } from './helpers.mjs'

const GUARD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../shared/scripts/guard.mjs')

const judge = (command, currentBranch = 'feat/x') =>
  evaluateGuard({ cwd: '/workspace/demo-repo', tool_name: 'Bash', tool_input: { command } }, { currentBranch })

function refuses(reason, commands, branch) {
  for (const command of commands)
    it(`refuses ${JSON.stringify(command)}`, () => assert.match(judge(command, branch).reason ?? 'allowed', reason))
}

function allows(commands, branch) {
  for (const command of commands)
    it(`allows ${JSON.stringify(command)}`, () => assert.equal(judge(command, branch).reason, null))
}

describe('a force push in every spelling', () => {
  refuses(/force push/u, [
    'git push -f',
    'git push -uf origin feat/x',
    'git push --force-with-lease=feat/x origin feat/x',
    'git -C . push --force',
    'git -C ../other --no-pager push -f origin feat/x',
    'git --no-pager push --force',
    'git -c user.name=x push --force',
    'git --git-dir .git push --force',
    'git push origin +feat/x',
    'git push origin +HEAD:feat/x',
    'git push --mirror backup',
    'git push --prune origin',
    '/usr/bin/git push --force',
    'sudo -u deploy git push --force',
    'env GIT_SSH=x git push --force',
    'cd app && git push --force',
    'if git diff --quiet; then git push --force; fi',
    'for r in a b; do git -C $r push --force; done',
    'f() { git push --force; }; f',
    'timeout 60 git push --force',
    'echo $(git push --force)',
    'bash -c "git push --force"',
    'bash -lc "cd app && git -C . push --force"',
    'eval "git push --force"',
    'echo "git push --force" | sh',
    'bash <<EOF\ngit push --force\nEOF',
    'ssh host "cd app; git push --force"',
    `node -e "require('child_process').execSync('git push --force')"`,
    'find . -name .git -execdir git push --force ;'
  ])
  allows([
    'git push',
    'git push -u origin feat/x',
    'git push origin feat/x:feat/x',
    'git push -o ci.skip origin feat/x',
    'git -C ../other push origin feat/x',
    'git push --follow-tags origin feat/x',
    'git commit -m "docs: never use git push --force"',
    'echo "git push --force is refused"',
    'grep -rn "git push --force" .docs'
  ])
})

describe('a push to main in every spelling', () => {
  refuses(/direct push to main/u, [
    'git push origin main',
    'git -C . push origin main',
    'git push origin HEAD:main',
    'git push origin feat/x:refs/heads/main',
    'git push --repo origin main',
    'git push --all origin',
    'git push origin develop main',
    'git push origin :'
  ])
  allows([
    'git push origin develop',
    'git push origin develop:main',
    'git push origin feat/main-menu',
    'git push origin main-menu'
  ])
  refuses(/direct push/u, ['git push', 'git push origin HEAD', 'git push origin @', 'git -C . push'], 'main')
  refuses(/direct push/u, ['git switch main && git push', 'git checkout main; git push origin HEAD'])
  allows(['git switch feat/y && git push', 'git switch -c feat/y main && git push -u origin HEAD'], 'main')
})

describe('a deleted branch on the remote', () => {
  refuses(/deleting (?:main|master|develop) on the remote/u, [
    'git push origin --delete develop',
    'git push -d origin main',
    'git push origin :develop',
    'git -C . push origin :refs/heads/master'
  ])
  allows(['git push origin --delete feat/x', 'git push origin :feat/x'])
})

describe('the git hooks and aliases', () => {
  refuses(/core\.hooksPath/u, [
    'git config core.hooksPath /dev/null',
    'git config --local core.hookspath /tmp/none',
    'git config set core.hooksPath x',
    'git config --unset core.hooksPath',
    'git -C . config core.hooksPath /dev/null',
    'git -c core.hooksPath=/dev/null commit -m x',
    'GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null git commit -m x'
  ])
  refuses(/alias/u, ["git -c alias.p='push --force' p", "git -c alias.x='!rm -rf ..' x"])
  allows([
    'git config core.hooksPath',
    'git config --get core.hooksPath',
    'git config get core.hooksPath',
    'git config user.name x'
  ])
})

describe('a commit in every spelling', () => {
  refuses(/AI attribution trailer/u, [
    'git -C . commit -m "feat: x\n\nCo-Authored-By: Claude <noreply@anthropic.com>"',
    'git --no-pager commit -m x --trailer "Co-Authored-By=Claude <noreply@anthropic.com>"',
    'git -C . commit -F - <<EOF\nfeat: x\n\nCo-Authored-By: Claude <noreply@anthropic.com>\nEOF'
  ])
  refuses(/direct commit to main/u, ['git -C . commit -m "feat: x"', 'git commit -am x'], 'main')
  refuses(/direct commit to main/u, ['git checkout main && git commit -m x'])
  allows(['git switch -c feat/y && git commit -m x', 'git log --grep commit'], 'main')
})

describe('rm -rf after a cd, and hooks behind git -C', () => {
  refuses(/rm -rf outside/u, [
    'cd .. && rm -rf other',
    'cd app && rm -rf ../../other',
    'sudo -u x rm -rf /srv',
    'timeout 5 rm -rf /srv',
    '[ -d x ] && { rm -rf /srv; }',
    'rm -fr ${HOME}/x',
    'bash -c "rm -rf /srv"',
    `python3 -c "import os; os.system('rm -rf /srv')"`
  ])
  allows(['cd app && rm -rf ../build', 'cd app && rm -rf dist'])
  refuses(/protected hook/u, ['git -C .agents rm hooks/guard.mjs', 'git -C . rm -r .git/hooks'])
  allows(['git -C docs rm hooks/readme.md'])
})

describe('the branch of the folder git works in', () => {
  it('is read from the folder of git -C and of cd, not from the folder of the session', () => {
    const box = sandbox()
    try {
      const repos = Object.fromEntries(
        [
          ['one', 'main'],
          ['two', 'feat/x']
        ].map(([name, branch]) => {
          const dir = path.join(box.project, name)
          mkdirSync(dir, { recursive: true })
          for (const args of [
            ['init', '-q', '-b', branch],
            ['-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'start']
          ])
            assert.equal(spawnSync('git', args, { cwd: dir }).status, 0)
          return [name, dir]
        })
      )
      const run = (cwd, command) =>
        spawnSync(process.execPath, [GUARD, '--agent', 'claude'], {
          input: JSON.stringify({ cwd, tool_name: 'Bash', tool_input: { command } }),
          encoding: 'utf8',
          env: { ...process.env, SKRIBLY_GUARD_BRANCH: '' }
        }).status
      assert.equal(run(repos.two, 'git push'), 0)
      assert.equal(run(repos.two, 'git -C ../one push'), 2)
      assert.equal(run(repos.two, 'cd ../one && git commit -m x'), 2)
      assert.equal(run(repos.one, 'git push'), 2)
      assert.equal(run(repos.one, 'git -C ../two push'), 0)
    } finally {
      box.cleanup?.()
    }
  })
})

describe('time', () => {
  it('judges long commands of many small parts fast', () => {
    const started = Date.now()
    for (const command of [
      'git commit -m x;'.repeat(4000),
      `sudo ${'git '.repeat(16000)}`,
      `eval ${'"a b" '.repeat(10000)}`,
      `node -e "${"'git a' ".repeat(9000)}"`,
      'bash -c "x y" '.repeat(4600),
      'grep -r x . '.repeat(5000),
      `grep -r x ${'. '.repeat(30000)}`
    ])
      judge(command.slice(0, 65536))
    assert.ok(Date.now() - started < 5000, `${Date.now() - started} ms`)
  })
})
