# Backend test recipes by stack

## Django / DRF (pytest-django or Django TestCase)

- Database: tests use `test_<name>` automatically. pytest: `@pytest.mark.django_db` (transaction rolled back per test); `django_db_setup` fixture for shared data; `--reuse-db` to speed up.
- Data: `factory_boy` (`UserFactory.create()`), or `model_bakery.baker.make(Model)`. Keep fields minimal.
- API: `from rest_framework.test import APIClient`; `client.force_authenticate(user=user)`; assert `status_code` and the JSON shape, not every field.
- Permissions: one test per role (anonymous 401/403, wrong owner 403/404, owner 200).
- Queries: `django_assert_num_queries(n)` (pytest) or `self.assertNumQueries(n)` to lock N+1 fixes.
- HTTP mocks: `responses` (requests) or `respx` (httpx); time: `freezegun` or `time-machine`; Celery: `CELERY_TASK_ALWAYS_EAGER=True` in test settings or call the task function directly.
- Run one test: `pytest path/test_x.py::TestX::test_y -q`; Django runner: `python manage.py test app.tests.test_x`.

## Laravel (PHPUnit or Pest)

- Database: `use RefreshDatabase;` (migrates once, wraps each test in a transaction); `.env.testing` or `phpunit.xml` `<env name="DB_DATABASE" value="testing"/>`; SQLite in memory only if the app does not use MySQL/Postgres-specific SQL.
- Data: model factories `User::factory()->create()`, states for variants.
- HTTP: `$this->actingAs($user)->postJson('/api/orders', [...])->assertCreated()->assertJsonPath('data.id', ...)`; validation: `->assertUnprocessable()->assertJsonValidationErrors(['email'])`.
- Fakes: `Http::fake([...])` + `Http::assertSent`, `Mail::fake()`, `Queue::fake()`, `Event::fake()`, `Storage::fake('s3')`, `Carbon::setTestNow()`.
- Pest: `it('...', function () { ... })`, datasets for case tables; `--dirty` runs tests for uncommitted changes.
- Run one: `php artisan test --filter=OrderTest` or `vendor/bin/pest tests/Feature/OrderTest.php`.

## Node (Vitest or Jest + supertest)

- App under test: export the app (`app` from Express/Fastify/Nest) without calling `listen()`; `request(app).post('/orders').send(body).expect(201)`.
- Database: a dedicated test DB (Docker service or Testcontainers); run migrations once in global setup; truncate or wrap each test in a transaction; Prisma: `prisma migrate reset --force --skip-seed` against the test URL.
- Mocks: `msw` (fetch/axios at the network layer) or `nock`; `vi.useFakeTimers()` / `jest.useFakeTimers()`; `vi.mock('./mailer')`.
- Only related tests: `vitest related <files> --run`, `vitest --changed origin/main`, `jest --findRelatedTests <files>`, `jest --changedSince=origin/main`.

## Go

- Table-driven tests with `t.Run(name, ...)`; `httptest.NewRecorder()` / `httptest.NewServer()` for handlers and fake upstreams.
- Database: Testcontainers or a test schema; wrap each test in a transaction and roll back; `t.Cleanup`.
- Interfaces at the boundary so external services can be faked; `-race` in CI.
- Run: `go test ./internal/orders/... -run TestCreate -count=1`; coverage `-coverprofile=c.out`.

## Java / Kotlin (Spring Boot, Gradle or Maven)

- Slices: `@WebMvcTest` (controller + `MockMvc`), `@DataJpaTest` (repository, rolled back), `@SpringBootTest` only for full flows.
- Database: Testcontainers (`@Testcontainers`, `@ServiceConnection`) instead of H2 when SQL dialect matters; `@Transactional` on tests for rollback.
- Mocks: `@MockBean` / `@MockitoBean`, WireMock for external HTTP.
- Run one: `./gradlew test --tests '*OrderServiceTest'` or `./mvnw -Dtest=OrderServiceTest test`; coverage with JaCoCo (`jacocoTestReport`, XML convertible to Cobertura).
