# Releasing RunCount

Publishing a `vX.Y.Z` GitHub Release fans out three deployments in parallel:

| Target       | Output                                     |
| ------------ | ------------------------------------------ |
| Web          | S3 + CloudFront (`runcount.rbios.net`)     |
| iOS / iPadOS | TestFlight                                 |
| Android      | Google Play internal testing track (draft) |

End-to-end takes ~10 minutes from `gh release create` to all three artifacts uploaded.

## Mac runner access

Require maintainer approval for all outside contributors on fork PRs. Review workflow edits before approving any run. The dedicated label routes work to the signing Mac but provides no access control. Only the TestFlight workflow should target that runner. Manual jobs require main. Published releases can build from the release tag. Use the diagnostic option below for signing checks without uploading.

## Cutting a release

```sh
gh release create vX.Y.Z --generate-notes
```

Or via the GitHub UI: Releases → Draft a new release → tag `vX.Y.Z` → Publish.

The three workflows fire in parallel:

- [deploy.yml](.github/workflows/deploy.yml) — web → S3 + CloudFront (~3 min)
- [google-play.yml](.github/workflows/google-play.yml) — Android → Play internal track (~4 min on `ubuntu-latest`)
- [testflight.yml](.github/workflows/testflight.yml) — iOS → TestFlight (~7 min on the self-hosted Mac runner, plus Apple post-processing)

`workflow_dispatch` works the same way — versions are derived from the latest tag via `git describe` unless a `marketing_version` input is supplied. The dispatch ref is the source that gets built, so use `main` when recovering a mobile build after web/design changes landed after the last release tag.

## Versioning

- **Marketing version** comes from the release tag (e.g. `v1.2.3` → `1.2.3`).
- **Build number / `versionCode`** comes from `${{ github.run_number }}` — monotonically increasing per repo run, satisfies App Store Connect and Play Store uniqueness rules.
- iOS `Info.plist` uses `$(MARKETING_VERSION)` / `$(CURRENT_PROJECT_VERSION)` placeholders; the workflow passes both as `xcodebuild archive` build settings rather than editing Info.plist (which would be clobbered at archive time).
- Android `build.gradle` reads `ANDROID_VERSION_NAME` / `ANDROID_VERSION_CODE` from the environment, with sane defaults for local builds.

## One-time setup (all done for runcount as of 2026-05-10)

### Project

- Capacitor 8 scaffolded with `appId: net.rbios.runcount`, iOS + Android projects added.
- iOS: `TARGETED_DEVICE_FAMILY = "1,2"` (iPhone + iPad), `IPHONEOS_DEPLOYMENT_TARGET = 15.0`, `DEVELOPMENT_TEAM = U4L88W98BS`, `ITSAppUsesNonExemptEncryption = false` in `Info.plist`.
- Capacitor configured with `ios.packageManager = "SPM"`.

### Self-hosted Mac runner (percolator)

- Registered on `rjmette/runcount` with labels `[self-hosted, macOS, runcount-testflight]` (separate runner directory from tiny-tanks; both coexist).
- Xcode 26+ with iOS platform support installed.
- Running as a launchd service; LaunchAgent plist has `SessionCreate` removed so codesign can reach the login keychain.
- The shared runner stores the distribution identity in `beenbot-signing.keychain-db`.
  RunCount unlocks it with the existing runner-local credential file before signing
  and locks it after the job. An unlocked login keychain only provides the development identity.
  `scripts/prepare-ios-signing.sh` supports `IOS_SIGNING_KEYCHAIN_PATH` and
  `IOS_SIGNING_PASSWORD_FILE` overrides if the runner storage layout changes.

### Apple

