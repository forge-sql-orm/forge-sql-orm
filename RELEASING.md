# Releasing

How to publish a new version of `forge-sql-orm`, `forge-sql-orm-extra` and `forge-sql-orm-cli` to npmjs.com.

> **Short version:** run the [`Release`](.github/workflows/release.yml) workflow from `master` and enter the version.
> Everything else (version bump, CHANGELOG, publishing with provenance, SBOMs, signatures, GitHub release, pull request) is automatic.

## One-time setup

On npmjs.com, for **each** of the three packages: _Settings → Trusted Publisher → GitHub Actions_, with

- organization/user: `forge-sql-orm`
- repository: `forge-sql-orm`
- workflow filename: `release.yml`
- environment name: `npm-publish`

The publishing jobs run in the `npm-publish` GitHub environment (Settings → Environments). If it has required reviewers, approve the pending deployments in the workflow run (**Review deployments**): once for `core` and once for `dependents`.

The workflow also needs the `AUTOUPDATE_PAT` repository secret (already used by `Dependency autoupdate`) to push the release branch and open the pull request, so that CI runs on it.

## Release steps

### 1. Prepare

1. Make sure `master` is green and the pending dependency PRs of the scheduled `Dependency autoupdate` workflow are merged (or start it manually: **Actions → Dependency autoupdate → Run workflow**).
2. Make sure `CHANGELOG.md` on `master` has a `## [X.Y.Z] - NEXT_RELEASE` section for the version you are going to release, with the release notes.

### 2. Run the workflow

**Actions → Release → Run workflow**, branch **`master`**:

- **version:** `X.Y.Z` (for example `2.2.10`)
- **prerelease:** leave unticked for a normal release. For a release candidate, enter `X.Y.Z-rc.1` and tick it: it is published to the `next` dist-tag (it does not replace `latest`), `CHANGELOG.md` is not touched, the GitHub release only says it is a release candidate of `X.Y.Z`, and no pull request is opened.

With the GitHub CLI:

```bash
gh workflow run release.yml --ref master -f version=X.Y.Z
# release candidate:
gh workflow run release.yml --ref master -f version=X.Y.Z-rc.1 -f prerelease=true
```

### 3. What the workflow does

| Job              | What it does                                                                                                                                                                                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `prepare`        | checks the version is free, creates branch `release/X.Y.Z`, sets the version in the three `package.json` files, puts today's date into `CHANGELOG.md` and adds a new `NEXT_RELEASE` section for the next patch version, runs license, knip, lint, build and tests, pushes the branch |
| `core`           | publishes `forge-sql-orm`                                                                                                                                                                                                                                                            |
| `dependents`     | waits until core is visible on npm, points `forge-sql-orm-cli` / `forge-sql-orm-extra` at the released core, then builds, tests and publishes both                                                                                                                                   |
| `github-release` | creates `SHA256SUMS.txt`, signs everything with Sigstore, creates the GitHub release (tag `X.Y.Z`, notes taken from `CHANGELOG.md`) and attaches the assets                                                                                                                          |
| `finalize`       | opens a pull request `release/X.Y.Z` → `master` with the version bump and enables auto-merge; once it is merged and all three packages are visible on npm, starts `Dependency autoupdate` (replaces running `./autoupdate.sh` by hand)                                               |

It takes about 10–15 minutes (the `dependents` job polls npm until core is visible).

### 4. Verify

```bash
npm view forge-sql-orm version
npm view forge-sql-orm-cli version
npm view forge-sql-orm-extra version
```

- The npm package pages show a **Provenance** badge.
- The release contains, for each package, the `.tgz`, `.spdx.json` and `.cdx.json` files plus `SHA256SUMS.txt`, each with a `.sigstore.json` signature bundle.
- Check that the `release/X.Y.Z` pull request was merged (resolve any bot comments if auto-merge is waiting).
- Optionally verify a signature:

  ```bash
  cosign verify-blob forge-sql-orm-X.Y.Z.tgz \
    --bundle forge-sql-orm-X.Y.Z.tgz.sigstore.json \
    --certificate-identity "https://github.com/forge-sql-orm/forge-sql-orm/.github/workflows/release.yml@refs/heads/master" \
    --certificate-oidc-issuer https://token.actions.githubusercontent.com
  ```

## If something fails

- **`prepare` failed** (version or tag already exists, CHANGELOG section missing or already dated, failing tests): nothing was published. Fix the cause (delete a stale `release/X.Y.Z` branch if needed) and run the workflow again.
- **A later job failed** (network, npm outage, npm still propagating core): open the run and click **Re-run failed jobs**. Publishing is idempotent: a package that is already on npm is not published again, its published tarball is used for the assets.
- **Never reuse a version that was already published to npm**; release the next patch version instead.

## Related workflows

- `Weekly GitHub Packages` publishes snapshots of `master` to GitHub Packages. It is independent of releases.
- `Dependency autoupdate` keeps dependencies current; for stable releases the release workflow starts it automatically (best effort: if `AUTOUPDATE_PAT` may not run workflows or the PR is not merged within 90 minutes, a warning is logged and you start it manually). After a release it refreshes the `forge-sql-orm-cli` / `forge-sql-orm-extra` lockfiles to the released core.
