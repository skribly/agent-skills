#!/usr/bin/env node
/*
 * Detects the project stack in one cheap pass: languages, frameworks, package managers, test runners,
 * linters, databases, migrations, API specs, CI and containers, with the commands to run.
 * A folder or file path goes into a command string or the report only when it is made of plain segments
 * (letters, digits, dot, underscore, hyphen, separated by /; no ".." and no leading hyphen); any other path is left
 * out and listed under "skipped" with the reason, because agents run these strings in POSIX shells and in cmd.exe.
 * branchProblem does the same for a branch name that goes into a git command. Shared by several skills (copied into
 * each by `agent-skills manifest --write`; edit shared/scripts/stack.mjs). Project roots are the repo root plus
 * sub-folders (max depth 2) that hold their own manifest. Compose and env files name the real databases; framework
 * settings list every driver, so they are only a fallback. Installed skill copies (.claude/skills, .agents/skills)
 * are skipped: they belong to the agents, not to the project's stack.
 * Usage: node stack.mjs [dir] [--json]
 */

import { runFile } from './launch.mjs';
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SKIP = /(^|\/)(node_modules|vendor|\.git|dist|build|\.next|\.nuxt|target|\.venv|venv|__pycache__|coverage|\.claude\/skills|\.agents\/skills)\//;

const read = (root, rel) => {
  try { return readFileSync(path.join(root, rel), 'utf8'); } catch { return ''; }
};
const json = (root, rel) => {
  try { return JSON.parse(read(root, rel)); } catch { return null; }
};

export function listFiles(root) {
  try {
    return runFile('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 })
      .split('\0').filter((f) => f && !SKIP.test(f));
  } catch {
    const out = [];
    const walk = (dir, rel, depth) => {
      if (depth > 6 || out.length > 20000) return;
      let entries = [];
      try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const e of entries) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (SKIP.test(`${r}/`)) continue;
        if (e.isDirectory()) walk(path.join(dir, e.name), r, depth + 1);
        else out.push(r);
      }
    };
    walk(root, '', 0);
    return out;
  }
}

const SEGMENT = /^[A-Za-z0-9._-]+$/;

export function unsafePath(rel) {
  if (typeof rel !== 'string' || rel === '') return 'the path is empty';
  if (rel === '.') return null;
  for (const segment of rel.split('/')) {
    if (segment === '') return 'the path has an empty segment';
    if (/[\u0000-\u001f\u007f]/.test(segment)) return 'the path holds a line break or another control character';
    if (!SEGMENT.test(segment)) return 'the path holds a character other than letters, digits, dot, underscore, hyphen and /';
    if (segment === '..') return 'the path has a ".." segment';
    if (segment.startsWith('-')) return 'a segment of the path starts with a hyphen';
  }
  return null;
}

export function branchProblem(name) {
  if (typeof name !== 'string' || name === '') return 'the branch name is empty';
  if (!/^[A-Za-z0-9._/-]+$/.test(name)) return 'the branch name holds a character other than letters, digits, dot, underscore, hyphen and /';
  if (name.startsWith('-')) return 'the branch name starts with a hyphen';
  if (name.includes('..')) return 'the branch name has a ".." segment';
  return null;
}

const runner = (pm) => ({ npm: 'npm run', pnpm: 'pnpm', yarn: 'yarn', bun: 'bun run' }[pm] || 'npm run');
const exec = (pm) => ({ npm: 'npx', pnpm: 'pnpm exec', yarn: 'yarn', bun: 'bunx' }[pm] || 'npx');