- Apple Developer Program membership active; the PLA and Paid/Free Apps agreements must remain in effect for export.
- App Store Connect API key (Admin role) reused from prior tiny-tanks setup — keys are account-wide.
- App record exists in App Store Connect under bundle id `net.rbios.runcount`.
- **Xcode Cloud workflow deactivated** in App Store Connect → Xcode Cloud → Manage Workflows (it ran in parallel with our GitHub Actions pipeline and kept failing because it doesn't run `npm ci` + `cap sync` before `xcodebuild`).

### Google

- Play Developer account verified.
- App created in Play Console under package `net.rbios.runcount`.
- Google Cloud project `rbios-play` with the Play Developer API enabled.
- Service account `rbios-play-publisher@rbios-play.iam.gserviceaccount.com` granted Play Console access for RunCount (View app information, Release apps to testing tracks, Manage testing tracks and edit tester lists; no production access).
- **No manual AAB seed required** — the Play Developer API now accepts the first upload for a new package directly. (Older docs say otherwise; that's stale.)

### Android signing keystore

- Generated as `~/private_keys/runcount-release.jks` with alias `runcount`, `chmod 600`. Backed up to 1Password with both passwords and the `.jks` file as an attachment. **Losing either ends RunCount's ability to update on Play Store forever.**

### GitHub secrets

```
APP_STORE_CONNECT_API_KEY           # contents of the .p8 file
APP_STORE_CONNECT_API_KEY_ID        # 10-char ID
APP_STORE_CONNECT_API_ISSUER_ID     # UUID

KEYSTORE_BASE64                     # base64 of runcount-release.jks
KEYSTORE_PASSWORD
KEY_ALIAS
KEY_PASSWORD
GOOGLE_PLAY_SERVICE_ACCOUNT_JSON    # the service-account JSON contents

# already present for the web deploy
AWS_ACCESS_KEY_ID
AWS_SECRET_ACCESS_KEY
VITE_SENTRY_DSN
```

Production web, iOS, and Android builds compile with the production Cognito/API
values defined in the GitHub Actions workflows.

Sanity check: `gh secret list` should show fresh timestamps for all of the above.

## Testing the install

### iOS (TestFlight)

1. Testers managed in App Store Connect → TestFlight → Internal Testing → Dev Team group (currently includes `ryan.mette@icloud.com` — note the Apple ID is the iCloud one, not the gmail one).
2. Install the TestFlight app on iOS device, sign in with that Apple ID.
3. Build appears within ~10 min of upload (after Apple processing). If the new build doesn't show as an update, **force-quit and relaunch TestFlight** — sometimes the in-app list is cached. Make sure new tag versions monotonically increase past the highest existing TestFlight marketing version, otherwise TestFlight won't surface it as an update.

### Recovering TestFlight delivery

When a release tag predates a web or mobile design change, do not rerun that old
release for parity verification. Dispatch `testflight.yml` from `main` and set
`marketing_version` to a new monotonically increasing version (for example,
`1.0.5`); the build number defaults to the GitHub Actions run number. The
workflow verifies that Capacitor copied the exact production web bundle into
the iOS project before archiving.

### Unattended iOS signing on percolator

The runner needs both the correct launchd session and access to the distribution
keychain. Removing `SessionCreate` from the runner LaunchAgent remains necessary;
it does not unlock a separate signing keychain.

On November 5, 2026, the archive succeeded but export failed while re-signing
`Capacitor.framework` with `errSecInternalComponent`. A retry waited roughly
14 minutes before reporting the same error. Runner diagnostics confirmed:

- `SessionCreate` was still absent from the RunCount LaunchAgent.
- The `login` keychain was unlocked but contained only the development identity.
- The distribution identity was in the locked `beenbot-signing` keychain, which
  appeared first in the user keychain search list.
- A disposable signing probe failed while that keychain was locked and succeeded
  without interaction after the workflow unlocked it.

The fix is in [prepare-ios-signing.sh](scripts/prepare-ios-signing.sh), called by
[testflight.yml](.github/workflows/testflight.yml) before building the archive.
It reads the existing runner-local credential without logging it and unlocks the
distribution keychain. The workflow locks that keychain again during cleanup,
including when a later build or upload step fails.

| Purpose                | Default runner-local path                                         |
| ---------------------- | ----------------------------------------------------------------- |
| Distribution keychain  | `$HOME/Library/Keychains/beenbot-signing.keychain-db`             |
| Keychain password file | `$HOME/.config/beenbot/credentials/ios-signing-keychain-password` |

The password file is provisioned on the Mac; its contents are never committed or
printed. No additional GitHub secret or interactive Mac password entry is needed
for the existing setup. If the storage layout changes, set
`IOS_SIGNING_KEYCHAIN_PATH` and `IOS_SIGNING_PASSWORD_FILE` in the workflow
environment to point to the provisioned files. The helper must run as the runner
account (`zeroadmin`), with permission to read both files.

For future failures:

1. Check the failed step and log. An archive that succeeds followed by an export
   signing error can indicate distribution-key access; the error alone does not
   prove the login keychain is locked or its password is wrong.
2. When no other job is using the shared distribution keychain, run the diagnostic:

   ```sh
   gh workflow run testflight.yml --ref main -f diagnose_only=true
   gh run list --workflow testflight.yml --limit 1
   gh run view <run-id> --log
   ```

   This workflow unlocks the existing keychain, reports selected LaunchAgent and
   keychain metadata, signs disposable files, and locks the keychain afterward.
   It does not export private keys or change key-access permissions. Confirm that
   the distribution keychain reports `unlocked: true` during the probe and that
   each distribution probe reports `sign_exit: 0`; diagnostic job success alone
   is not proof that signing worked.

3. If the helper reports missing files, restore the intended runner-local keychain
   and credential provisioning. If unlock or the probe fails, investigate that
   keychain's credential and signing-key access before rebuilding. Do not reset or
   delete the login keychain, regenerate certificates, or ask for a Mac password
   merely because export reports `errSecInternalComponent`.
4. Dispatch the corrected workflow from `main` with the intended marketing version:

   ```sh
   gh workflow run testflight.yml --ref main -f marketing_version=1.0.7
   gh run list --workflow testflight.yml --limit 1
   gh run view <run-id> --log
   ```

   Replace `1.0.7` with the intended version for a future release. A fresh dispatch
   uses a new build number. Rerunning an old release run continues to use its old
   workflow revision, so it will not pick up a newly committed signing fix.

5. Verify `Uploaded App`, `EXPORT SUCCEEDED`, and successful keychain cleanup.
   TestFlight availability follows Apple's processing; successful upload does not
   mean processing has already finished.

The keychain is shared with other projects on percolator. Avoid overlapping signing
jobs: one project's cleanup can lock it while another project is still signing.

Verified recovery: [iOS 1.0.7, build 14](https://github.com/rjmette/runcount/actions/runs/42168135674)
uploaded successfully without interaction, and keychain cleanup succeeded.
The fix is committed as `0f42467` (issue #146).

If export reports `FORBIDDEN.REQUIRED_AGREEMENTS_MISSING_OR_EXPIRED`, the
workflow will mark the run as an Apple agreement blocker and preserve the
export log as an artifact. An account holder must bring the required agreement
back into effect in App Store Connect → Business before the workflow can upload
anything; there is no code or workflow bypass for that account action.

### Android (Internal testing track)

1. Testers managed in Play Console → RunCount → Test and release → Internal testing → **Testers** tab → `RunCount Internal Testers` email list (currently `ryan.mette@gmail.com`); list is checkboxed to apply to the track.
2. One-time tester opt-in URL: https://play.google.com/apps/internaltest/4701580677381473357 — open on Android device (Play Store app, not Play Console app), tap **Become a tester** → **Download it on Google Play**. After that initial opt-in, future releases just appear as updates in Play Store.

Internal-test apps are not findable via Play Store search. Deep link:

```
https://play.google.com/store/apps/details?id=net.rbios.runcount
```

The upload script tries `status: 'completed'` first (auto-rolls out to internal testers, no Play Console click required). While the app is still in Play Console draft state the API rejects that, so the script automatically falls back to `status: 'draft'` and logs a message telling you to promote it manually via Play Console → Internal testing → Edit release → Save and publish. Once you complete the Play Console store-listing tasks (privacy policy, content rating, screenshots) and the app exits draft state, the `completed` path starts working automatically — no workflow change required.

## Common gotchas

See the upstream SOP for the full table — the highlights:

| Symptom                                                                                                      | Fix                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| TestFlight build shows wrong version                                                                         | Already fixed: workflow passes `MARKETING_VERSION=` / `CURRENT_PROJECT_VERSION=` on `xcodebuild archive` rather than editing Info.plist.                                                                                                           |
| "Missing Compliance" blocks TestFlight build from reaching testers                                           | Already fixed: `ITSAppUsesNonExemptEncryption=false` in Info.plist.                                                                                                                                                                                |
| `error: PLA Update available` during archive                                                                 | Apple updated the PLA — re-accept at developer.apple.com/account.                                                                                                                                                                                  |
| `403 FORBIDDEN.REQUIRED_AGREEMENTS_MISSING_OR_EXPIRED` during upload                                         | The workflow reports an Apple agreement blocker and uploads the export log; an account holder must bring the required agreement back into effect in App Store Connect → Business, then rerun the workflow.                                         |
| `codesign ... errSecInternalComponent` during archive or export                                              | Follow [Unattended iOS signing on percolator](#unattended-ios-signing-on-percolator): verify the LaunchAgent session and the dedicated distribution keychain. Unlocking the login keychain alone is insufficient.                                  |
| Play upload fails with "Service account JSON length: 0 chars"                                                | `gh secret set < file` silently failed — re-pipe and verify `gh secret list` timestamp.                                                                                                                                                            |
| Tester opt-in URL says "App not available"                                                                   | Tester not on the email list, list not checkboxed on the release, or release still in Draft.                                                                                                                                                       |
| New TestFlight build doesn't surface as an update on the phone                                               | Marketing version must monotonically increase past the highest existing TestFlight version. Going down (e.g. 1.0 → 0.1.0) still installs but won't show as an update — force-quit and relaunch TestFlight to see it under its own version section. |
| iOS build fails with `CFBundleShortVersionString must be composed of one to three period-separated integers` | The release tag had a prerelease suffix (e.g. `v0.1.0-rc1`). [.github/workflows/testflight.yml](.github/workflows/testflight.yml) now strips the suffix automatically.                                                                             |
