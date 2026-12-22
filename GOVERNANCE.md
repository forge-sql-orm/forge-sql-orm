# Governance

Forge SQL ORM is a small open-source project with a single maintainer. This file lists the people who have access to sensitive resources and describes the roles and responsibilities in the project.

## Project members with access to sensitive resources

| Member                                            | Role                                         | Access                                                                                                                                                                                       |
| ------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Vasyl Zakharchenko ([@vzakharchenko][maintainer]) | Maintainer, owner of the GitHub organization | Admin on the `forge-sql-orm` GitHub organization and repository; repository secrets and Actions settings; npm publishing (trusted publishing from the release workflow); security advisories |

No other person has write or admin access to the repository, the GitHub organization, repository secrets or the npm packages. This list is updated whenever access changes.

[maintainer]: https://github.com/vzakharchenko

Access safeguards:

- Two-factor authentication is required for all members of the GitHub organization.
- The organization base permission is `read`; new collaborators get no write access by default.
- `master` is protected: changes need a pull request and passing status checks, and the rules apply to administrators too.
- Releases are published only from the release workflow (npm provenance, Sigstore-signed assets); see [RELEASING.md](RELEASING.md).

## Roles and responsibilities

### Users and contributors

Anyone can use the project under the [MIT license](LICENSE), report bugs and ideas through [GitHub Issues](https://github.com/forge-sql-orm/forge-sql-orm/issues), and propose changes through pull requests. Contributors follow [CONTRIBUTING.md](CONTRIBUTING.md) and the [Code of Conduct](CODE_OF_CONDUCT.md) and certify the DCO for each contribution. Contributors have no write access to the repository.

### Maintainer

The maintainer is responsible for:

- deciding the scope and direction of the project (see [REQUIREMENTS.md](REQUIREMENTS.md)) and accepting or rejecting changes;
- reviewing pull requests and resolving every comment of the automated review tools (see the Pull Request Review Policy in [CONTRIBUTING.md](CONTRIBUTING.md));
- publishing releases and keeping the [CHANGELOG](CHANGELOG.md) accurate;
- handling vulnerability reports as described in [SECURITY.md](SECURITY.md), including the response times stated there;
- keeping dependencies, CI and repository security settings up to date;
- enforcing the Code of Conduct.

### Security contact

The maintainer is also the security contact. Reports go through GitHub private vulnerability reporting or the email address in [SECURITY.md](SECURITY.md).

## Decision making

Decisions are made by the maintainer, in the open where possible: in issues and pull requests. Breaking changes are announced in the CHANGELOG and follow Semantic Versioning.

## Becoming a maintainer

The project does not currently have a succession plan beyond this file. A contributor with a sustained record of high-quality contributions may be invited as a maintainer. In that case this file, the organization permissions and the npm access are updated together.
