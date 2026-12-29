# validate-latest-version

Fails a workflow when a configured Maven dependency version is not the latest
release on its current `major.minor.*` branch.

## Usage

```yaml
- uses: TwelveIterations/validate-latest-version@v1
  with:
    versionKey: balm
    artifactId: balm-common
```

For a catalog containing `balm = "26.2.0.6"`, the action queries Reposilite for
`balm-common` releases matching `26.2.*`. If Reposilite has a newer release, the
action fails. By default, the action also fails if the configured version is a
future/unreleased version or contains `-SNAPSHOT`.

## Inputs

| Name                      | Default                              | Description                                                              |
| ------------------------- | ------------------------------------ | ------------------------------------------------------------------------ |
| `rootPath`                | `.`                                  | Root path of the repository.                                             |
| `versionCatalog`          | `gradle/libs.versions.toml`          | Path to the Gradle version catalog, relative to `rootPath`.              |
| `reposiliteUrl`           | `https://maven.twelveiterations.com` | Reposilite base URL.                                                     |
| `repository`              | `releases`                           | Reposilite release repository.                                           |
| `snapshotRepository`      | `snapshots`                          | Reposilite snapshot repository.                                          |
| `groupId`                 | `net.blay09.mods`                    | Maven group id to search.                                                |
| `versionKey`              | Required                             | Version catalog key to check.                                            |
| `artifactId`              | Required                             | Maven artifact id to search.                                             |
| `rejectIfNotDeclared`     | `true`                               | Fail when the version key is not declared in the catalog.                |
| `rejectOnFutureVersion`   | `true`                               | Fail when the configured version is newer than the latest Maven release. |
| `rejectOnSnapshotVersion` | `true`                               | Fail when the configured version contains `-SNAPSHOT`.                   |

When `rejectOnSnapshotVersion` is `false` and the configured version contains
`-SNAPSHOT`, the action checks both repositories. Release versions always use
only the release repository.

## Custom Dependencies

Run the action once per dependency:

```yaml
- uses: TwelveIterations/validate-latest-version@v1
  with:
    versionKey: balm
    artifactId: balm-common

- uses: TwelveIterations/validate-latest-version@v1
  with:
    versionKey: shogi
    artifactId: shogi-common
```

## Outputs

| Name      | Description                                |
| --------- | ------------------------------------------ |
| `success` | Whether the configured version is current. |
| `result`  | JSON checked dependency version result.    |

## Development

```bash
npm install
npm test
npm run bundle
```
