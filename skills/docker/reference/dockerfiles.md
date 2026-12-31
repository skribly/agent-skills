# Dockerfiles that work, per stack

Take the one for the stack, put in the project's own versions, commands and port, then run `docker-lint.mjs`. Tags are examples: use the version the project runs, and pin it.

## Contents

- Node.js server
- Python web application
- PHP
- Go or another single binary
- Java
- Static site
- Compose for development and for one server
- .dockerignore

## Node.js server

```dockerfile
FROM node:24.11-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24.11-alpine
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json ./
USER node
EXPOSE 3000
HEALTHCHECK CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "dist/server.js"]
```

Start `node`, not `npm start`: npm does not pass the stop signal on. A native module built on Alpine fails on Debian and the other way round: the same base in both stages.

## Python web application

```dockerfile
FROM python:3.14-slim AS build
RUN pip install --no-cache-dir uv==0.9.5
WORKDIR /app
COPY pyproject.toml uv.lock ./
RUN --mount=type=cache,target=/root/.cache/uv uv sync --frozen --no-dev --no-install-project

FROM python:3.14-slim
ENV PYTHONUNBUFFERED=1 PATH=/app/.venv/bin:$PATH
WORKDIR /app
RUN useradd --system --uid 10001 app
COPY --from=build /app/.venv ./.venv
COPY . .
USER app
EXPOSE 8000
HEALTHCHECK CMD python -c "import urllib.request as u; u.urlopen('http://127.0.0.1:8000/health')"
CMD ["gunicorn", "project.wsgi", "--bind", "0.0.0.0:8000"]
```

The virtual environment works only at the path where it was made. Prefer `slim` to `alpine`: most wheels are built for glibc.

## PHP

```dockerfile
FROM composer:2.8 AS vendor
WORKDIR /app
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-scripts --no-autoloader --prefer-dist
COPY . .
RUN composer dump-autoload --optimize --no-dev

FROM php:8.4-fpm-alpine
RUN docker-php-ext-install pdo_mysql opcache
WORKDIR /var/www/html
COPY --from=vendor --chown=www-data:www-data /app ./
USER www-data
CMD ["php-fpm"]
```

It needs a web server in front that serves the `public` folder. Configuration is cached when the container starts, not when the image is built: at build time the environment is not known.

## Go or another single binary

```dockerfile
FROM golang:1.26-alpine AS build
WORKDIR /src
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN CGO_ENABLED=0 go build -trimpath -ldflags="-s -w" -o /out/app ./cmd/app

FROM gcr.io/distroless/static-debian12:nonroot
COPY --from=build /out/app /app
USER 65532
CMD ["/app"]
```

There is no shell inside: the health check comes from the orchestrator, or is a flag of the program itself.

## Java

```dockerfile
FROM eclipse-temurin:25-jdk AS build
WORKDIR /src
COPY gradlew settings.gradle* build.gradle* ./
COPY gradle ./gradle
RUN ./gradlew dependencies --no-daemon
COPY src ./src
RUN ./gradlew bootJar --no-daemon

FROM eclipse-temurin:25-jre
RUN useradd --system --uid 10001 app
COPY --from=build /src/build/libs/*.jar /app.jar
USER app
CMD ["java", "-XX:MaxRAMPercentage=75", "-jar", "/app.jar"]
```

## Static site

```dockerfile
FROM node:24.11-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM nginxinc/nginx-unprivileged:1.29-alpine
COPY --from=build /app/dist /usr/share/nginx/html
USER 101
EXPOSE 8080
```

A value the build puts into the JavaScript is public and fixed: no secret, and one image per environment, or a small configuration file read at run time.

## Compose for development and for one server

```yaml
services:
  app:
    build: .
    ports: ['127.0.0.1:3000:3000']
    env_file: .env
    depends_on: { db: { condition: service_healthy } }
    restart: unless-stopped
  db:
    image: postgres:17.6-alpine
    environment: { POSTGRES_PASSWORD_FILE: /run/secrets/db }
    secrets: [db]
    volumes: ['db:/var/lib/postgresql/data']
    healthcheck: { test: ['CMD-SHELL', 'pg_isready -U postgres'], interval: 5s, retries: 10 }
volumes: { db: {} }
secrets: { db: { file: ./secrets/db } }
```

The database publishes no port. A published port without an address is open to the network and passes by many host firewalls.

## .dockerignore

Start here, then run `docker-context.mjs` until only what the build reads is left:

```
.git
.env*
node_modules
vendor
dist
coverage
**/*.log
secrets
```

```
$ node scripts/docker-context.mjs
docker-context: 52 file(s), 511.6 kB would be sent (no .dockerignore: everything goes)
   390.6 kB  node_modules/
    87.9 kB  dist/
    30.4 kB  .git/  (42 files)
     1.1 kB  openapi.yaml
      669 B  src/  (3 files)
      615 B  migrations/  (2 files)
high    .env  secret-in-context  one COPY . . puts it in a layer for good: add it to .dockerignore
low  node_modules/  not-needed  390.6 kB the image does not need, or builds itself: add it to .dockerignore
low  dist/  not-needed  87.9 kB the image does not need, or builds itself: add it to .dockerignore
medium  .git/  not-needed  30.4 kB the image does not need, or builds itself: add it to .dockerignore
```
