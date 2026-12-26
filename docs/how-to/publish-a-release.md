# Publish a release

Publishing makes a version available to everyone and offers it to Mac apps that [check for updates](update-the-mac-app.md). For a private test build, a [release candidate](../releases.md) is enough.

1. **Choose the version.** Choose a version higher than both the current source version and the last published version. The example uses a hypothetical next candidate. Write the introduction in a file and preview the change. The task carries entries from **Unreleased** into the new section. Add `--apply` to make it.

   ```bash
   mise run release:prepare -- --version 1.0.0-rc.3 --notes notes.md
   ```

2. **Merge it.** Check the new section in `CHANGELOG.md`. Its text becomes the release notes and is shown in the app.
3. **Build and test.** Run the **Release** workflow on `main`, then install and try the `release-candidate` artifact.
4. **Draft the release.** Run the **Publish** workflow with the ID of the run you tested.

   ```bash
   gh workflow run publish.yml --ref main -f run-id=123456789
   ```

5. **Publish the draft.** Review it under **Releases** and choose **Publish release**. Leave **Set as a pre-release** off, even for a version such as `1.0.0-rc.2`. Installed apps read the latest full release and ignore pre-releases.

Nothing is offered to anyone before step 5. The Publish workflow refuses a run that failed, was not on `main` or already has a release.

## Withdraw a release

Delete the release on GitHub, or publish a fixed version with a higher number. Apps that already updated stay on the version they have, because the app never installs a lower one.

## The signing key

Mac updates are signed with a key that belongs to this project. It is separate from Apple signing. The app contains the public half and rejects anything else.

- The private key and its password are secrets of the `release` environment, which only `main` can use. Only the signing step receives them.
- Keep a copy of both outside GitHub. GitHub does not show secrets again.
- If the key is lost, installed apps cannot be updated. People then have to install a version with a new key by hand.
- If the key leaks, replace it in the environment and in `apps/desktop/src-tauri/tauri.conf.json`, and publish a new version. Existing apps still trust the old key until they are replaced by hand.
