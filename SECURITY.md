# Security Policy

## Supported Versions

We are committed to fixing security vulnerabilities in the latest stable release of each published package from this repository.

| Version | Supported          |
| ------- | ------------------ |
| 2.x.x   | :white_check_mark: |
| < 2.0.0 | :x:                |

**In scope:** npm packages published from this repository:

- `forge-sql-orm` (core ORM)
- `forge-sql-orm-extra` (extended ORM — global cache, Rovo)
- `forge-sql-orm-cli` (schema/migration CLI — a local development tool; it trusts the
  developer's own configuration and database, so issues that require an attacker to already
  control the local environment, the CLI configuration or the connected database schema are out of scope)

**Out of scope:** vulnerabilities in third-party dependencies, such as `drizzle-orm`, `@forge/sql`, `@forge/api` and their transitive dependencies. We are not responsible for security issues in these libraries; please report them to their respective maintainers (for example, the [Drizzle ORM](https://github.com/drizzle-team/drizzle-orm/security) project or [Atlassian](https://www.atlassian.com/trust/security/bug-bounty) for Forge packages). We keep our dependencies up to date, and will release an update once a fixed version of an affected dependency is available, but this is done on a best-effort basis. Vulnerabilities in how this repository's own code uses those libraries remain in scope.

**Also out of scope: misuse of raw or trusted-input APIs.** `forge-sql-orm` and `forge-sql-orm-extra` build on `drizzle-orm`, and developers are expected to use its parameterized query builder and `sql` template values. The following are _not_ vulnerabilities in this project when untrusted input reaches them:

- raw SQL APIs such as `executeRawSQL`, `executeRawUpdateSQL` and the `EXPLAIN` / analysis helpers, which take a ready SQL string;
- `sql.raw(...)` and helper arguments that are documented as trusted SQL fragments or keywords (for example `cast` / `convert` types and charsets, sequence names, raw vector expressions, date unit keywords, aliases);
- SQL, identifiers or configuration built by string concatenation or interpolation in application code.

Validating and escaping user input before passing it to these APIs is the responsibility of the application developer. Cases where the library itself produces unsafe SQL from values passed through its documented parameterized APIs remain in scope.

**Also out of scope: cache retention behavior of Forge KVS.** The global cache in `forge-sql-orm-extra` stores entries in Forge KVS, which does not remove expired entries immediately. To avoid serving stale data, every cache read checks that the entry has not expired, and the actual eviction of expired entries follows the Forge KVS documentation (plus the optional scheduled cleanup trigger). Expired data remaining in KVS storage for some time, or any other behavior of the Forge KVS platform itself, is not a vulnerability in this project. Please report platform issues to Atlassian.

## Reporting a Vulnerability

**Please DO NOT report security vulnerabilities through public GitHub issues.**

If you believe you have found a security vulnerability in any of the packages above, please report it privately in one of two ways:

1. **GitHub private vulnerability reporting (preferred):** [Report a vulnerability](https://github.com/forge-sql-orm/forge-sql-orm/security/advisories/new). The report stays private, and you are added as a collaborator on the draft security advisory.
2. **Email:** **vaszakharchenko@gmail.com**

### Our Security Pledge:

1. **Response:** This project is maintained by a single person, so we cannot promise a strict SLA. We will do our best to acknowledge your report within a few days (usually within 48 hours), and will let you know if it takes longer, for example during holidays or time off.
2. **Investigation:** We will investigate the issue and keep you updated on the progress.
3. **Fix:** Once the vulnerability is confirmed, we will release a patch as quickly as possible.
4. **Disclosure:** We will not disclose the issue publicly until a fix is available.
5. **Credit:** With your consent, we will credit you in the release notes, CHANGELOG and the GitHub Security Advisory for a confirmed vulnerability. Let us know if you prefer to remain anonymous.

Thank you for helping keep Forge SQL ORM safe!
