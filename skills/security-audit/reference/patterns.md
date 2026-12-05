# Dangerous patterns: what to grep

Use `rg -n` (or `git grep -nE`) with these as starting points, then read each hit in context. A hit is a finding only
when untrusted input can reach it.

## Injection

| Kind | Pattern hints |
|---|---|
| SQL (any) | string concatenation or interpolation into queries: `query\(.*\+`, `` `SELECT .*\$\{ ``, `f"SELECT`, `"SELECT .*" \.` |
| SQL (PHP) | `->query\(\$`, `DB::raw\(`, `whereRaw\(`, `mysqli_query\(.*\$_` |
| SQL (Python) | `cursor.execute\(f"`, `.execute\(.*%` with `%` formatting, `.raw\(` |
| ORM raw | `\$queryRawUnsafe`, `sequelize.query\(`, `knex.raw\(` with interpolation |
| Command | `exec\(`, `execSync\(`, `spawn\(.*shell: ?true`, `child_process`, `os.system\(`, `subprocess.*shell=True`, `shell_exec\(`, `system\(`, `passthru\(`, backticks in PHP/Ruby |
| Code eval | `eval\(`, `new Function\(`, `vm.runIn`, `setTimeout\(["'\`]`, `assert\(\$` (PHP) |
| Template | `render_template_string\(`, `Twig.*createTemplate\(`, user input as template source |
| LDAP/XPath/NoSQL | `\$where`, `\$regex` from request, `find\(req.body` |

## Output encoding (XSS)

`innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `dangerouslySetInnerHTML`, `v-html`, `\{\{\{`, `\|safe`, `\|raw`, `\{!! .* !!\}`, `mark_safe\(`, `Html::raw`, `echo \$_(GET|POST|REQUEST)`, `href=\{.*\}` with user URLs (`javascript:`).

## Unsafe deserialization

`pickle.loads?\(`, `yaml.load\(` without `SafeLoader`, `unserialize\(`, `ObjectInputStream`, `BinaryFormatter`, `Marshal.load`, `node-serialize`, `JSON.parse` of data later used as class names or prototypes (`__proto__`, `constructor.prototype`).

## Files and URLs

| Kind | Pattern hints |
|---|---|
| Path traversal | `path.join\(.*req\.`, `readFile\(.*req\.`, `open\(.*request\.`, `file_get_contents\(\$_`, `include\(\$`, `sendFile\(` with user path |
| SSRF | `fetch\(req\.`, `axios.get\(.*req\.`, `requests.get\(.*request\.`, `file_get_contents\(\$url`, `curl_init\(\$` |
| Open redirect | `redirect\(req\.query`, `res.redirect\(.*req\.`, `header\("Location: ".*\$_` |
| Upload | missing type/size checks, original filename used as path, uploads served from an executable dir |

## Authentication and authorization

- New routes, controllers, resolvers or server actions without the auth middleware or policy used by neighbours.
- Object access by id without an ownership check (IDOR): `findById\(req.params.id\)` followed by return.
- Mass assignment: `Model.create\(req.body\)`, `\$fillable = \['\*'\]`, `fill\(\$request->all\(\)\)`.
- JWT: `algorithms` not pinned, `verify` skipped (`decode` used instead), secrets hard-coded.

## Crypto and randomness

`md5\(`, `sha1\(` for passwords, `Math.random\(\)` or `rand\(` for tokens, `createCipher\(` (no IV), ECB mode, `verify=False`, `rejectUnauthorized: false`, `NODE_TLS_REJECT_UNAUTHORIZED`.

## Configuration

`APP_DEBUG=true`, `DEBUG = True`, `display_errors`, `Access-Control-Allow-Origin: \*` with credentials, cookies without `HttpOnly`/`Secure`/`SameSite`, missing CSP on apps rendering user content, permissive `chmod 777`, secrets in Dockerfiles or CI YAML (`ENV .*KEY=`).

## Regular expressions (ReDoS)

Nested quantifiers on user input: `(a+)+`, `(.*)*`, `(\w+\s?)*`.
