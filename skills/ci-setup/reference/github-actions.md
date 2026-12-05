# GitHub Actions templates

Common header for every workflow:

```yaml
name: CI
on:
  pull_request:
  push:
    branches: [main]
  workflow_dispatch:
permissions:
  contents: read
concurrency:
  group: ${{ github.workflow }}-${{ github.ref }}
  cancel-in-progress: true
```

## Node (npm / pnpm)

```yaml
jobs:
  verify:
    runs-on: ubuntu-latest
    timeout-minutes: 15
    steps:
      - uses: actions/checkout@v4
      # pnpm: add `- uses: pnpm/action-setup@v4` before setup-node and use cache: pnpm
      - uses: actions/setup-node@v4
        with:
          node-version-file: .nvmrc   # or node-version: 22
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck --if-present
      - run: npm test
      - run: npm run build --if-present
```

## Python (pip / Poetry / uv) with Postgres

```yaml
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    services:
      postgres:
        image: postgres:17
        env:
          POSTGRES_USER: app
          POSTGRES_PASSWORD: app
          POSTGRES_DB: app_test
        ports: ['5432:5432']
        options: >-
          --health-cmd "pg_isready -U app" --health-interval 5s --health-timeout 5s --health-retries 10
    env:
      DATABASE_URL: postgres://app:app@localhost:5432/app_test
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-python@v5
        with:
          python-version-file: .python-version   # or python-version: '3.12'
          cache: pip                              # poetry: install poetry first (pipx install poetry), cache: poetry
      - run: pip install -r requirements.txt -r requirements-dev.txt
      - run: ruff check .
      - run: pytest -q --cov --cov-report=xml
```
uv: `- uses: astral-sh/setup-uv@v6` with `enable-cache: true`, then `uv sync --frozen` and `uv run pytest`.

## PHP / Laravel with MySQL

```yaml
jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 20
    services:
      mysql:
        image: mysql:8.4
        env:
          MYSQL_DATABASE: testing
          MYSQL_ROOT_PASSWORD: root
        ports: ['3306:3306']
        options: --health-cmd "mysqladmin ping -proot" --health-interval 5s --health-retries 10
    env:
      DB_CONNECTION: mysql
      DB_HOST: 127.0.0.1
      DB_DATABASE: testing
      DB_USERNAME: root
      DB_PASSWORD: root
    steps:
      - uses: actions/checkout@v4
      - uses: shivammathur/setup-php@v2   # pin to a SHA in security-sensitive repos
        with:
          php-version: '8.3'
          coverage: none
      - uses: actions/cache@v4
        with:
          path: vendor
          key: composer-${{ hashFiles('composer.lock') }}
      - run: composer install --no-interaction --prefer-dist --no-progress
      - run: cp .env.example .env && php artisan key:generate
      - run: vendor/bin/pint --test
      - run: php artisan test
```

## Go

```yaml
      - uses: actions/setup-go@v5
        with:
          go-version-file: go.mod
      - run: go vet ./...
      - run: go test -race ./...
```

## Java / Kotlin (Gradle or Maven)

```yaml
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '21'
          cache: gradle            # or maven
      - run: ./gradlew build       # or ./mvnw -B verify
```

## Docker image build (no push on PRs)

```yaml
      - uses: docker/setup-buildx-action@v3
      - uses: docker/build-push-action@v6
        with:
          context: .
          push: ${{ github.event_name == 'push' && github.ref == 'refs/heads/main' }}
          tags: ghcr.io/${{ github.repository }}:${{ github.sha }}
          cache-from: type=gha
          cache-to: type=gha,mode=max
```
Pushing to GHCR needs `permissions: packages: write` on that job and `docker/login-action` with `secrets.GITHUB_TOKEN`.

## Safe handling of untrusted input

```yaml
      - name: Check PR title
        env:
          TITLE: ${{ github.event.pull_request.title }}   # via env, never inline in run:
        run: echo "$TITLE" | grep -Eq '^(feat|fix|docs|chore)'
```
