# API testing tools: commands and examples

## Schemathesis (OpenAPI / GraphQL, property-based)

```bash
pipx run schemathesis run openapi.yaml --url http://localhost:8000 --checks all \
  -H "Authorization: Bearer $TOKEN" --max-examples 30 --include-path-regex '^/orders'
# GraphQL
pipx run schemathesis run http://localhost:4000/graphql --checks all
```
Finds server errors (5xx), responses violating the schema, wrong status codes, and missing auth checks. Narrow with
`--include-path-regex` / `--include-method` to the changed endpoints; keep failing examples as regression tests.

## Dredd (spec as executable contract)

```bash
npx dredd openapi.yaml http://localhost:3000 --hookfiles=./dredd-hooks.js
```
Hooks set auth headers and create fixtures before transactions; skip non-idempotent operations with `transaction.skip = true`.

## Hurl (plain-text HTTP scenarios)

```hurl
POST {{base}}/api/login
{ "email": "test@example.com", "password": "{{password}}" }
HTTP 200
[Captures]
token: jsonpath "$.token"

GET {{base}}/api/orders?page=1
Authorization: Bearer {{token}}
HTTP 200
[Asserts]
jsonpath "$.data" count <= 20
header "Content-Type" contains "application/json"

GET {{base}}/api/orders
HTTP 401
```
Run: `hurl --test --variable base=http://localhost:8000 --variables-file test.env tests/api/*.hurl`.

## Postman + newman

```bash
npx newman run postman/collection.json -e postman/local.env.json --reporters cli,json \
  --reporter-json-export newman.json --bail
```
Keep secrets in the environment file outside git; assertions in the collection's test scripts (`pm.expect(...)`).

## Framework clients (examples)

- DRF: `APIClient().get('/api/orders/', HTTP_AUTHORIZATION=f'Bearer {token}')`, `force_authenticate`.
- Laravel: `$this->getJson('/api/orders')->assertOk()->assertJsonStructure(['data' => [['id', 'total']]])`.
- Node: `await request(app).get('/api/orders').set('Authorization', `Bearer ${token}`).expect(200)`.
- Validate a response against the spec in unit tests: `openapi-response-validator`, `jest-openapi` (Node), `openapi-core` (Python), `spectator` (Laravel).

## Auth flows worth a test

Login success and failure (no user enumeration in messages), token refresh, expired and revoked tokens, logout invalidation,
role matrix per endpoint, CORS preflight for browser clients, CSRF for cookie sessions.

## Error case matrix

| Case | Expect |
|---|---|
| missing or invalid JSON | 400 with a clear message, never 500 |
| missing required field | 422/400 naming the field |
| unknown id | 404 (not 500) |
| other user's id | 403 or 404 (no data leak) |
| duplicate unique value | 409 or 422 |
| too large page size | clamped or 400 |
| method not allowed | 405 |

## GraphQL extras

Query depth or complexity limits, introspection disabled in production if required, N+1 in resolvers (DataLoader),
breaking schema changes (`graphql-inspector diff old.graphql new.graphql`).