function detectProject(root, files) {
  const has = (rel) => files.includes(rel) || existsSync(path.join(root, rel));
  const any = (re) => files.some((f) => re.test(f));
  const s = { languages: [], frameworks: [], packageManagers: [], runtimes: {}, tests: [], e2e: [], lint: [], typecheck: [], build: [], libraries: [], monorepo: [] };
  const add = (key, value) => { if (value && !s[key].includes(value)) s[key].push(value); };

  const pkg = json(root, 'package.json');
  if (pkg) {
    const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
    const dep = (name) => Object.prototype.hasOwnProperty.call(deps, name);
    const pm = has('pnpm-lock.yaml') ? 'pnpm' : has('yarn.lock') ? 'yarn' : has('bun.lockb') || has('bun.lock') ? 'bun' : 'npm';
    const scripts = pkg.scripts || {};
    const script = (...names) => names.find((n) => scripts[n]);
    add('languages', has('tsconfig.json') || dep('typescript') ? 'TypeScript' : 'JavaScript');
    add('packageManagers', pm);
    s.runtimes.node = pkg.engines?.node || read(root, '.nvmrc').trim() || read(root, '.node-version').trim() || undefined;
    for (const [name, label] of [['next', 'Next.js'], ['nuxt', 'Nuxt'], ['@sveltejs/kit', 'SvelteKit'], ['@angular/core', 'Angular'], ['astro', 'Astro'], ['@remix-run/react', 'Remix'], ['vite', 'Vite'], ['react', 'React'], ['vue', 'Vue'], ['svelte', 'Svelte'], ['express', 'Express'], ['fastify', 'Fastify'], ['@nestjs/core', 'NestJS'], ['koa', 'Koa'], ['hono', 'Hono'], ['electron', 'Electron']]) if (dep(name)) add('frameworks', label);
    for (const [name, label] of [['prisma', 'Prisma'], ['@prisma/client', 'Prisma'], ['typeorm', 'TypeORM'], ['sequelize', 'Sequelize'], ['drizzle-orm', 'Drizzle'], ['mongoose', 'Mongoose'], ['knex', 'Knex'], ['supertest', 'supertest'], ['msw', 'msw'], ['nock', 'nock'], ['@testing-library/react', 'Testing Library'], ['@testing-library/vue', 'Testing Library'], ['graphql', 'GraphQL'], ['i18next', 'i18next'], ['vue-i18n', 'vue-i18n'], ['next-intl', 'next-intl']]) if (dep(name)) add('libraries', label);
    const testScript = script('test', 'test:unit');
    if (dep('vitest')) s.tests.push({ runner: 'vitest', command: testScript ? `${runner(pm)} ${testScript}` : `${exec(pm)} vitest run` });
    else if (dep('jest')) s.tests.push({ runner: 'jest', command: testScript ? `${runner(pm)} ${testScript}` : `${exec(pm)} jest` });
    else if (dep('mocha')) s.tests.push({ runner: 'mocha', command: testScript ? `${runner(pm)} ${testScript}` : `${exec(pm)} mocha` });
    else if (testScript && /node --test/.test(scripts[testScript])) s.tests.push({ runner: 'node:test', command: `${runner(pm)} ${testScript}` });
    else if (testScript && !/no test specified/.test(scripts[testScript])) s.tests.push({ runner: 'npm script', command: `${runner(pm)} ${testScript}` });
    if (dep('@playwright/test') || any(/^playwright\.config\.[cm]?[jt]s$/)) s.e2e.push({ runner: 'playwright', command: script('e2e', 'test:e2e') ? `${runner(pm)} ${script('e2e', 'test:e2e')}` : `${exec(pm)} playwright test`, config: files.find((f) => /^playwright\.config\./.test(f)) });
    if (dep('cypress')) s.e2e.push({ runner: 'cypress', command: `${exec(pm)} cypress run`, config: files.find((f) => /^cypress\.config\./.test(f)) });
    if (script('lint')) add('lint', `${runner(pm)} lint`);
    else if (dep('eslint')) add('lint', `${exec(pm)} eslint .`);
    if (dep('@biomejs/biome')) add('lint', `${exec(pm)} biome check .`);
    const tc = script('typecheck', 'type-check', 'tsc', 'check-types');
    if (tc) add('typecheck', `${runner(pm)} ${tc}`);
    else if (has('tsconfig.json')) add('typecheck', `${exec(pm)} tsc --noEmit`);
    if (script('build')) add('build', `${runner(pm)} build`);
    if (pkg.workspaces || has('pnpm-workspace.yaml')) add('monorepo', 'workspaces');
  }
  for (const [file, label] of [['turbo.json', 'turbo'], ['nx.json', 'nx'], ['lerna.json', 'lerna']]) if (has(file)) add('monorepo', label);

  const pyproject = read(root, 'pyproject.toml');
  const requirements = files.filter((f) => /(^|\/)requirements[^/]*\.txt$/.test(f)).map((f) => read(root, f)).join('\n');
  const pyText = `${pyproject}\n${requirements}\n${read(root, 'Pipfile')}\n${read(root, 'setup.py')}\n${read(root, 'setup.cfg')}`.toLowerCase();
  if (pyproject || requirements || has('setup.py') || has('Pipfile') || has('manage.py')) {
    const pyDep = (name) => new RegExp(`(^|[\\s"'\\[,])${name.replace(/[-_]/g, '[-_]')}([\\s"'=<>~!\\[;,]|$)`, 'm').test(pyText);
    const pm = has('poetry.lock') || /\[tool\.poetry\]/.test(pyproject) ? 'poetry' : has('uv.lock') ? 'uv' : has('Pipfile') ? 'pipenv' : 'pip';
    const run = { poetry: 'poetry run ', uv: 'uv run ', pipenv: 'pipenv run ', pip: '' }[pm];
    add('languages', 'Python');
    add('packageManagers', pm);
    s.runtimes.python = read(root, '.python-version').trim() || pyproject.match(/requires-python\s*=\s*"([^"]+)"/)?.[1] || pyproject.match(/^python\s*=\s*"([^"]+)"/m)?.[1] || undefined;
    const django = has('manage.py') || pyDep('django');
    if (django) add('frameworks', 'Django');
    for (const [name, label] of [['djangorestframework', 'DRF'], ['flask', 'Flask'], ['fastapi', 'FastAPI'], ['celery', 'Celery']]) if (pyDep(name)) add('frameworks', label);
    for (const [name, label] of [['sqlalchemy', 'SQLAlchemy'], ['alembic', 'Alembic'], ['factory-boy', 'factory_boy'], ['model-bakery', 'model_bakery'], ['responses', 'responses'], ['respx', 'respx'], ['vcrpy', 'vcrpy'], ['httpx', 'httpx'], ['pytest-django', 'pytest-django'], ['pytest-cov', 'pytest-cov'], ['django-debug-toolbar', 'django-debug-toolbar'], ['nplusone', 'nplusone']]) if (pyDep(name)) add('libraries', label);
    const pytest = /(^|[\s"'\[,])pytest([-_\w]*)([\s"'=<>~!\[;,]|$)/m.test(pyText) || has('pytest.ini') || has('conftest.py') || /\[tool\.pytest/.test(pyproject) || any(/(^|\/)conftest\.py$/);
    if (pytest) s.tests.push({ runner: 'pytest', command: `${run}pytest` });
    else if (django) s.tests.push({ runner: 'django', command: `${run}python manage.py test` });
    if (pyDep('ruff') || /\[tool\.ruff/.test(pyproject) || has('ruff.toml')) add('lint', `${run}ruff check .`);
    else if (pyDep('flake8') || has('.flake8')) add('lint', `${run}flake8`);
    if (pyDep('mypy') || /\[tool\.mypy/.test(pyproject) || has('mypy.ini')) add('typecheck', `${run}mypy .`);
  }

  const composer = json(root, 'composer.json');
  if (composer) {
    const req = { ...composer.require, ...composer['require-dev'] };
    const dep = (name) => Object.prototype.hasOwnProperty.call(req, name);
    add('languages', 'PHP');
    add('packageManagers', 'composer');
    s.runtimes.php = composer.require?.php;
    const laravel = dep('laravel/framework');
    if (laravel) add('frameworks', 'Laravel');
    if (dep('symfony/framework-bundle')) add('frameworks', 'Symfony');
    if (dep('pestphp/pest')) s.tests.push({ runner: 'pest', command: laravel ? 'php artisan test' : 'vendor/bin/pest' });
    else if (dep('phpunit/phpunit') || has('phpunit.xml') || has('phpunit.xml.dist')) s.tests.push({ runner: 'phpunit', command: laravel ? 'php artisan test' : 'vendor/bin/phpunit' });
    if (dep('laravel/pint')) add('lint', 'vendor/bin/pint --test');
    if (dep('friendsofphp/php-cs-fixer')) add('lint', 'vendor/bin/php-cs-fixer fix --dry-run --diff');
    if (dep('phpstan/phpstan') || dep('larastan/larastan') || dep('nunomaduro/larastan') || has('phpstan.neon') || has('phpstan.neon.dist')) add('typecheck', 'vendor/bin/phpstan analyse');
    if (dep('vimeo/psalm')) add('typecheck', 'vendor/bin/psalm');
    for (const [name, label] of [['barryvdh/laravel-debugbar', 'laravel-debugbar'], ['laravel/telescope', 'telescope'], ['doctrine/orm', 'Doctrine'], ['mockery/mockery', 'mockery']]) if (dep(name)) add('libraries', label);
  }

  const gomod = read(root, 'go.mod');
  if (gomod) {
    add('languages', 'Go');
    s.runtimes.go = gomod.match(/^go\s+(\S+)/m)?.[1];
    s.tests.push({ runner: 'go test', command: 'go test ./...' });
    add('lint', has('.golangci.yml') || has('.golangci.yaml') ? 'golangci-lint run' : 'go vet ./...');
    for (const [re, label] of [[/gin-gonic\/gin/, 'Gin'], [/labstack\/echo/, 'Echo'], [/gofiber\/fiber/, 'Fiber'], [/go-chi\/chi/, 'chi']]) if (re.test(gomod)) add('frameworks', label);
  }
  const gradle = read(root, 'build.gradle.kts') || read(root, 'build.gradle');
  const pom = read(root, 'pom.xml');
  if (gradle || pom) {
    add('languages', has('build.gradle.kts') || /kotlin/.test(gradle) || /kotlin/.test(pom) ? 'Kotlin/Java' : 'Java');
    if (/spring-boot|org\.springframework\.boot/.test(gradle + pom)) add('frameworks', 'Spring Boot');
    if (gradle) {
      add('packageManagers', 'gradle');
      s.tests.push({ runner: 'gradle', command: has('gradlew') ? './gradlew test' : 'gradle test' });
      add('build', has('gradlew') ? './gradlew build' : 'gradle build');
    } else {
      add('packageManagers', 'maven');
      s.tests.push({ runner: 'maven', command: has('mvnw') ? './mvnw test' : 'mvn test' });
      add('build', has('mvnw') ? './mvnw package' : 'mvn package');
    }
  }
  const gemfile = read(root, 'Gemfile');
  if (gemfile) {
    add('languages', 'Ruby');
    if (/['"]rails['"]/.test(gemfile)) add('frameworks', 'Rails');
    s.tests.push({ runner: /rspec/.test(gemfile) ? 'rspec' : 'minitest', command: /rspec/.test(gemfile) ? 'bundle exec rspec' : 'bin/rails test' });
  }
  if (has('Cargo.toml')) {
    add('languages', 'Rust');
    s.tests.push({ runner: 'cargo', command: 'cargo test' });
    add('lint', 'cargo clippy');
  }
  if (files.some((f) => /\.(csproj|sln)$/.test(f))) {
    add('languages', 'C#');
    s.tests.push({ runner: 'dotnet', command: 'dotnet test' });
  }

  return s;
}

const MANIFESTS = /(^|\/)(package\.json|composer\.json|pyproject\.toml|requirements\.txt|manage\.py|go\.mod|pom\.xml|build\.gradle(\.kts)?|Gemfile|Cargo\.toml|[^/]+\.csproj)$/;

export function projectRoots(files, limit = 8) {
  const dirs = new Set();
  for (const f of files) {
    if (!MANIFESTS.test(f)) continue;
    const dir = path.posix.dirname(f);
    if (dir === '.' || dir.split('/').length <= 2) dirs.add(dir);
  }
  return [...dirs].sort((a, b) => (a === '.' ? -1 : b === '.' ? 1 : a.localeCompare(b))).slice(0, limit);
}

const MIGRATIONS = [
  ['django', /^(.*\/migrations)\/\d{4}_[^/]+\.py$/],
  ['laravel', /^((?:.*\/)?database\/migrations)\/[^/]+\.php$/],
  ['prisma', /^((?:.*\/)?prisma\/migrations)\/[^/]+\/migration\.sql$/],
  ['alembic', /^((?:.*\/)?(?:alembic|migrations)\/versions)\/[^/]+\.py$/],
  ['flyway', /^((?:.*\/)?db\/migration)\/V\d+[^/]*\.sql$/],
  ['rails', /^((?:.*\/)?db\/migrate)\/\d+_[^/]+\.rb$/],
  ['knex/typeorm', /^((?:.*\/)?migrations)\/\d{8,}[^/]*\.[jt]s$/]
];

export function detectStack(root, files = listFiles(root)) {
  const skipped = new Map();
  const keep = (rel, kind) => {
    const reason = unsafePath(rel);
    if (reason && !skipped.has(rel)) skipped.set(rel, { path: rel, kind, reason });
    return !reason;
  };
  const projects = projectRoots(files, Infinity).filter((dir) => keep(dir, 'project folder')).slice(0, 8).map((dir) => {
    const prefix = dir === '.' ? '' : `${dir}/`;
    const sub = files.filter((f) => f.startsWith(prefix)).map((f) => f.slice(prefix.length));
    const p = detectProject(path.join(root, dir), sub);
    for (const t of p.e2e) if (t.config && !keep(`${prefix}${t.config}`, 'e2e config')) delete t.config;
    if (dir !== '.') {
      for (const key of ['tests', 'e2e']) p[key] = p[key].map((t) => ({ ...t, command: `cd ${dir} && ${t.command}` }));
      for (const key of ['lint', 'typecheck', 'build']) p[key] = p[key].map((c) => `cd ${dir} && ${c}`);
    }
    return { dir, ...p };
  }).filter((p) => p.languages.length || p.tests.length);
  const s = { projects, databases: [], migrations: [], apiSpecs: [], ci: [], containers: [], skipped: [] };
  const add = (key, value) => { if (value && !s[key].includes(value)) s[key].push(value); };
  const addPath = (key, value, kind) => { if (keep(value, kind)) add(key, value); };
  const composeFiles = files.filter((f) => /(^|\/)(docker-)?compose[^/]*\.ya?ml$/.test(f));
  const envFiles = files.filter((f) => /(^|\/)\.env(\.example|\.dist|\.sample)?$/.test(f));
  const settings = files.filter((f) => /(^|\/)(config\/database\.php|settings\.py|application\.(properties|ya?ml)|schema\.prisma)$/.test(f));
  const textOf = (list) => list.map((f) => read(root, f).slice(0, 20000)).join('\n').toLowerCase();
  const DB_HINT = /(image:\s*\S*(postgres|postgis|mysql|mariadb|mongo|redis|elasticsearch|opensearch|rabbitmq))|db_connection|database_url|db_engine|datasource/;
  const primary = textOf([...composeFiles, ...envFiles]);
  const dbText = DB_HINT.test(primary) ? primary : `${primary}\n${textOf(settings)}`;
  for (const [re, label] of [[/postgres|postgis|pgsql/, 'postgres'], [/mysql/, 'mysql'], [/mariadb/, 'mariadb'], [/mongo/, 'mongodb'], [/redis/, 'redis'], [/sqlite/, 'sqlite'], [/elasticsearch|opensearch/, 'elasticsearch'], [/rabbitmq/, 'rabbitmq']]) if (re.test(dbText)) add('databases', label);
  for (const [framework, re] of MIGRATIONS) {
    const dirs = {};
    for (const f of files) {
      const m = f.match(re);
      if (m) dirs[m[1]] = (dirs[m[1]] || 0) + 1;
    }
    for (const [dir, count] of Object.entries(dirs)) if (keep(dir, 'migrations folder')) s.migrations.push({ framework, dir, count });
  }
  for (const f of files) {
    if (/(^|\/)(openapi|swagger)[^/]*\.(json|ya?ml)$/i.test(f) || /\.openapi\.(json|ya?ml)$/i.test(f)) addPath('apiSpecs', f, 'API spec');
    if (/^\.github\/workflows\/[^/]+\.ya?ml$/.test(f) || /^(\.gitlab-ci\.yml|bitbucket-pipelines\.yml|Jenkinsfile|azure-pipelines\.yml|\.circleci\/config\.yml)$/.test(f)) addPath('ci', f, 'CI file');
    if (/(^|\/)Dockerfile[^/]*$|(^|\/)Containerfile$/.test(f)) addPath('containers', f, 'container file');
  }
  const graphql = files.filter((f) => /\.(graphql|gql)$/.test(f));
  const example = graphql.find((f) => !unsafePath(f));
  if (graphql.length) add('apiSpecs', `${graphql.length} GraphQL schema file(s)${example ? `, e.g. ${example}` : ''}`);
  composeFiles.forEach((f) => addPath('containers', f, 'container file'));
  if (s.migrations.length > 8) s.migrations = s.migrations.slice(0, 8);
  s.skipped = [...skipped.values()];
  return s;
}

export function formatStack(s) {
  const lines = [];
  if (!s.projects.length) lines.push('stack: no known manifest found (package.json, composer.json, pyproject.toml, go.mod, pom.xml, ...)');
  for (const p of s.projects) {
    const rt = Object.entries(p.runtimes).filter(([, v]) => v).map(([k, v]) => `${k} ${v}`).join(', ');
    lines.push(`project ${p.dir === '.' ? '(root)' : `${p.dir}/`}: ${p.languages.join(', ') || '?'}${p.frameworks.length ? ` · ${p.frameworks.join(', ')}` : ''}${p.packageManagers.length ? ` · ${p.packageManagers.join(', ')}` : ''}${rt ? ` · ${rt}` : ''}${p.monorepo.length ? ` · monorepo (${p.monorepo.join(', ')})` : ''}`);
    if (p.libraries.length) lines.push(`  libraries: ${p.libraries.join(', ')}`);
    lines.push(`  tests: ${p.tests.map((t) => `${t.runner} -> ${t.command}`).join(' | ') || '-'}`);
    if (p.e2e.length) lines.push(`  e2e: ${p.e2e.map((t) => `${t.runner}${t.config ? ` (${t.config})` : ''} -> ${t.command}`).join(' | ')}`);
    lines.push(`  lint: ${p.lint.join(' | ') || '-'} · types: ${p.typecheck.join(' | ') || '-'} · build: ${p.build.join(' | ') || '-'}`);
  }
  if (s.databases.length || s.migrations.length) lines.push(`db: ${s.databases.join(', ') || '-'} · migrations: ${s.migrations.map((m) => `${m.framework} ${m.dir} (${m.count})`).join('; ') || '-'}`);
  if (s.apiSpecs.length) lines.push(`api specs: ${s.apiSpecs.slice(0, 6).join(', ')}`);
  lines.push(`ci: ${s.ci.join(', ') || '-'} · containers: ${s.containers.slice(0, 6).join(', ') || '-'}`);
  for (const k of s.skipped || []) lines.push(`skipped ${k.kind} ${JSON.stringify(k.path)}: ${k.reason}; it is left out of every command`);
  return lines.join('\n');
}

function main(argv) {
  const root = path.resolve(argv.find((a) => !a.startsWith('--')) || '.');
  const stack = detectStack(root);
  console.log(argv.includes('--json') ? JSON.stringify(stack, null, 2) : formatStack(stack));
}

const isMain = () => {
  try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; }
};
if (isMain()) main(process.argv.slice(2));
