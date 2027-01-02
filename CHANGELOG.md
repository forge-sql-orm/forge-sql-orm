# Changelog

All notable changes to this project are documented in this file.
The entries are generated from the corresponding GitHub Releases and
preserved verbatim. The project follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

> See also: [GitHub Releases](https://github.com/forge-sql-orm/forge-sql-orm/releases).

## [2.3.1] - NEXT_RELEASE

🔧 Changes

- `topSlowestStatementLastHourTrigger` (deprecated since 2.1.15) no longer queries the database. It now only logs a warning and returns HTTP 200. Use `executeWithMetadata` in your resolvers instead.
- `slowQuerySchedulerTrigger` is not affected and works as before.

📦 Dependency Updates

Updated npm dependencies to their latest versions to improve compatibility, security, and overall maintenance stability.

## [2.3.0] - 01.01.2027

🔒 Security

- Development-only web triggers (`fetchSchemaWebTrigger`, `dropSchemaMigrations`, `dropTableSchemaMigrations`) now work only in `DEVELOPMENT` and `STAGING`. In any other environment they return HTTP 500.
- The scheduled dependency autoupdate (`autoupdate.sh`) now installs with `npm i --ignore-scripts`, so install scripts of newly published dependencies do not run in that job. No change to the published packages.

⚠️ Deprecated

- `forgeSQL.fetch()` (`executeQueryOnlyOne`, `executeRawSQL`, `executeRawUpdateSQL`) is deprecated: it calls `@forge/sql` directly and bypasses the driver's observability. Use the new `forgeSQL.executeQueryOnlyOne(query)` and `forgeSQL.execute(sql\`...\`)` instead.

✨ New features

- New option `queryTimeoutMs` (default `10000`): how long the driver waits for a Forge SQL query before failing it. `0` disables the driver timeout: a query that completes normally returns as usual, while one that stays pending ends only when Atlassian Forge SQL closes the connection or a platform timeout fires. A timeout does not cancel the running query, so a timed-out write may still be applied, and the library never retries queries.
- New `forgeSQL.executeQueryOnlyOne(query)`: returns the only row of a select (or `undefined`) and throws if more than one row is returned.

🐛 Bug fixes

- `execute()` (and `executeCacheable()` in **forge-sql-orm-extra**) now caches only read-only queries (`SELECT`, or `WITH` without `INSERT`/`UPDATE`/`DELETE`). Before, inside `executeWithLocalContext()` a repeated write such as `UPDATE counters SET n = n + 1` was served from the local cache and ran only once. Writes, DDL and other statements always run against the database and clear the local cache, so a read that follows a finished raw write is not served from a stale entry. This is best effort: a write that timed out on the driver side may still be applied later, and a read that was already in flight can cache its result after the clear, so a stale entry can survive until the invocation ends. `executeCacheable()` (global cache) accepts only read-only queries and throws for anything else.
- The query plan printer (`executeWithMetadata` with `showSlowestPlans`) no longer runs `EXPLAIN ANALYZE` for `INSERT`, `UPDATE` and `DELETE`. `EXPLAIN ANALYZE` executes the statement, so a captured write could be applied a second time. For such statements it prints a plain `EXPLAIN` plan, which does not execute them. `analyze().explainAnalyze()` and `explainAnalyzeRaw()` now throw for statements that are not read-only (`SELECT`, or `WITH` without `INSERT`/`UPDATE`/`DELETE`); use `explain()` / `explainRaw()` for those.

🔧 Changes

- `fetchSchemaWebTrigger` no longer uses `SHOW CREATE TABLE` (rejected by Forge SQL). It builds `CREATE TABLE` from `INFORMATION_SCHEMA` instead. Table options and column collation are not included, and expression indexes are skipped.
- Release workflow: `npm publish --provenance` now runs as its own step. No change to the published package.

📚 Documentation

- New [`GOVERNANCE.md`](GOVERNANCE.md) (project members, roles and responsibilities), [`ARCHITECTURE.md`](ARCHITECTURE.md) (actors and data flows) and [`SECURITY_ASSESSMENT.md`](SECURITY_ASSESSMENT.md) (threat analysis).
- `SECURITY.md` now states response times (acknowledgement within 7 days, fix or status update within 30 days) and where confirmed vulnerabilities are published.
- `CONTRIBUTING.md` now describes the DCO certification for contributions and how dependencies are selected, obtained and tracked. The pull request template has a DCO checkbox.

🧹 Examples

- New example [`forge-sql-orm-example-webtriggers`](examples/forge-sql-orm-example-webtriggers): static web triggers (Runs on Atlassian) with a page that shows each trigger and its expected result.
- CI now checks Runs on Atlassian eligibility for every example (`examples/check-forge-eligibility.sh`).
- `forge-sql-orm-example-ai` and `forge-sql-orm-example-backend-ai` no longer keep AI models and ONNX runtime files in git. Run `npm run models:download` to get them (see the example READMEs).
- Renamed example frontends' `vite.config.ts` to `vite.config.mts`, because the configs use ESM syntax.

📦 Dependency Updates

Updated npm dependencies to their latest versions to improve compatibility, security, and overall maintenance stability.

## [2.2.9] - 17.12.2026

🔒 Security

- Reworked `SECURITY.md`:
  - **Scope** is now explicit. Out of scope: vulnerabilities in third-party dependencies (such as `drizzle-orm` and `@forge/sql`; report them to their maintainers), misuse of raw / trusted-input APIs with untrusted input (`executeRawSQL`, `sql.raw`, documented trusted SQL fragments), Forge KVS platform behavior (expired cache entries are not evicted immediately: every cache read checks expiry, real eviction follows the Forge KVS documentation), and the demo applications in `examples/`. Bugs in the library's own handling of parameterized values remain in scope.
  - **Reporting:** GitHub private vulnerability reporting is now the preferred channel (email remains available), and the report guidance asks for a proof of concept and a suggested fix, which are strongly appreciated and speed up the resolution.
  - **Pledge:** the 48-hour acknowledgement is a best-effort target, since the project has a single maintainer, and reporters of confirmed vulnerabilities are credited (with their consent) in release notes, the CHANGELOG and the GitHub Security Advisory.

🔧 Changes

- `@forge/events` is now an optional **peer** dependency (`peerDependenciesMeta.optional`) instead of an `optionalDependency`, and it is loaded lazily (`import("@forge/events")`) only when `asyncQueueName` is used. Previously it was installed with the package but imported at module load, so it behaved as a regular dependency. Projects that use async query-degradation analysis (`asyncQueueName`, `printDegradationQueriesConsumer`) must now install `@forge/events` themselves (`npm install @forge/events -S`); if it cannot be loaded, the analysis falls back to synchronous execution with a warning. Other users no longer get it installed.
- Removed the unused `ts-node` dev dependency (with its `tsconfig.json` section), the dead `generate:models` script (its `scripts/generate-models.ts` no longer exists) and the obsolete husky v4 `husky.hooks` block in `package.json` (husky 9 uses `.husky/pre-commit`). No runtime or published-package changes.
- Added a one-click release workflow (`.github/workflows/release.yml`, run manually with the version as input; see `RELEASING.md`). It bumps the versions and `CHANGELOG.md` on a `release/<version>` branch, publishes `forge-sql-orm`, `forge-sql-orm-cli` and `forge-sql-orm-extra` to npmjs.com with [provenance](https://docs.npmjs.com/generating-provenance-statements) via npm trusted publishing (GitHub OIDC, no long-lived npm token), builds `forge-sql-orm-cli` / `forge-sql-orm-extra` against the just-published core, creates the GitHub release with notes from `CHANGELOG.md` and attaches the npm tarballs, SPDX and CycloneDX SBOMs (`npm sbom`), `SHA256SUMS.txt` and keyless Sigstore signatures (`*.sigstore.json`), and opens a pull request with the version bump. The publishing jobs run in the protected `npm-publish` GitHub environment. Pre-releases are published to the `next` dist-tag, leave `CHANGELOG.md` untouched and get a short "release candidate of X.Y.Z" GitHub release note. No runtime or published-package changes.
- `forge-sql-orm-extra`: added the missing `@types/luxon` dev dependency. The package only compiled when the repository root `node_modules` happened to be present (types were resolved from there); it now builds standalone, as the release workflow does. No runtime or published-package changes.

🧹 Examples

- Renamed the committed `.env` files with local database settings (`FORGE_SQL_ORM_*`) in the `examples/` projects to `.env.example`, so credential-like files are no longer tracked as live `.env` files. Copy it with `cp .env.example .env` (the `.env` file is git-ignored); every example README now documents this step. Frontend `.env` build settings are unchanged. No runtime or published-package changes.

📦 Dependency Updates

Updated npm dependencies to their latest versions to improve compatibility, security, and overall maintenance stability.

## [2.2.8] - 03.12.2026

📦 Dependency Updates

- Removed the `license-checker-rseidelsohn` dev dependency from `forge-sql-orm` and `forge-sql-orm-extra`. The license compliance check (`npm run license:check`, same copyleft blocklist) now uses [`@lizenz/checker`](https://www.npmjs.com/package/@lizenz/checker), the maintained successor, which is installed in CI from a dedicated, lockfile-pinned tools package (`.github/ci-tools`, kept up to date by `autoupdate.sh`; installed with `npm ci --ignore-scripts`; every version pinned by hash for OpenSSF Scorecard _Pinned-Dependencies_) instead of being a project dependency. This also drops its transitive dependencies, including a vulnerable `tar`, from the lockfiles. To run the check locally, run `npm ci --prefix .github/ci-tools` and add `.github/ci-tools/node_modules/.bin` to your `PATH`. No runtime or published-package changes.
- Removed the `lcov-result-merger` dev dependency and the `coverage:merge` npm script. The CI step that merges the library, `forge-sql-orm-extra` and CLI coverage reports into a single `coverage/lcov.info` (for SonarCloud, Qlty and Codacy) now runs the tool directly with the same options, taking it from the same lockfile-pinned `.github/ci-tools` package.
- Removed the unused `@vitest/ui` dev dependency (nothing in the repository ran `vitest --ui`).

Updated npm dependencies to their latest versions to improve compatibility, security, and overall maintenance stability.

## [2.2.7] - 23.11.2026

🐛 Fixes

- **ESM type declarations now work under `moduleResolution: nodenext` / `node16` (#2865).** The `dist/esm/**/*.d.ts` files of `forge-sql-orm` and `forge-sql-orm-extra` used extensionless relative imports (for example `export * from "./core"`), so ESM consumers (`"type": "module"` or `.mts`) saw `TS2614` for every named export and the default export `ForgeSQL` silently resolved to `any`. The ESM build step (`scripts/write-esm-package.mjs`) now rewrites relative specifiers in the generated declarations to explicit `.js` / `/index.js` paths, and adds the missing `.js` to `@forge/sql/out/*` deep imports. Runtime code, the CommonJS build and `bundler` resolution are unchanged.

- **ES-module consumers get a working default export at runtime.** The `import` export condition pointed at the CommonJS build, whose `default` export lives on `module.exports.default`. In Node ESM, `"type": "module"` apps and strict-ESM bundlers (the Forge webpack bundler) `import ForgeSQL from "forge-sql-orm-extra"` therefore returned the whole `module.exports` object and `new ForgeSQL()` failed with `... is not a constructor`. Both packages now ship a thin generated ES entry `dist/esm/index.js` that re-exports the same CommonJS module (no duplicated code, shared module-level state) with the default export mapped correctly, and the `import` condition points to it. CommonJS (`require`) consumers and bundler-style imports are unchanged.

🧪 Examples

- Two new examples guard against regressions of #2865 by compiling Forge apps (UI Kit global page, resolvers, SQL migration) with `module` / `moduleResolution` `nodenext` and both `forge-sql-orm` and `forge-sql-orm-extra`: [`forge-sql-orm-example-nodenext-js`](examples/forge-sql-orm-example-nodenext-js) (plain JavaScript ESM with JSDoc, checked with `checkJs`) and [`forge-sql-orm-example-nodenext-ts`](examples/forge-sql-orm-example-nodenext-ts) (TypeScript, with an ESM-only `.mts` check). Both are built, deployed and installed in CI and updated by `autoupdate.sh`.

📦 Dependency Updates

Updated npm dependencies to their latest versions to improve compatibility, security, and overall maintenance stability.

## [2.2.6] - 15.11.2026

🔒 Security

Added an automated [OpenSSF Scorecard](https://scorecard.dev/) analysis workflow (weekly and on every push to `master`). Results are uploaded to GitHub code scanning, and the public report is available at [OpenSSF Scorecard report](https://scorecard.dev/viewer/?uri=github.com/forge-sql-orm/forge-sql-orm).

⚙️ CI

- Node.js version in the main CI workflow (`node.js.yml`) is now `24.x` (Node 24 LTS) everywhere instead of pinned `24.16` / `24.22`, consistent with the other workflows.
- The final aggregating job is renamed from `build (24.x)` to `build and deploy` (the unused Node matrix was removed).

📦 Dependency Updates

Updated npm dependencies to their latest versions to improve compatibility, security, and overall maintenance stability.

## [2.2.5] - 25.10.2026

### New

- **Initial support for Drizzle ORM v1.** The `feat/drizzle-v1` branch moves `forge-sql-orm`, `forge-sql-orm-extra` and `forge-sql-orm-cli` to `drizzle-orm@^rc` (and `drizzle-kit` v1 for the CLI). It runs in parallel with `master` and is planned to be released as **3.0.0** once Drizzle ORM v1 is officially released; 2.x stays on Drizzle ORM 0.45.x. See issue #2794, pull request #2793 and the new README section "Installing 3.0.0-rc from GitHub Packages (weekly `drizzle-v1`) with drizzle-orm v1".
- New CI workflows for the Drizzle v1 line: daily dependency autoupdate of `feat/drizzle-v1` at 21:00 UTC (`autoupdate.v1.yml`, `automerge.v1.yml`) and a weekly snapshot published to GitHub Packages every Sunday 04:00 UTC with dist-tag `drizzle-v1` (`weekly-gpr.v1.yml`). The `latest` tag of the `master` weekly snapshot is not affected.

### Improvements

- `applySchemaMigrations` no longer logs anything when no migration was applied, so it is safe to run from an hourly scheduled trigger (#2768).
- New optional second argument `{ logger, logHistory }` to redirect or silence migration logs. Errors still go to `console.error`.
- Code quality cleanups from SonarCloud: removed `async` from functions without `await` (`NopCache`, `saveQueryLocalCacheQuery`, CLI `generateModels` / `createSchema`), replaced `.find(…)` with `.some(…)` where only presence is checked, and documented intentional sequential `await` in `KVSCache` loops. Public return types are unchanged.
- **Examples: fixed the working state of the examples.** The example projects were brought back to a working state (they build again with their updated dependencies).
- **Examples: removed `mobx` and Atlassian UI libraries from the frontends.** All example frontends (`simple`, `drizzle-driver-simple`, `dynamic`, `query-analyses`, `optimistic-locking`, `ai`, `backend-ai`, `vector`, `atlascamp`, `cache`, `checklist`, `org-tracker`, `sql-executor`) no longer depend on `mobx`, `mobx-react` or any `@atlaskit/*` package (including `css-reset`). State is now handled with plain React context and `useState`, and the UI uses plain HTML elements with a small `styles.css` (a lightweight `DataTable` component replaces `@atlaskit/dynamic-table`). `@forge/bridge` is still used. It is hard to support a library together with examples that pull in these dependencies: in today's ecosystem security warnings keep arriving for the examples, and it is also hard to keep the examples working after every update of third-party libraries. To move away from that noise and maintenance burden, the number of example dependencies was reduced. This affects examples only; the published packages are unchanged.

📦 Dependency Updates

Updated npm dependencies to their latest versions to improve compatibility, security, and overall maintenance stability.

## [2.2.4] - 20.09.2026

### Community Contributions

Thanks to @theghostwhoforks for contributing fixes that improve correctness and test stability:

- Fixed a flaky datetime test by using UTC-safe date accessors.
- Fixed Forge driver row mapping to preserve query column order from metadata instead of relying on JavaScript object key order.

The row mapping fix is especially important for Drizzle ORM integration, where result values are consumed positionally.

📦 Dependency Updates

Updated npm dependencies to their latest versions to improve compatibility, security, and overall maintenance stability.

## [2.2.3] - 23.06.2026

🛡️ Forge SQL Policy Compatibility

Atlassian has released a Forge SQL security hardening update that introduces pre-execution query monitoring and the new SQL_POLICY_VIOLATION error.

Forge SQL now blocks restricted functions, statements, optimizer hints, and SQL patterns before they reach the database:

https://developer.atlassian.com/platform/forge/changelog/#CHANGE-3254

This is an important platform-level hardening step for the Forge ecosystem.

During the development and maintenance of forge-sql-orm, I spent a lot of time researching Forge SQL internals, execution plans, slow query observability, and tenant isolation boundaries. Some of this research helped identify architectural edge cases in Forge SQL, including possible cross-tenant interaction paths through database-level metadata. These findings were responsibly shared with Atlassian engineering.

I want to thank the Atlassian engineers who listened, reproduced the behavior, and shipped the necessary platform changes.

I am glad that the research done around forge-sql-orm helped make Atlassian Forge SQL safer.

🐛 Bug Fixes

Slow query observability compatibility with 'SQL_POLICY_VIOLATION'

Updated the optional slow query log / execution plan observability internals to work with the new Forge SQL query monitoring policy.

Previously, the slow query observability flow used the tidb_session_alias optimizer hint to distinguish application queries from system queries in slow query log analysis.

After the Forge SQL hardening update, this hint may be rejected with:

'SQL_POLICY_VIOLATION'

This could cause the optional scheduled slow query observability job to fail for apps that enabled slow query log collection in the Forge Developer Console.

This release removes the dependency on the blocked optimizer hint and uses a compatible filtering approach.

### Impact:

- Normal ORM usage is not affected.
- CRUD operations, migrations, pagination, optimistic locking, caching, and regular query execution continue to work as before.
- Only optional slow query log / execution plan observability was affected.
- Apps that did not enable slow query observability do not need to change anything.

📦 Dependency Updates

Updated npm dependencies to their latest versions to improve compatibility, security, and overall maintenance stability.

🧩 @forge/cli 13.x Compatibility

`@forge/cli` 13.x upgraded its bundling toolchain (webpack + `ts-loader` 9.x, TypeScript 5.9) and now performs stricter type-checking while bundling during `forge tunnel` / `forge deploy`.

On apps consuming `forge-sql-orm`, this surfaced as a bundling failure:

```
Error: TypeScript errors in the app caused the bundling to fail.
[tsl] ERROR ... TS2345 / TS2322
  Two different types with this name exist, but they are unrelated.
  Types have separate declarations of a private property 'shouldInlineParams'.
  Property '$columns' is protected but type 'MySqlTable<T>' is not a class derived from 'MySqlTable<T>'.
```

Root cause: `drizzle-orm` ships dual type declarations — `*.d.ts` for the `import` condition and `*.d.cts` for the `require` condition. Because `forge-sql-orm` (and `forge-sql-orm-extra`) were published as CommonJS only, their declarations resolved `drizzle-orm` through the `require` condition (`*.d.cts`), while the app's own code resolved it through the `import` condition (`*.d.ts`). The bundler's per-file ESM/CJS resolution then saw two unrelated copies of `SQL` / `MySqlTable`, producing the errors above. Plain `tsc` did not catch this because it collapses both to the `import` condition.

`forge-sql-orm` and `forge-sql-orm-extra` now ship a **dual ESM/CJS package**:

- Added an `exports` map with `import` / `require` conditions.
- The `import` condition resolves to ESM-mode type declarations (`dist/esm`), so `drizzle-orm` types resolve to the same `*.d.ts` set the consuming app uses.
- The CommonJS runtime (`dist`) is unchanged.

⬆️ Recommended Update

Users who rely on slow query log observability should upgrade to this version.

For all other users, this is still a recommended maintenance update to stay aligned with the latest Forge SQL platform behavior.

## [2.2.1] - 2026-06-16

🚀 What's New

🤖 Hybrid AI search example (backend)

[`forge-sql-orm-example-backend-ai`](examples/forge-sql-orm-example-backend-ai) now demonstrates a **hybrid retrieval pipeline** on the Forge resolver — not vector-only cosine ranking:

1. **Vector shortlist** — cosine distance in Forge SQL / TiDB (`all-MiniLM-L6-v2` embeddings).
2. **Fulltext** — MiniSearch on candidates (`title` boost ×2, `prefix`, `fuzzy: 0.2`); Forge SQL has no `FULLTEXT` / `MATCH AGAINST`, so keyword scoring runs in Node.js.
3. **Rerank** — cross-encoder `ms-marco-MiniLM-L6-v2` re-scores each `(query, document)` pair.
4. **RRF fusion** — reciprocal rank fusion in [`hybridScore.ts`](examples/forge-sql-orm-example-backend-ai/src/hybridScore.ts) with tunable weights.

Custom UI shows **Combined (%)** (final rank) plus Vector, Fulltext, and Rerank breakdown per row. No external AI APIs — bundled ONNX models in the `ai-lib` sidecar, RoA-eligible on Atlassian-hosted compute.

[`examples/README.md`](examples/README.md) updated to describe the hybrid flow vs the frontend-only [`forge-sql-orm-example-ai`](examples/forge-sql-orm-example-ai).

🐛 Bug Fixes

### `forge-sql-orm-extra`: cache operations wiring ([#2393](https://github.com/forge-sql-orm/forge-sql-orm/pull/2393))

`ForgeSQLCacheOperations` now receives the core **`ForgeSqlOperation`** instance (`forgeSQLORM`) instead of the extra cache wrapper (`this`). This fixes Level 2 cache invalidation and **`modifyWithVersioning` / `modifyWithVersioningAndEvictCache`** behaviour when using `import ForgeSQL from "forge-sql-orm-extra"`.

🛡️ CLI Security

- Added **`esbuild` override** in `forge-sql-orm-cli` to resolve a transitive vulnerable `esbuild` pulled in via `drizzle-kit` → `@esbuild-kit/*` (GHSA-67mh-4wv8-2f99).
- Regenerated **`forge-sql-orm-cli/package-lock.json`** for reproducible installs.

🛠 CI / Quality

- **Codacy** coverage upload integrated into the quality workflow; README badges refreshed.
- SonarCloud, Qlty, and Codacy upload steps run **only when the corresponding token secret is set** — forks and local CI no longer fail on missing coverage credentials.

📦 Dependency Updates

Updated npm dependencies to their latest versions to ensure improved compatibility, security, and overall performance.

## [2.2.0] - 2026-06-06

🚀 What's New

📦 Modular packages ([#2321](https://github.com/forge-sql-orm/forge-sql-orm/issues/2321))

Advanced capabilities are split out of the monolith so **ORM-only** apps get a smaller dependency footprint and fewer surprises from transitive packages during Forge bundling and lint (see also [#2128](https://github.com/forge-sql-orm/forge-sql-orm/issues/2128)). Keeping everything in one package with `optionalDependencies` was not sufficient: Forge often still resolves and analyzes those dependencies even when a feature is unused.

| Package                   | Responsibility                                                                                                                                       |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`forge-sql-orm`**       | Core ORM: Drizzle + `@forge/sql`, migrations, optimistic locking, query observability, **Level 1 local cache**, `Cache` SPI + default **`NopCache`** |
| **`forge-sql-orm-extra`** | **Level 2** global cache (`@forge/kvs`, `KVSCache`, SQL-parser cache invalidation), Rovo, `clearCacheSchedulerTrigger`                               |
| **`forge-sql-orm-cli`**   | Schema / migration CLI (unchanged role)                                                                                                              |

The core package remains fully usable **without** installing `forge-sql-orm-extra`.

🧩 Cache SPI (Level 2)

- New **`Cache`** interface in core (`getQueryResultsFromCache`, `setQueryResult`, `clearExpiredCache`, `clearTablesCache`).
- **`NopCache`** in core — default on `forge-sql-orm`; global cache methods do not persist to KVS.
- **`KVSCache`** in **forge-sql-orm-extra** — default on `forge-sql-orm-extra`; Forge KVS backend (cursor pagination, batched deletes, retry with backoff).
- `cacheImplementation` on `ForgeSqlOrmOptions` to plug in a custom backend or tests.

**Level 1 (local / in-memory) cache** (`executeWithLocalContext`, `selectFrom`, `execute`, …) stays in **core** and works the same with either import.

Manual global cache eviction is simplified:

```typescript
await forgeSQL.evictCache(["users", "orders"]);
await forgeSQL.evictCacheEntities([Users, Orders]);
```

📖 Documentation split between [README.md](README.md) (core) and [forge-sql-orm-extra/README.md](forge-sql-orm-extra/README.md) (L2 cache + Rovo).

---

⚠️ Migration to 2.2.x

### Why this release

- **Smaller core** for users who only need SQL + Drizzle + migrations.
- **Fewer transitive risks** (`node-sql-parser`, `@forge/kvs`, Rovo code paths) for apps that never enable those features.
- **Clear boundaries** between core, extensions, and CLI — easier maintenance and future optional modules.

### If you only use the ORM (no global KVS cache, no Rovo)

**No migration required.**

```bash
npm install forge-sql-orm @forge/sql drizzle-orm -S
```

```typescript
import ForgeSQL from "forge-sql-orm";
const forgeSQL = new ForgeSQL();
```

Local cache, versioning, and Drizzle helpers behave as before. Core defaults to `NopCache()` for Level 2.

### If you use global cache (Level 2) and/or Rovo

1. Install the extension (keep core deps):

   ```bash
   npm install forge-sql-orm-extra @forge/kvs -S
   ```

2. Change the import — **logic, options, and queries stay the same**:

   ```typescript
   // Before (monolith ≤ 2.1.x)
   import ForgeSQL from "forge-sql-orm";

   // After (2.2.x)
   import ForgeSQL from "forge-sql-orm-extra";
   ```

3. Keep existing cache configuration, for example:

   ```typescript
   const forgeSQL = new ForgeSQL({
     cacheEntityName: "cache",
     cacheTTL: 300,
   });
   ```

4. Update moved imports, for example:

   ```typescript
   import { clearCacheSchedulerTrigger } from "forge-sql-orm-extra";
   ```

5. Replace manual eviction via `modifyWithVersioningAndEvictCache().evictCache*` with:

   ```typescript
   await forgeSQL.evictCache(["users", "orders"]);
   await forgeSQL.evictCacheEntities([Users, Orders]);
   ```

`forge-sql-orm-extra` defaults to `new KVSCache()` — equivalent to the old monolith behaviour once you switch the import.

Full details: [README — Breaking Changes (2.2.x)](README.md#4-breaking-changes-22x--core-vs-extra) and [forge-sql-orm-extra README](forge-sql-orm-extra/README.md).

---

🧪 CLI Test Suite & Merged Coverage

`forge-sql-orm-cli` now has its own test safety net, and coverage from the library and the CLI is reported together.

- Added Vitest unit tests for the CLI (command wiring, model generation, migration create/update/drop, schema diffing) behind an 80% coverage gate.
- Library and CLI `lcov` reports are merged into a single report for SonarCloud and Qlty.

🧹 Quality & Static Analysis

- Banned explicit `any` in the CLI (`@typescript-eslint/no-explicit-any`) and replaced `any` in catch blocks across the codebase.
- Lowered cognitive complexity in the CLI model/migration generators and applied SonarCloud fixes (`node:` import prefixes, `Number.parseInt`, locale-aware sorting, and more).
- Stricter Knip configuration, SPDX/REUSE license headers, and a license-compliance check that fails on GPL/LGPL/AGPL/copyleft dependencies.
- Documented the console-based logging policy (NFR-11).

🛠 CI / Release Automation

- Split the monolithic pipeline into separate quality / CLI / examples jobs; example deploys are capped at `max-parallel: 5`.
- Randomized Forge deploy/install retry backoff to ride out transient Atlassian failures.
- Codacy `exclude_paths` tuning and a Codacy badge in the README.
- **Weekly GitHub Packages (`latest`)** — workflow [`.github/workflows/weekly-gpr.yml`](.github/workflows/weekly-gpr.yml) runs every **Sunday 02:00 UTC** (and on manual dispatch). It checks out `master`, runs the same quality gate as CI (REUSE, Knip, license, lint, build, format, tests for core / extra / CLI), then publishes all three packages to [GitHub Packages](https://github.com/orgs/forge-sql-orm/packages) with dist-tag **`latest`** (version `{semver}-weekly.{YYYYMMDD}`). Ephemeral **`ci.*`** GPR versions are cleaned up after each weekly run. **Official semver releases stay on [npmjs.com](https://www.npmjs.com/package/forge-sql-orm)** — see [Installing from GitHub Packages (weekly `latest`)](README.md#installing-from-github-packages-weekly-latest) in the README.

📦 Dependency Updates

Updated npm dependencies to their latest versions to ensure improved compatibility, security, and overall performance.

## [2.1.29] - 2026-05-21

🚀 What's New

⬆️ TypeScript 6 & ESLint 10 Upgrade

The toolchain jumped a full major on both fronts. The codebase and example apps were adapted so they keep building cleanly under the stricter compiler.

- TypeScript: bumped from 5.9.3 to 6.0.3 (root + CLI).
- ESLint: now on 10.4.x with matching @typescript-eslint 8.59.4.
- Imports: restored the explicit node: prefix on async_hooks / crypto so module resolution stays predictable on TS 6.

🧹 Cyclomatic Complexity Cleanup

Several utilities were refactored to lower complexity flagged by Qlty while keeping behaviour identical. The result is shorter, flatter helpers that are easier to read and test.

🛠 CI / Release Automation

The release pipeline got a noticeable hardening pass.

- Daily autoupdate workflow: new autoupdate.yml that runs npm-check-updates
  so opened PRs actually trigger CI.
- Dependabot auto-merge: PRs get merged automatically once green.
- Pinned third-party actions to commit SHA for supply-chain safety.
- Concurrency: added concurrency settings to the Node.js workflow so duplicate runs cancel themselves on rapid pushes.
- Husky portability: pre-commit no longer uses pushd / popd — it now runs in a ( … ) subshell so /bin/sh is happy on every platform.

📦 Dependency Updates

Bumped runtime + dev dependencies to their latest compatible versions.

- Peer: @forge/sql ^3.0.23 → ^3.0.24.
- Runtime: @forge/api ^7.1.4 → ^7.2.0.
- Dev: vitest 4.1.5 → 4.1.7, knip 6.11.0 → 6.14.1, @types/node 25.6.0 → 25.9.1, inquirer 13.4.2 → 13.4.3, vite 8.0.10 → 8.0.14, plus alignments across all example apps.

## [2.1.28] - 2026-05-05

🚀 What’s New

📦 Bundle Optimization & Forge Lint Fix
Moved advanced integration dependencies to optionalDependencies to optimize bundle size and resolve strict build errors in Atlassian Forge environments.

**Optional Dependencies:** `node-sql-parser` and `@forge/events` are now marked as optional. They are no longer bundled by default unless you explicitly use the advanced features.

## [2.1.27] - 2026-04-21

🚀 **What’s New**

### 🧬 Binary & UUID Custom Types Support

Introducing a set of custom types for compact binary storage and optimized UUID handling in Atlassian Forge.

- **uuidBinary**: Store UUID primary keys in a compact `VARBINARY(16)` form. It automatically handles `UUID_TO_BIN` on writes and returns clean UUID strings on reads.
- **forgeBLOB & Friends**: New types for binary payloads: `forgeBLOB`, `forgeTinyBLOB`, `forgeMediumBLOB`, `forgeBinary`, and `forgeVarBinary`.

### 🤖 New AI Semantic Search Examples

Added two new real-world example projects demonstrating different architectural approaches for AI in Forge:

- [Frontend Embeddings (Custom UI)](https://github.com/forge-sql-orm/forge-sql-orm/tree/master/examples/forge-sql-orm-example-ai): Computes embeddings directly in the browser. Forge SQL is used to store `document` + `embedding` and perform vector similarity search.
- [Backend Embeddings (Forge Resolvers)](https://github.com/forge-sql-orm/forge-sql-orm/tree/master/examples/forge-sql-orm-example-backend-ai): Computes embeddings server-side using the `ai-lib` sidecar. The UI only sends raw text, keeping the logic entirely on the backend.

Article: [AI Magic in Atlassian Forge: Local Semantic Search with Forge SQL](https://community.developer.atlassian.com/t/ai-magic-in-atlassian-forge-local-semantic-search-with-forge-sql/100163)

### 🛠️ Comprehensive TiDB SQL Function Helpers

Added a massive collection of ready-to-use SQL helper modules. These helpers return Drizzle `sql` fragments, making it easy to use TiDB-specific functions inside your query builders:

- **String & Numeric**: `concat`, `substring`, `trim`, `round`, `trigonometry`, and more.
- **JSON & Date**: Specialized helpers for JSON mutation/validation and complex `DATE_ADD`/`DATE_SUB` calculations.
- **Advanced**: Bitwise operators, Encryption/Hashing (`AES`, `SHA`, `MD5`), and Window functions (`rowNumber`, `rank`, `lag`, `lead`).

### 🛡️ Parameterized Vector Inputs (Security Fix)

Improved the security and reliability of vector operations in `VectorTiDB` helpers.

- **Placeholder Support**: Inputs for `VEC_FROM_TEXT` are now properly **parameterized** using placeholders (`?`) instead of being inlined as raw strings.
- **Injection Prevention**: This change eliminates potential SQL injection risks when handling vector strings and ensures more predictable query execution.

### 📦 Dependency Updates

Updated npm dependencies to their latest versions to ensure improved compatibility, security, and overall performance.

## [2.1.26] - 2026-04-08

🚀 What’s New

🔢 TiDB VECTOR Type Support for Forge SQL
Forge SQL ORM now supports the [TiDB VECTOR](https://docs.pingcap.com/ai/vector-search-data-types/) data type and vector SQL helpers.

This means Forge SQL can now be used for [vector search](https://docs.pingcap.com/ai/vector-search-overview/) workloads on top of TiDB vector capabilities.

Typical use cases include:
• semantic search
• retrieval-augmented generation (RAG)
• recommendation scenarios
• storing embeddings directly in Forge SQL and querying them with vector distance functions

This release adds the foundation for AI-oriented SQL workflows while keeping relational data and vector embeddings in the same database.

📚 New Official-Style Vector Example
Added a new example project:
[forge-sql-orm-example-vector](https://github.com/forge-sql-orm/forge-sql-orm/tree/master/examples/forge-sql-orm-example-vector)

This example follows the same flow as the [official TiDB SQL quickstart for vector search](https://docs.pingcap.com/ai/quickstart-via-sql/):
• create a vector table
• insert embeddings
• fetch stored rows
• run cosine-distance vector search

The goal is to make it easier to start with vector search in Forge using a practical example that mirrors the official TiDB documentation.

🕒 Fixed datetime Handling for Midnight Values
Fixed datetime processing for values where the time part is 00:00:00.

Midnight values are now handled correctly.

📦 Dependency Updates

Updated npm dependencies to their latest versions to ensure improved compatibility, security, and overall performance.

## [2.1.25] - 2026-03-12

## 🚀 What’s New

### ⚡ Optimized Global Caching with Forge KVS

- **Native KVS TTL Support:** The global cache system now leverages the native Forge KVS TTL feature (`{ ttl: { unit: "SECONDS", value: number } }`) to mark entries as expired automatically.
- **Batch Deletion (`kvs.batchDelete`):** The deletion of outdated or evicted cache records in KVS has been significantly optimized. The ORM now uses the `kvs.batchDelete` method, which greatly improves the performance of cache invalidation and scheduled cleanup operations.
- **Proactive Expiration Management:** Since Forge KVS TTL deletion is asynchronous (and can take up to 48 hours), a large cache might impact `INSERT`/`UPDATE` performance. I've updated the architecture and documentation to highlight the optional `clearCacheSchedulerTrigger` for proactive, immediate cleanup of expired entries in batches.

### 🎓 New Atlas Camp Example Project

- Added a new real-world example project based on the recent Atlas Camp presentation: [forge-sql-orm-example-atlascamp](https://github.com/forge-sql-orm/forge-sql-orm/tree/master/examples/forge-sql-orm-example-atlascamp).
- 📺 **Watch the presentation:** Check out the full talk and demonstration on YouTube — [Watch the video](https://www.youtube.com/watch?v=EL-kbJgk12o).

### 📦 Dependency Updates

- Updated npm dependencies to their latest versions to ensure improved compatibility, security, and overall performance.

## [2.1.24] - 2026-02-04

## Changes

- Added a new **UI Kit** example project.
- Updated dependencies for compatibility and security.
- Minor internal stability improvements.

## Notes

- No functional changes.
- Recommended for all users to stay up-to-date with the latest fixes from external libraries.

## [2.1.23] - 2026-01-25

## Changes

- Updated dependency versions to improve compatibility and security.
- Minor internal stability improvements.

## Notes

- No functional changes.
- Recommended for all users to stay up-to-date with the latest fixes from external libraries.

## [2.1.22] - 2026-01-11

**Organization Move & Infrastructure Updates**

This release consolidates the repository into a dedicated GitHub Organization and updates the CI/CD tooling.

#### 🚀 What’s New

**📦 Repository Moved to Organization**
The project is now hosted under the `forge-sql-orm` organization. Old URLs will automatically redirect to the new location.

- **New URL:** `https://github.com/forge-sql-orm/forge-sql-orm`
- **Recommended:** Update your local remote to match the new origin:

```bash
git remote set-url origin https://github.com/forge-sql-orm/forge-sql-orm.git
```

**🛠 CI/CD & Tooling Updates**

- **SonarCloud Integration:** Replaced Coveralls with **SonarCloud** for static analysis and security scanning.
- **Husky & Knip:** Added validation via pre-commit hooks. Commits are now checked locally for unused dependencies (`knip`), type safety, and linting rules.
- **Test Coverage:** Vitest coverage thresholds (>80%) are now enforced in the pipeline.

**📄 Repository Standards**
Added standard documentation files to define project processes:

- **Security:** Added `SECURITY.md` with disclosure guidelines.
- **Contributing:** Added `CONTRIBUTING.md` with setup instructions.
- **Code of Conduct:** Added `CODE_OF_CONDUCT.md`.
- **Templates:** Added structured Issue templates (including `manifest.yaml` fields) and a Pull Request template.

## [2.1.21] - 2025-12-30

🚀 What’s New

🛡️ Safer Development WebTriggers.
Development WebTriggers now strictly verify the environment and will not run in Production. Note: Please remember to remove these triggers from your production manifest.

Available Developer WebTriggers:

- **fetchSchemaWebTrigger**. Generates a DDL script of the current Forge-SQL database, allowing schema export to any MySQL-compatible DB for debugging.
- **dropSchemaMigrations**. Performs a complete cleanup by dropping all tables and sequences.
- **dropTableSchemaMigrations**. Drops all tables while preserving sequences.

✨ Updated Examples • All examples have been updated to align with RoA eligibility. • Development triggers in examples are now disabled by default.

🐛 CLI Bug Fixes • Fixed various bugs in forge-sql-orm-cli to improve stability.

🤖 Improved Rovo Integration

- Added support for single quotes (') in context variables.
- Ensures correct syntax handling when wrapping variables for AI context.

📦 Dependency Updates • Dependencies updated for better stability.

## [2.1.18] - 2025-12-21

✨ What’s New / Updated

🟢 Node.js 24 Examples
• All examples have been updated to node24.x
• Aligns sample code with the latest Forge runtime

🛠 forge-sql-orm-cli: migration:create
• Migration generation no longer relies on drizzle-orm-cli
• Table metadata is now fetched directly from the database (SHOW TABLES)
• More predictable and reliable migration creation

📦 Dependency Updates
• Project dependencies have been updated
• Improves compatibility, stability, and security

## [2.1.17] - 2025-12-17

✨ What’s New

✅ Node.js 24 Support
• Full compatibility with Node.js 24
• No breaking changes for existing Node 20/22 users
• Ready for upcoming Forge runtime updates

⚡ Non-Blocking Query Degradation Analysis
• Query analysis now runs asynchronously
• Resolver responses are not blocked by performance diagnostics
• Uses Forge event queue + consumer model

🔁 Automatic Fallback
• If async queue push fails or times out, analysis falls back to synchronous execution
• Guarantees analysis is never skipped

🔗 Log Correlation with Job IDs
• Resolver and consumer logs include a shared Job ID
• Makes tracing async analysis straightforward in production logs

🎯 Why It Matters
• Faster resolvers in production
• Safer performance diagnostics
• Scales observability without impacting user experience

## [2.1.16] - 2025-12-07

🔧 Improved Migration Engine & CLI Stability

This release focuses on making schema evolution more predictable and strengthening the CLI, especially around complex Drizzle-based diff generation and safe NOT NULL transitions.

✨ What’s New

1. Refined forge-sql-orm-cli Behavior

1.1 Removed Dynamic Imports During Diff Generation
The CLI no longer relies on dynamic imports when resolving schema diffs between the reference database and Drizzle models.

1.2 Safe NOT NULL Field Introduction (3-Step Migration)
When adding a new field that is NOT NULL in the reference schema, the CLI now generates a deterministic 3-migration sequence:
• Migration 1 — create the field as nullable
• Migration 2 — populate the field with a default value (if the default is not defined in schema, it must be provided manually)
• Migration 3 — convert the field to NOT NULL

This avoids runtime failures and ensures smooth transitions in production schemas.

1.3 Converting Nullable → NOT NULL (2-Step Migration)
When updating an existing column from nullable to not null, the CLI now generates:
• Migration 1 —update all existing rows with a default value (if the default is not defined in the schema, it must be provided manually) where the field is NULL
• Migration 2 — apply the NOT NULL constraint

This prevents TiDB errors and enforces predictable schema tightening.

⸻

2. Improved Table Extraction Logic (Regex as Fallback)

The mechanism for extracting table names from SQL queries has been redesigned:
• The new parser avoids regex entirely for the primary extraction logic
• Regex is used only as a fallback for unusual or nested SQL structures

This improvement is essential for the caching layer:
by reliably detecting which tables a query touches, the ORM can precisely determine which cache entries should be invalidated — without over-invalidating or missing dependencies.

## [2.1.15] - 2025-11-29

🔍 Enhanced Observability Layer

This release introduces a fully updated SQL observability system with deterministic diagnostics, safer failure analysis, and improved tooling for resolver-level profiling.

✨ What’s New

1. Deterministic TopSlowest Mode (New Default)

The default mode no longer depends on CLUSTER_STATEMENTS_SUMMARY.
• Logs exact SQL digests executed inside a resolver
• Prints slowest queries with optional EXPLAIN ANALYZE
• Stable diagnostics for long-running workflows

```
{
  topQueries: 2,
  showSlowestPlans: true,
}
```

2. Improved SummaryTable Mode (Optional)

```
summaryTableWindowTime: 15000 // 15s
```

Now treated as an advanced diagnostic mode.
Automatically falls back to TopSlowest if resolver execution exceeds the window.

3. Updated Diagnostics API

```js
executeWithMetadata(fn, onStats, {
  mode: "TopSlowest" | "SummaryTable",
  summaryTableWindowTime: 15000,
  topQueries: 1,
  showSlowestPlans: true,
});
```

Gives full control over plan printing, thresholds, and sampling.

4. Post-Mortem Analysis for Timeout & OOM

On Timeout or OOM errors, forge-sql-orm now performs an immediate post-mortem lookup:
• Captures the actual failing SQL
• Captures the real TiDB execution plan (no re-execution)
• Fully Forge-safe (metadata only)

Useful for diagnosing severe SQL failures without triggering them again.

5. Deprecated Method Temporarily Restored

The deprecated trigger:

```
topSlowestStatementLastHourTrigger(...)
```

was restored for backward compatibility.
• Still marked `@deprecated`
• Internally wraps slowQuerySchedulerTrigger
• Will be removed in a future version
• Not equivalent to the new executeWithMetadata system
• Provided only to support existing apps during migration

Developers are encouraged to migrate to the new observability system:
• TopSlowest mode (default) for deterministic profiling
• SummaryTable mode for advanced use cases
• Automatic fallbacks and reliable post-mortem diagnostics

## [2.1.14] - 2025-11-21

🔒 **Rovo Integration - Secure Natural-Language Analytics**

Forge SQL ORM now includes Rovo — a secure pattern for enabling AI-powered natural-language analytics with comprehensive security validations.

- **Secure Dynamic SQL Execution**

  • Enables safe execution of user-generated SQL queries for AI analytics features.

  • Multiple layers of security validations prevent SQL injection and unauthorized data access.

  • AST-based SQL normalization ensures queries are properly parsed and validated before execution.

  • Example:

  const rovo = forgeSQL.rovo();
  const settings = await rovo
  .rovoSettingBuilder(usersTable, accountId)
  .useRLS()
  .addRlsColumn(usersTable.id)
  .addRlsWherePart((alias) => `${alias}.id = '${accountId}'`)
  .finish()
  .build();

  const result = await rovo.dynamicIsolatedQuery(
  "SELECT id, name FROM users WHERE status = 'active'",
  settings
  );
  - **Comprehensive Security Validations**

  • **Query Type Restriction**: Only SELECT queries are allowed — blocks INSERT, UPDATE, DELETE, and other data modification operations.

  • **Single Table Isolation**: Queries are restricted to a single table to prevent cross-table data access.

  • **JOIN Detection**: Automatically detects and blocks JOIN operations using EXPLAIN analysis.

  • **Subquery Blocking**: Prevents scalar subqueries in SELECT columns that could access other tables.

  • **Window Function Blocking**: Blocks window functions (e.g., `COUNT(*) OVER()`) for security.

  • **Execution Plan Validation**: Verifies that only the expected table is accessed in the query execution plan.

  • **Post-Execution Validation**: Ensures all result fields come from the correct table and required security fields are present.

- **Row-Level Security (RLS) Support**

  • Built-in RLS support for data isolation based on user context.

  • Conditional RLS activation based on user roles or permissions.

  • Type-safe column references using Drizzle ORM table objects.

  • Automatic query wrapping with RLS filtering when enabled.

  • Example:

  const settings = await rovo
  .rovoSettingBuilder(securityNotesTable, accountId)
  .useRLS()
  .addRlsCondition(async () => {
  const userService = getUserService();
  return !(await userService.isAdmin()); // Only apply RLS for non-admin users
  })
  .addRlsColumn(securityNotesTable.createdBy)
  .addRlsWherePart((alias) => `${alias}.createdBy = '${accountId}'`)
  .finish()
  .build();
  - **Type-Safe Configuration**

  • Uses Drizzle ORM table objects for type-safe column references.

  • Supports both raw table names and Drizzle table objects.

  • Context parameter substitution for dynamic query values.

  • Optional query logging for debugging (`logRawSqlQuery` option).

⚡ Designed to enable secure AI-powered analytics features where users can query data using natural language, with comprehensive security validations built directly into Forge SQL ORM.

📖 **Real-World Example**: See [Forge-Secure-Notes-for-Jira](https://github.com/vzakharchenko/Forge-Secure-Notes-for-Jira) for a complete implementation of Rovo AI agent with secure natural-language analytics.

## [2.1.13] - 2025-11-20

## What's Changed

- Bump @vitest/coverage-v8 from 4.0.7 to 4.0.8 by @dependabot[bot] in https://github.com/vzakharchenko/forge-sql-orm/pull/1028

**Full Changelog**: https://github.com/vzakharchenko/forge-sql-orm/compare/2.1.12...2.1.13

## [2.1.12] - 2025-10-31

🚀 **What’s New**

✨ **Enhanced Observability Layer**
Forge SQL ORM now provides end-to-end observability — from resolver-level profiling to automatic diagnostics and scheduled slow-query monitoring.

- **Resolver-Level Observability**
  • Added built-in profiling across all SQL queries executed inside a resolver.
  • Automatically aggregates `totalDbExecutionTime` and `totalResponseSize` for every invocation.
  • Emits performance warnings when exceeding baseline thresholds and can print execution plans for analysis.
  • Example:

  ```ts
  resolver.define("fetch", async (req: Request) => {
    try {
      return await forgeSQL.executeWithMetadata(
        async () => {
          const users = await forgeSQL.selectFrom(demoUsers);
          const orders = await forgeSQL
            .selectFrom(demoOrders)
            .where(eq(demoOrders.userId, demoUsers.id));
          return { users, orders };
        },
        async (totalDbExecutionTime, totalResponseSize, printQueriesWithPlan) => {
          const threshold = 500; // ms baseline
          if (totalDbExecutionTime > threshold * 1.5) {
            console.warn(
              `[Performance Warning fetch] Resolver exceeded DB time: ${totalDbExecutionTime} ms`,
            );
            await printQueriesWithPlan(); // log or capture diagnostics
          } else if (totalDbExecutionTime > threshold) {
            console.debug(`[Performance Debug fetch] High DB time: ${totalDbExecutionTime} ms`);
          }
        },
      );
    } catch (e) {
      const error = e?.cause?.debug?.sqlMessage ?? e?.cause;
      console.error(error, e);
      throw error;
    }
  });
  ```

- **Automatic Error Analysis**
  • Automatically detects and diagnoses queries that fail with
  `“Your query has been cancelled due to exceeding the allowed memory limit for a single SQL query.”`
  or
  `“The provided query took more than 5000 milliseconds to execute.”`
  • Retrieves execution plans for failed queries directly from TiDB metadata tables for instant analysis.
  • Works entirely within Forge SQL ORM — no external tools required.

- **Slow Query Scheduler Trigger**
  • Introduces an hourly scheduler trigger that automatically collects and logs slow queries.
  • Leverages `INFORMATION_SCHEMA.CLUSTER_SLOW_QUERY` to track execution time, memory usage, and query plans.
  • Example:

  ```ts
  import ForgeSQL, { slowQuerySchedulerTrigger } from "forge-sql-orm";

  const forgeSQL = new ForgeSQL();

  export const slowQueryTrigger = () =>
    slowQuerySchedulerTrigger(forgeSQL, { hours: 1, timeout: 3000 });
  ```

  Configure in `manifest.yml`:

  ```yaml
  scheduledTrigger:
    - key: slow-query-trigger
      function: slowQueryTrigger
      interval: hour
  function:
    - key: slowQueryTrigger
      handler: index.slowQueryTrigger
  ```

⚡ Designed to provide full resolver-level profiling, automatic failure diagnostics, and periodic slow-query monitoring — all built directly into Forge SQL ORM.

## [2.1.9] - 2025-10-02

🚀 **What’s New**

✨ **New Execution APIs**  
I added three new execution helpers to make working with Forge SQL more powerful and transparent:

- **`executeWithMetadata(query, onMetadata)`**  
  • Runs any SQL/ORM query and provides full execution metadata.  
  • Exposes `totalDbExecutionTime`, `totalResponseSize`, and raw `ForgeSQLMetadata`.  
  • Perfect for monitoring query performance, logging, or building custom dashboards.  
  • Example:

  ```ts
  const result = await forgeSQL.executeWithMetadata(
    () => forgeSQL.select().from(users).where(eq(users.id, 1)),
    (dbTime, size, meta) => {
      console.log(`DB time: ${dbTime}ms, size: ${size} bytes`, meta);
    },
  );
  ```

- **`executeDDL(sql)`**  
  • Execute DDL statements like `CREATE`, `ALTER`, `DROP`, `TRUNCATE`.  
  • Ensures proper context handling for schema modifications in Forge SQL.  
  • Example:

  ```ts
  await forgeSQL.executeDDL(`
    CREATE TABLE users (
      id INT PRIMARY KEY AUTO_INCREMENT,
      name VARCHAR(255) NOT NULL,
      email VARCHAR(255) UNIQUE
    )
  `);
  ```

- **`executeDDLActions(actions)`**  
  • Run a series of queries wrapped in a DDL operation context.  
  • Useful for treating normal SQL as DDL for monitoring / tracking purposes.  
  • Example:
  ```ts
  const slowQueries = await forgeSQL.executeDDLActions(async () => {
    return await forgeSQL.execute(`
      SELECT * FROM INFORMATION_SCHEMA.STATEMENTS_SUMMARY
      WHERE AVG_LATENCY > 1000000
    `);
  });
  ```

⚡ Designed to make query execution more transparent, schema management safer, and monitoring easier inside Forge apps.

## [2.1.5] - 2025-09-21

🚀 What’s New

✨ Memory & Latency Monitoring Trigger
I added a built-in scheduled trigger to help surface problematic queries automatically:
• topSlowestStatementLastHourTrigger(warnThresholdMs, warnMemMb?)
• Checks the slowest query or the most memory-intensive query from the last hour.
• Outputs compact JSON and writes structured warnings to the Forge Developer Console logs for easy inspection.
• Provides digest, preview of SQL text, latency (ms), memory (MB), and an execution plan snapshot.
• Skips noise (e.g., empty digest and USE/SET/SHOW statements).
• Designed for tenant-isolated Forge apps, helping stay within the Forge SQL ~16 MiB per-query limit.

📦 [Cache Example](https://github.com/vzakharchenko/forge-sql-orm/tree/master/examples/forge-sql-orm-example-cache) Update
• Cache Example now shows advanced caching combined with topSlowestStatementLastHourTrigger.
• Demonstrates how caching + monitoring can both optimize query performance and detect high-latency or high-memory queries early.

## [2.1.3] - 2025-09-18

**Full Changelog**: https://github.com/vzakharchenko/forge-sql-orm/compare/2.1.2...2.1.3

Changes 1. Improved logging. 2. Added validation for timestamp values. Atlassian Forge does not handle 0 timestamps correctly, which caused data in responses to shift if a table contained a zero date.

## [2.1.2] - 2025-09-15

🚀 What’s New

✨ Two-Level Query Caching

I added a two-level caching system to improve query performance and reduce load on Forge SQL:
• L1 Local Cache (in-memory)
• Works within a single resolver invocation.
• Prevents duplicate KVS lookups and speeds up repeated queries inside the same function call.
• Automatically bypassed in Cache Context if tables are modified.
• L2 Global Cache (powered by @forge/kvs)
• Stores query results across invocations with configurable TTL.
• Supports automatic eviction on data modifications (\*AndEvictCache methods) and batch eviction with executeWithCacheContext.
• Helps keep apps within Forge SQL quotas and improves p95 latency for dashboards and reports.

🛠 Improvements
• Unified eviction query for Cache Context (single OR-filter across affected tables).
• Date handling:
• Switched from UTC-only formatting to SQL-native date handling.
• Dates are now validated before being transformed into SQL format, preventing invalid values.
• Updated README with detailed cache diagrams and usage guidelines.

## [2.1.0] - 2025-09-14

🚀 What’s New

✨ Two-Level Query Caching

I added a two-level caching system to improve query performance and reduce load on Forge SQL:
• L1 Local Cache (in-memory)
• Works within a single resolver invocation.
• Prevents duplicate KVS lookups and speeds up repeated queries inside the same function call.
• Automatically bypassed in Cache Context if tables are modified.
• L2 Global Cache (powered by @forge/kvs)
• Stores query results across invocations with configurable TTL.
• Supports automatic eviction on data modifications (\*AndEvictCache methods) and batch eviction with executeWithCacheContext.
• Helps keep apps within Forge SQL quotas and improves p95 latency for dashboards and reports.

🛠 Improvements
• Unified eviction query for Cache Context (single OR-filter across affected tables).
• Date handling:
• Switched from UTC-only formatting to SQL-native date handling.
• Dates are now validated before being transformed into SQL format, preventing invalid values.
• Updated README with detailed cache diagrams and usage guidelines.

## [2.0.30] - 2025-09-01

✨ Compatibility Fixes for @forge/cli ≥ 12.5.0
• Replaced moment dependency with luxon
• Fixed errors:

```
Unknown module type for “./src/migration/ lazy ^\.\/migrationV.*$ namespace object
```

and

```
Unknown module type for "./node_modules/moment/locale/ sync ^\\.\\/.*$".
```

📦 Dependency Updates
• Updated internal dependencies to improve compatibility and security.

## [2.0.28] - 2025-08-23

Changes
Updated dependency versions to improve compatibility and security.
Minor internal stability improvements.
Notes
No functional changes.
Recommended for all users to stay up-to-date with the latest fixes from external libraries.

## [2.0.27] - 2025-08-12

## Changes

- Updated dependency versions to improve compatibility and security.
- Minor internal stability improvements.
- fixed examples
- added sort to apply schema

## Notes

- No functional changes.
- Recommended for all users to stay up-to-date with the latest fixes from external libraries.

---

## [2.0.26] - 2025-07-29

## Changes

- Updated dependency versions to improve compatibility and security.
- Minor internal stability improvements.

## Notes

- No functional changes.
- Recommended for all users to stay up-to-date with the latest fixes from external libraries.

---

## [2.0.25] - 2025-06-26

## Changes

- Updated dependency versions to improve compatibility and security.
- Minor internal stability improvements.

## Notes

- No functional changes.
- Recommended for all users to stay up-to-date with the latest fixes from external libraries.

---

## [2.0.23] - 2025-06-16

## Changes

- Updated dependency versions to improve compatibility and security.
- Minor internal stability improvements.

## Notes

- No functional changes.
- Recommended for all users to stay up-to-date with the latest fixes from external libraries.

---

## [2.0.22] - 2025-05-30

# forge-sql-orm v2.0.22

## Changes

- Updated dependency versions to improve compatibility and security.
- Minor internal stability improvements.

## Notes

- No functional changes.
- Recommended for all users to stay up-to-date with the latest fixes from external libraries.

---

## [2.0.21] - 2025-05-17

# forge-sql-orm v2.0.21

## 🚀 What's New

### ✨ Features

- **`nextVal` helper for SEQUENCE-based inserts**
  Enables safe and convenient use of SQL `SEQUENCE` values when inserting rows.

  ```ts
  import { nextVal } from "forge-sql-orm";

  const user = {
    id: nextVal("user_id_seq"),
    name: "user test",
    organization_id: 1,
  };

  const id = await forgeSQL.modify().insert(appUser, [user]);
  ```

- **`formatLimitOffset` utility**
  Helps safely format numeric `LIMIT` and `OFFSET` values in raw SQL queries.

  ```ts
  import { formatLimitOffset } from "forge-sql-orm";

  const result = await forgeSQL
    .select()
    .from(orderItem)
    .orderBy(asc(orderItem.createdAt))
    .limit(formatLimitOffset(10))
    .offset(formatLimitOffset(350000));

  // Generates:
  // SELECT * FROM order_item
  // ORDER BY created_at ASC
  // LIMIT 10
  // OFFSET 350000
  ```

### 🧪 Examples

- **`forge-sql-orm-example-checklist`**
  Demonstrates the use of optimistic locking in Forge SQL ORM. This example implements a checklist feature that prevents data loss during concurrent updates in Jira issues.

- **`forge-sql-orm-example-org-tracker`**
  A practical organization tracking system built with Forge SQL ORM. It showcases search, filtering, and real-time user-organization mapping.

### 📦 Dependency Updates

- Updated internal dependencies to improve compatibility and security.

## [2.0.20] - 2025-04-29

# forge-sql-orm v2.0.20

## Changes

- Updated dependency versions to improve compatibility and security.
- Minor internal stability improvements.

## Notes

- No functional changes.
- Recommended for all users to stay up-to-date with the latest fixes from external libraries.

---

## [2.0.19] - 2025-04-11

### ✨ New: Query Analysis API

A powerful new API is now available under `forgeSqlOrm.analyze()` — enabling in-depth query diagnostics and performance insights directly from your Forge app.

**Highlights:**

- `explain()` / `explainAnalyze()` — for Drizzle queries
- `explainRaw()` / `explainAnalyzeRaw()` — for raw SQL queries
- `analyzeSlowQueries()` — access to slow query logs with query plans
- `analyzeQueriesHistory()` — query history per table (Drizzle objects) with query plans
- `analyzeQueriesHistoryRaw()` — query history per table (string names) with query plans

Useful for performance tuning in TiDB, MySQL, and other compatible systems.

---

### 🛠 Deprecations

- `forgeSqlOrm.crud()` has been **deprecated** and will be removed in a future release.  
  Please migrate to `forgeSqlOrm.modify()` — the API remains the same, just with an updated name that better reflects its intent.

#### Migration Example:

```ts
// Before:
const query = forgeSqlOrm.crud().select().from(...)

// After:
const query = forgeSqlOrm.modify().select().from(...)
```

---

### 🧪 Code Quality & Fixes

- Integrated static code analyzers for improved consistency and safety
- Expanded test coverage across core components
- Minor bug fixes and internal stability improvements

## [2.0.18] - 2025-04-08

✨ New Features
SQL Hints Support: You can now add SQL hints to SELECT, INSERT, UPDATE, and DELETE queries for fine-tuned query optimization and execution behavior.

🐞 Bug Fixes
Fixed issues related to selectAlias and selectAliasDistinct that could cause incorrect alias resolution or unexpected results in some edge cases.

## [2.0.16] - 2025-04-06

### ✨ What's New

#### 1. Improved Unique Aliases in `select`

Enhanced how column aliases are generated in `select` when duplicate field names appear across different groups. Now, each field receives a unique alias to avoid collisions in the final query result.

**Example:**

```ts
forgeSqlOrm
  .select({
    group1: { name: user.name },
    group2: { name: user.name },
  })
  .from(users);
```

Previously, this could result in naming conflicts. With this update, each `name` field is uniquely aliased under the hood.

#### 2. Smarter Group Null Handling in Response

A new post-processing step ensures that when all values in a selected group are `null` (e.g., due to a `leftJoin` with no match), the entire group is returned as `null` instead of a group of `null` values.

**Example:**

```ts
forgeSqlOrm
  .select({
    group1: { name: user.name },
    group2: { name: userStatus.name },
  })
  .from(users)
  .leftJoin(userStatus, eq(userStatus.id, user.id));
```

**Before (undesired):**

```ts
{
  group2: {
    name: null;
  }
}
```

**Now (correct):**

```ts
{
  group2: null;
}
```

This leads to cleaner and more intuitive data structures when dealing with optional or missing related records.

## [2.0.13] - 2025-04-05

### 📦 CLI moved to a separate package

The CLI has been extracted from the main `forge-sql-orm` package into its own dedicated package: [`[forge-sql-orm-cli](https://www.npmjs.com/package/forge-sql-orm-cli)`](https://www.npmjs.com/package/forge-sql-orm-cli).

#### ❗ What’s changed?

Previously, you could run the CLI directly via:

```bash
npx forge-sql-orm --help
```

Now, you need to install and use the new CLI package:

```bash
npm install forge-sql-orm-cli --save-dev
npx forge-sql-orm-cli --help
```

#### 💡 Why this change?

In the previous setup, the CLI was bundled with the main package, meaning all CLI-related dependencies were included — even if you were only using the core library. Since `devDependencies` are not available during CLI execution, many of them had to be listed under regular `dependencies`, increasing the size of the package unnecessarily.

By turning the CLI into a standalone app, all CLI-specific dependencies now live in `forge-sql-orm-cli`, keeping the main `forge-sql-orm` package lightweight and focused solely on the ORM functionality.

#### 🔧 How to upgrade

If you're using the CLI, update your setup as follows:

1. **Install the new CLI package**:

   ```bash
   npm install forge-sql-orm-cli --save-dev
   ```

2. **Update your `package.json` scripts** to use the new CLI command:

   ```json
   "scripts": {
     "models:create": "forge-sql-orm-cli generate:model --output src/entities",
     "migration:create": "forge-sql-orm-cli migrations:create",
     "migration:update": "forge-sql-orm-cli migrations:update",
     "migration:drop": "forge-sql-orm-cli migrations:drop"
   }
   ```

3. **Update any references in your documentation or tooling** from:

   ```bash
   npx forge-sql-orm ...
   ```

   to:

   ```bash
   npx forge-sql-orm-cli ...
   ```

No other changes are needed — all CLI functionality remains the same, just now under a separate, focused package.

## [2.0.11] - 2025-04-03

## What's Changed

- Bump the npm_and_yarn group across 4 directories with 2 updates by @dependabot in https://github.com/vzakharchenko/forge-sql-orm/pull/13

**Full Changelog**: https://github.com/vzakharchenko/forge-sql-orm/compare/2.0.10...2.0.11

## [2.0.10] - 2025-03-29

## [2.0.8] - 2025-03-28

## [2.0.7] - 2025-03-27

## [2.0.5] - 2025-03-27
