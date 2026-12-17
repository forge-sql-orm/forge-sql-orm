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

## Reporting a Vulnerability

**Please DO NOT report security vulnerabilities through public GitHub issues.**

If you believe you have found a security vulnerability in any of the packages above, please report it privately in one of two ways:

1. **GitHub private vulnerability reporting (preferred):** [Report a vulnerability](https://github.com/forge-sql-orm/forge-sql-orm/security/advisories/new). The report stays private, and you are added as a collaborator on the draft security advisory.
2. **Email:** **vaszakharchenko@gmail.com**

### Our Security Pledge:

1. **Response:** We will acknowledge your report within 48 hours.
2. **Investigation:** We will investigate the issue and keep you updated on the progress.
3. **Fix:** Once the vulnerability is confirmed, we will release a patch as quickly as possible.
4. **Disclosure:** We will not disclose the issue publicly until a fix is available.
5. **Credit:** With your consent, we will credit you in the release notes, CHANGELOG and the GitHub Security Advisory for a confirmed vulnerability. Let us know if you prefer to remain anonymous.

Thank you for helping keep Forge SQL ORM safe!
