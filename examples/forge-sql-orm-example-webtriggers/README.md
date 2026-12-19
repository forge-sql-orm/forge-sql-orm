# Forge SQL ORM web triggers check

A minimal Forge app (UI Kit global page, one SQL migration) for manually verifying the
**environment guard** of the `forge-sql-orm` development web triggers:

| Web trigger        | Function                     | Package               | Guarded                      |
| ------------------ | ---------------------------- | --------------------- | ---------------------------- |
| `apply-migrations` | `applySchemaMigrations`      | `forge-sql-orm`       | no, works everywhere         |
| `slow-query`       | `slowQuerySchedulerTrigger`  | `forge-sql-orm`       | no, works everywhere         |
| `clear-cache`      | `clearCacheSchedulerTrigger` | `forge-sql-orm-extra` | no, works everywhere         |
| `drop-migrations`  | `dropSchemaMigrations`       | `forge-sql-orm`       | yes, `DEVELOPMENT`/`STAGING` |
| `drop-tables`      | `dropTableSchemaMigrations`  | `forge-sql-orm`       | yes, `DEVELOPMENT`/`STAGING` |

`fetchSchemaWebTrigger` is not a web trigger in this app. It returns the SQL schema in the response
body, which a static web trigger cannot do (the body is fixed in `manifest.yml`), so it is called
from a resolver and the result is shown on the page (guarded the same way: `DEVELOPMENT`/`STAGING`
only, HTTP 500 with the guard message elsewhere).

The scheduler-style triggers (`slow-query`, `clear-cache`) are meant to run in
production, so they are intentionally not guarded; they are included to show the difference.

Guarded triggers run only when the Forge environment type is `DEVELOPMENT` or `STAGING`
(custom environments are `DEVELOPMENT`). In `PRODUCTION`, in any unknown environment, or without an
app context they return HTTP 500 and do nothing.

See also the [Runs on Atlassian section](../../README.md#web-triggers-and-runs-on-atlassian) of the main README.

All web triggers are **static** (`response.type: static`, `urlFormat: v2`): the HTTP response is
declared in `manifest.yml` (`ok` is `200 {"status": "ok"}`, `error` is `500 {"status": "error"}`)
and the function only selects one by returning `{ outputKey }`. `src/index.ts` maps the status code
of each library trigger to an output key. Because the body is fixed, the reason for an error
(for example `... is allowed only in DEVELOPMENT and STAGING environments (current: PRODUCTION)`)
is not in the HTTP response; read it in the Forge logs (`forge logs -e <environment>`).

The page shows the current environment, the URL of each trigger (`webTrigger.getUrl`) and the expected
result for the current environment. Each button tries to open the URL in a new browser tab. The
manifest declares no external permissions on purpose (they could affect Runs on Atlassian
eligibility), so the platform may block opening the link; then copy the URL from the table into a
new tab.

> **Do not rely on the guard in production.** The environment guard is a safety net, not a security
> boundary. The `drop-migrations` and `drop-tables` triggers delete your data, so declare them in the
> manifest of **development builds only** and never ship them in an app that is deployed to
> `production`. This example keeps them in one manifest only because its purpose is to demonstrate the
> guard: use a throw-away app installation and never point it at a database you care about.

## Setup

```bash
npm install
forge register          # only for your own fork: replace the app id in manifest.yml
forge deploy -e development && forge install -e development
```

## Verify every environment

Repeat for each environment, open the global page and press the buttons:

```bash
forge deploy -e staging     && forge install -e staging
forge deploy -e production  && forge install -e production
forge deploy -e my-custom   && forge install -e my-custom   # custom environments report DEVELOPMENT
```

Expected result of the guarded triggers: HTTP 200 in `DEVELOPMENT`, `STAGING` and custom
environments, HTTP 500 `{"status": "error"}` in `PRODUCTION`, with the guard message
(`... is allowed only in DEVELOPMENT and STAGING environments (current: PRODUCTION)`) in the logs.

## Layout

- `src/index.ts`: handlers for the resolver and all web triggers (`clear-cache` needs the `cache` storage entity and the `storage:app` scope from `manifest.yml`)
- `src/resolvers`: `getWebTriggers` returns the current environment and the trigger URLs
- `src/frontend`: UI Kit page with the trigger URLs and the buttons (`router.open`)
- `src/migration`, `src/entities`: four tables: `users` (`AUTO_RANDOM` primary key), `documents` (UUID key stored with `uuid_to_bin(uuid())`), `tickets` (`AUTO_INCREMENT`) and `settings` (`DEFAULT CURRENT_TIMESTAMP`, `ON UPDATE` and a `bit(1) DEFAULT b'1'`), so there is something to fetch and drop
