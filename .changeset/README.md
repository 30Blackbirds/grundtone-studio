# Changesets

Only used to tag versions. After a merge to `main`, `sdk-release.yml` runs `changeset tag`, which
makes a git tag for each version that has none. Nothing is published to npm.

Do not add a changeset for `@grundtone/saas-client`: its version is also the version of the files
Studio serves, so it is set by hand in the pull request that changes the code. See "Tags + releases"
in [CONTRIBUTING.md](../CONTRIBUTING.md).

The studio app (`apps/studio/`) is released as a Docker image and is under `ignore` in
`config.json`.
