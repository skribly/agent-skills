# Laravel: rules

Generated from `rules/laravel/` by `agent-skills manifest --write`; change the rule files, not this one.

- **laravel/bootstrap-app** (high, 11+): A new Laravel 11 application sets middleware, exceptions and routing in `bootstrap/app.php`. Fix: Use `->withMiddleware()`, `->withExceptions()` and `->withRouting()` in `bootstrap/app.php`; an app upgraded from 10 may keep its Kernel, so read the files first. [source](https://laravel.com/docs/11.x/structure)
- **laravel/image-rule-svg** (medium, 12+): Laravel 12 code does not count on the `image` rule accepting SVG; an upload that must take SVG says so explicitly. Fix: Use `image:allow_svg` or `File::image(allowSvg: true)` only where SVG is needed, and serve those files so their scripts cannot run (sanitised, or with a strict content type and CSP). [source](https://laravel.com/docs/12.x/upgrade)
- **laravel/install-api** (medium, 11+): An API in Laravel 11 is added with `php artisan install:api`, not a hand-made `routes/api.php`. Fix: Run `php artisan install:api` (and `install:broadcasting` for channels). [source](https://laravel.com/docs/11.x/upgrade)
- **laravel/providers-file** (medium, 11+): Laravel 11 lists extra service providers in `bootstrap/providers.php`, not `config/app.php`. Fix: Add the class to the array in `bootstrap/providers.php`. [source](https://laravel.com/docs/11.x/structure)
- **laravel/schedule-in-routes** (medium, 11+): Laravel 11 schedules live in `routes/console.php`. Fix: Use the `Schedule` facade in `routes/console.php`. [source](https://laravel.com/docs/11.x/upgrade)
- **laravel/uuid-version** (medium, 12+): Laravel 12 models use `HasUuids` for ordered UUIDv7 keys and `HasVersion4Uuids` to keep version 4, never the removed `HasVersion7Uuids`. Fix: Replace `HasVersion7Uuids` with `HasUuids`; where keys must stay version 4, import `HasVersion4Uuids` instead. [source](https://laravel.com/docs/12.x/upgrade)
- **laravel/casts-method** (low, 11+): New Laravel 11 models declare casts in a `casts()` method, one style per model. Fix: Write `protected function casts(): array` in new models and keep one style per model. [source](https://laravel.com/docs/11.x/upgrade)
