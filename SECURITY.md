# Security Policy

## Supported Versions

We are committed to fixing security vulnerabilities in the latest stable release of each published package from this repository.

| Version | Supported          |
| ------- | ------------------ |
| 3.x.x   | :white_check_mark: |
| 2.x.x   | :white_check_mark: |
| < 2.0.0 | :x:                |

## Scope

### In scope

Security vulnerabilities in the npm packages published from this repository:

- `forge-sql-orm` (core ORM)
- `forge-sql-orm-extra` (extended ORM — global cache, Rovo)
- `forge-sql-orm-cli` (schema/migration CLI — a local development tool, see out-of-scope item 4)

This includes cases where the library itself produces unsafe SQL from values passed through its documented parameterized APIs, and flaws in how this repository's own code uses third-party libraries.

### Out of scope

The following are **not** treated as vulnerabilities in this project:

1. **Vulnerabilities in third-party dependencies**, such as `drizzle-orm`, `@forge/sql`, `@forge/api` and their transitive dependencies. Please report them to their maintainers (for example, the [Drizzle ORM](https://github.com/drizzle-team/drizzle-orm/security) project or [Atlassian](https://www.atlassian.com/trust/security/bug-bounty) for Forge packages). We keep our dependencies up to date and release an update once a fixed version is available, on a best-effort basis.

2. **Misuse of raw or trusted-input APIs.** Developers are expected to use the parameterized query builder and `sql` template values of `drizzle-orm`. Passing untrusted input to the following is the responsibility of the application developer:
   - raw SQL APIs such as `execute()` with string arguments, the deprecated `fetch().executeRawSQL` / `fetch().executeRawUpdateSQL` and the `EXPLAIN` / analysis helpers, which take a ready SQL string;
   - `sql.raw(...)` and helper arguments documented as trusted SQL fragments or keywords (for example `cast` / `convert` types and charsets, sequence names, raw vector expressions, date unit keywords, aliases);
   - SQL, identifiers or configuration built by string concatenation or interpolation in application code.

3. **Cache retention behavior of Forge KVS.** The global cache in `forge-sql-orm-extra` stores entries in Forge KVS, which does not remove expired entries immediately. Every cache read checks that the entry has not expired, and the actual eviction follows the Forge KVS documentation (plus the optional scheduled cleanup trigger). Expired data staying in KVS for some time, or any other behavior of the Forge KVS platform itself, is not a vulnerability here. Please report platform issues to Atlassian.

4. **`forge-sql-orm-cli` with an already compromised local environment.** The CLI trusts the developer's own configuration and database, so issues that require an attacker to already control the local environment, the CLI configuration or the connected database schema are out of scope.

5. **The `examples/` directory.** These applications demonstrate the API, are not production code and are not published to npm. They use local development defaults (for example the `.env.example` files) and are not hardened. You are welcome to report issues found only there as regular issues or pull requests. If an example reveals a flaw in a published package, please report that flaw as described below.

## Reporting a Vulnerability

**Please DO NOT report security vulnerabilities through public GitHub issues.**

If you believe you have found a security vulnerability in any of the in-scope packages above, please report it privately in one of two ways:

1. **GitHub private vulnerability reporting (preferred):** [Report a vulnerability](https://github.com/forge-sql-orm/forge-sql-orm/security/advisories/new). The report stays private, and you are added as a collaborator on the draft security advisory.
2. **Email:** **vaszakharchenko@gmail.com**

### What to include in your report

To help us reproduce and resolve the issue faster, please include:

- the affected package and version (`forge-sql-orm`, `forge-sql-orm-extra` or `forge-sql-orm-cli`);
- a description of the issue and its impact;
- **a proof of concept (PoC)**, ideally a minimal code snippet or test that reproduces the problem — strongly appreciated;
- **a suggested fix or patch** — also strongly appreciated, and it will significantly speed up the resolution, since this project has a single maintainer.

Neither a PoC nor a fix is strictly required: a clear description is enough for us to start investigating.

### Our Security Pledge

1. **Response:** We will acknowledge your report within **7 days**. This project is maintained by a single person, so if the maintainer is unavailable (for example during holidays or time off), we will tell you in advance where possible.
2. **Investigation:** We will investigate the issue and keep you updated on the progress.
3. **Fix:** Within **30 days** of your report we will either release a fix or send you a status update with the reason for the delay and an expected date. Once the vulnerability is confirmed, we will release a patch as quickly as possible.
4. **Disclosure:** We will not disclose the issue publicly until a fix is available.
5. **Credit:** With your consent, we will credit you in the release notes, CHANGELOG and the GitHub Security Advisory for a confirmed vulnerability. Let us know if you prefer to remain anonymous.

## Disclosure of Vulnerabilities

Confirmed vulnerabilities in the in-scope packages are published publicly once a fix is available, so that consumers can find out whether they are affected:

- **GitHub Security Advisory** in this repository ([Security Advisories](https://github.com/forge-sql-orm/forge-sql-orm/security/advisories)). Each advisory lists the affected package and versions, the patched version, a description of the impact and how to tell whether you are affected, and mitigation or upgrade instructions. A CVE identifier is requested through GitHub for confirmed vulnerabilities.
- **[CHANGELOG.md](CHANGELOG.md) and GitHub Release notes** of the fixed version, under the "🔒 Security" heading.
- **npm deprecation notice** on affected versions when upgrading is the only mitigation.

Status: no vulnerabilities have been reported or published for this project so far (the Security Advisories list is empty).

The project's own threat analysis is in [SECURITY_ASSESSMENT.md](SECURITY_ASSESSMENT.md).

Thank you for helping keep Forge SQL ORM safe!
