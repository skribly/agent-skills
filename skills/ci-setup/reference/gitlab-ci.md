# GitLab CI templates

```yaml
workflow:
  rules:
    - if: $CI_PIPELINE_SOURCE == "merge_request_event"
    - if: $CI_COMMIT_BRANCH == $CI_DEFAULT_BRANCH

stages: [verify, test, build]

default:
  interruptible: true
  timeout: 20m
```

## Node

```yaml
.node:
  image: node:22-alpine
  cache:
    key:
      files: [package-lock.json]
    paths: [.npm/]
  before_script:
    - npm ci --cache .npm --prefer-offline

lint:
  extends: .node
  stage: verify
  script:
    - npm run lint
    - npm run typecheck --if-present

test:
  extends: .node
  stage: test
  script:
    - npm test
```

## Python with Postgres

```yaml
test:
  image: python:3.12-slim
  stage: test
  services:
    - name: postgres:17
      alias: postgres
  variables:
    POSTGRES_DB: app_test
    POSTGRES_USER: app
    POSTGRES_PASSWORD: app
    DATABASE_URL: postgres://app:app@postgres:5432/app_test
    PIP_CACHE_DIR: $CI_PROJECT_DIR/.pip-cache
  cache:
    key:
      files: [requirements.txt]
    paths: [.pip-cache/]
  script:
    - pip install -r requirements.txt -r requirements-dev.txt
    - ruff check .
    - pytest -q --junitxml=report.xml
  artifacts:
    when: always
    reports:
      junit: report.xml
```

## PHP / Laravel with MySQL

```yaml
test:
  image: php:8.3-cli
  stage: test
  services:
    - name: mysql:8.4
      alias: mysql
  variables:
    MYSQL_DATABASE: testing
    MYSQL_ROOT_PASSWORD: root
    DB_HOST: mysql
    DB_DATABASE: testing
    DB_USERNAME: root
    DB_PASSWORD: root
  cache:
    key:
      files: [composer.lock]
    paths: [vendor/]
  before_script:
    - apt-get update && apt-get install -y --no-install-recommends git unzip && rm -rf /var/lib/apt/lists/*
    - docker-php-ext-install pdo_mysql
    - curl -sS https://getcomposer.org/installer -o composer-setup.php && php composer-setup.php --install-dir=/usr/local/bin --filename=composer
    - composer install --no-interaction --prefer-dist
    - cp .env.example .env && php artisan key:generate
  script:
    - php artisan test
```

## Secrets

Masked and protected CI/CD variables only (Settings > CI/CD > Variables), never in `.gitlab-ci.yml`; protected
variables are not exposed to merge requests from forks. Use `id_tokens` (OIDC) for cloud deploys where possible.
