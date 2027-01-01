# Architecture

This document describes the actors and actions in the Forge SQL ORM system. For product scope and requirements see [REQUIREMENTS.md](REQUIREMENTS.md); for threats see [SECURITY_ASSESSMENT.md](SECURITY_ASSESSMENT.md). Update this file when a feature adds an actor, an interface or a data flow, or when a change breaks one.

## Overview

Forge SQL ORM is a set of npm libraries. They run **inside an Atlassian Forge app** (resolvers, triggers, scheduled triggers) and do not run any server of their own. The project's only runtime services are the ones provided by the Forge platform.

| Package                   | Directory              | Runs where                                                   |
| ------------------------- | ---------------------- | ------------------------------------------------------------ |
| **`forge-sql-orm`**       | `src/`                 | Forge function runtime (inside the app developer's app)      |
| **`forge-sql-orm-extra`** | `forge-sql-orm-extra/` | Forge function runtime; optional; adds global cache and Rovo |
| **`forge-sql-orm-cli`**   | `forge-sql-orm-cli/`   | Developer machine / CI only, never in a Forge app            |

## Actors

| Actor                                      | Type              | Description                                                                                                                                                                   |
| ------------------------------------------ | ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **App developer**                          | Human             | Writes a Forge app that depends on the packages, defines Drizzle schemas and migrations, runs the CLI.                                                                        |
| **End user**                               | Human             | Uses the Forge app (Jira, Confluence, ...). Reaches the ORM only through the app's own resolvers.                                                                             |
| **Forge app code**                         | Software          | The developer's resolvers and triggers. Calls the ORM API. The ORM trusts it, and does not authenticate callers.                                                              |
| **forge-sql-orm (core)**                   | Library           | Drizzle driver, query builder facade, migrations, Level 1 cache, optimistic locking, query analysis, TiDB helpers.                                                            |
| **forge-sql-orm-extra (optional)**         | Library           | Everything in core plus Level 2 cache (Forge KVS), cache invalidation by SQL parsing, Rovo integration with row-level security.                                               |
| **forge-sql-orm-cli**                      | CLI tool          | Reads a MySQL/TiDB schema and generates Drizzle entities and migrations.                                                                                                      |
| **`@forge/sql`**                           | Platform SDK      | Executes SQL against Forge SQL (TiDB) for the installation. Authenticates and isolates tenants. Maintained by Atlassian.                                                      |
| **`@forge/kvs` (extra only)**              | Platform SDK      | Key-value / entity storage used by the Level 2 cache.                                                                                                                         |
| **Forge SQL (TiDB)**                       | Platform service  | Per-installation SQL database. Also provides system tables used for query analysis (slow query log, statement summary).                                                       |
| **Forge KVS (extra only)**                 | Platform service  | Stores cache entries with a TTL. Expired entries are removed asynchronously by the platform.                                                                                  |
| **Forge scheduler (optional), core**       | Platform service  | Invokes scheduled triggers defined in the app's `manifest.yml` for core features: migrations and query analysis. Used only if the app runs them on a schedule.                |
| **Forge scheduler (optional), extra only** | Platform service  | Invokes `clearCacheSchedulerTrigger`, which deletes expired Level 2 cache entries. Used only with `forge-sql-orm-extra`.                                                      |
| **Web triggers (development only)**        | Platform service  | Expose the development helpers `fetchSchemaWebTrigger`, `dropSchemaMigrations`, `dropTableSchemaMigrations`. The ORM refuses to run them outside `DEVELOPMENT` and `STAGING`. |
| **Rovo agent (extra only)**                | Platform service  | Calls Rovo actions that the extra package creates, to query data under row-level-security settings.                                                                           |
| **Maintainer**                             | Human             | Develops, reviews and releases the packages (see [GOVERNANCE.md](GOVERNANCE.md)).                                                                                             |
| **GitHub Actions (CI / release)**          | Software          | Builds, tests, scans and publishes. The release workflow signs assets and publishes to npm with provenance.                                                                   |
| **npm registry / GitHub Packages**         | External service  | Distribution channels for the packages.                                                                                                                                       |
| **Automated review tools**                 | External services | CodeRabbit, Codacy, SonarCloud, Qlty, Snyk, DeepScan, REUSE. Review every pull request.                                                                                       |

## Runtime data flow

![Runtime data flow](img/umlArchitectureRuntime.png)

_Source: [uml/umlArchitectureRuntime.puml](uml/umlArchitectureRuntime.puml) (PlantUML)._

### Actions

1. **Query (read).** App code calls the ORM. The driver sends parameterized SQL to `@forge/sql`, with a driver-side timeout (default 10 seconds, configurable with `queryTimeoutMs`). If caching is enabled, the result is looked up first in the Level 1 cache (memory, one invocation) and, with the extra package, in the Level 2 cache (Forge KVS, keyed by a hash of the SQL and parameters, with a TTL).
2. **Modify (insert, update, delete).** The driver executes the statement. Ordinary `update()` returns the plain Drizzle builder and performs no version check. Optimistic locking applies only to the versioned methods of `modifyWithVersioning()` (and `modifyWithVersioningAndEvictCache()`), for example `updateById`, which check the version column and increment it. Eviction happens only for modifications made with the eviction methods (`insertAndEvictCache`, `updateAndEvictCache`, `deleteAndEvictCache`) or inside a cache context (`*WithCacheContext`, which evicts once at the end of the context). They evict the entries of the affected tables from the local cache context and, with the extra package, from the Level 2 cache (the affected tables are found by parsing the SQL). Plain `insert()`, `update()` and `delete()` outside a cache context do **not** clear the global cache, so a later cacheable read can return the earlier value until its TTL expires.
3. **Migrations.** `applySchemaMigrations` runs the app's migration list through `@forge/sql`'s migration runner from an app function (for example a scheduled trigger), and records the history in the database.
4. **Query analysis.** Helpers read TiDB system tables (slow query log, statement summary) and run `EXPLAIN` to log performance data, optionally from a scheduled trigger (the scheduler is optional).
5. **Scheduled cache cleanup (optional, extra only).** `clearCacheSchedulerTrigger`, run by the optional Forge scheduler, deletes expired entries from Forge KVS.
6. **Rovo.** The extra package creates Rovo actions that run read-only queries restricted by row-level-security settings configured by the app developer.
7. **Development web triggers (development only).** `fetchSchemaWebTrigger`, `dropSchemaMigrations`, `dropTableSchemaMigrations` read or drop schema objects. They run only when the Forge environment type is `DEVELOPMENT` or `STAGING` and return HTTP 500 otherwise.

### Timeouts, retries and write outcome

- Forge SQL enforces its own per-query limits (SELECT 5 s, INSERT/UPDATE/DELETE 10 s, DDL 20 s; see [REQUIREMENTS.md §5.1](REQUIREMENTS.md#51-forge-sql-limits-per-installation)). On top of that, the driver stops waiting after `queryTimeoutMs` (default 10 s) and fails the call with a timeout error.
- `queryTimeoutMs: 0` disables the driver timeout. Values above `2147483647` ms (the largest delay a timer supports) are capped to it. A query that completes normally returns its result as usual; one that stays pending is no longer cut off by the library, so it ends only when Atlassian Forge SQL closes the connection, or otherwise runs until the resolver timeout or another platform timeout fires.
- The error raised by the driver timeout carries no Forge SQL error code, so it does not trigger the automatic timeout/OOM plan analysis, which reacts only to `SQL_QUERY_TIMEOUT` and the out-of-memory errno reported by Forge SQL.
- The driver timeout only stops **waiting**; it does not cancel the call to `@forge/sql`. A write that timed out may still be applied, so its outcome is **unknown**. Each query runs on its own (there is no transaction spanning several calls), and a timeout is not evidence that the write did not happen.
- The library **never retries** a query. Whether to retry after a timeout, and how to reconcile the result (check the database state, or use an idempotent write), is the responsibility of the application. What happens to the data when the platform or the connection fails is a Forge SQL platform behavior outside the library's control.
- Optimistic locking (`modifyWithVersioning()`) can make a repeated versioned update fail with a conflict instead of applying twice, but only if the caller passes the version it originally read. When an `updateById` entity omits the version field, the method reads the current version on each call, so a retry after a timed-out update that was applied simply updates the row again. Keep the original version and supply it on retry to use it as a guard. Plain `insert()`, `update()`, `delete()` and raw SQL have no such protection.

## Development-time and supply-chain flow

![Development-time and supply-chain flow](img/umlArchitectureSupplyChain.png)

_Source: [uml/umlArchitectureSupplyChain.puml](uml/umlArchitectureSupplyChain.puml) (PlantUML)._

1. **Contribute.** A contributor opens a pull request. Required status checks and the automated review pipeline run; every comment must be resolved by the maintainer before merging (see [CONTRIBUTING.md](CONTRIBUTING.md)).
2. **Release.** The maintainer starts the release workflow manually. It builds the three packages, creates SBOMs, publishes to npm with provenance, and attaches tarballs, SBOMs, `SHA256SUMS.txt` and Sigstore bundles to the GitHub Release (see [RELEASING.md](RELEASING.md)).
3. **CLI.** The app developer runs `forge-sql-orm-cli` locally against a development database. Connection settings come from options or a `.env` file in the working directory.

## Trust boundaries

| Boundary                                          | Notes                                                                                                                                           |
| ------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| App code ⇄ ORM                                    | The ORM trusts the app. Parameterized APIs are safe with untrusted values; raw SQL APIs are the app developer's responsibility.                 |
| ORM ⇄ Forge platform (`@forge/sql`, `@forge/kvs`) | Tenant isolation, authentication and authorization of storage belong to the platform.                                                           |
| End user ⇄ app                                    | Authentication of users and access control belong to the Forge app and platform, not to the ORM (Rovo RLS is an exception, see the assessment). |
| Developer machine ⇄ CLI                           | The CLI trusts the local environment and the database it is pointed at.                                                                         |
| Contributors ⇄ repository / CI                    | Pull requests from forks run without secrets; releases are started only by the maintainer.                                                      |
| Project ⇄ npm / GitHub Releases                   | Consumers verify integrity with npm provenance, SHA-256 checksums and Sigstore signatures.                                                      |
