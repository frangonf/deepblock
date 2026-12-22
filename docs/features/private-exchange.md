# Private exchange preview

Use Settings → Encrypted transfer on a trusted device with Web Crypto. Choose a long random passphrase and keep a separate backup. There is no recovery key. Only share the passphrase through a separate trusted channel. The file itself reveals the format version, content type and approximate size.

## Carry a task

The web build also contains /capture.html. Open it from a trusted secure origin on a phone. To self-host the page serve the built capture.html, favicon and assets directory as static files over HTTPS. It has no planning API dependency. Once loaded, enter text offline or use your device keyboard’s dictation according to its privacy settings. The application does not request microphone access. Download an encrypted file and transfer it to another computer through a channel of your choice.

Open the file with the same passphrase in Settings. Review the text and accept the task. Reopening an identical capture while the task exists preserves its local state. A conflicting label is rejected. Deleting a task and explicitly importing it again recreates it. No calendar entries are created.

## Carry a dataset

Save an encrypted snapshot of up to 10 MiB. This wraps a standard portable bundle, including saved notes and configuration. It excludes local observations and unsaved drafts. On the destination open the file in Encrypted transfer. Compare counts and affected notes before explicitly approving a full replacement. Independent edits require manual reconciliation. Keep copies of both datasets. A preview sends the decrypted bundle to the local planning server for validation and normal recovery handling.

## Format and review

Version 1 uses Web Crypto with PBKDF2-HMAC-SHA256 at [600,000 iterations](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2), a fresh random 16-byte salt, AES-256-GCM and a fresh random [12-byte IV](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) per file. The authenticated additional data binds the version and kind. The envelope stores salt, IV and ciphertext with tag as base64. This is experimental code. It has no independent security audit, sender verification, automatic synchronization, revocation or replay protection for snapshots. It does not encrypt the live database.

## Optional personal capture inbox

For asynchronous task delivery, run `mise exec -- node scripts/inbox.ts` separately. It binds to 127.0.0.1 port 8021 and only handles small encrypted captures. The service needs these environment variables supplied at launch.

| Variable                | Value                                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------------------------ |
| DEEPBLOCK_INBOX_DIR     | An empty private directory outside the repository used only by the inbox                               |
| DEEPBLOCK_INBOX_TOKEN   | A random 32-byte token encoded as 64 lowercase hex characters, separate from the encryption passphrase |
| DEEPBLOCK_INBOX_ORIGINS | A comma-separated list of exact trusted client origins, without trailing slashes                       |

For remote access, use a trusted HTTPS reverse proxy for /inbox and /inbox/{id} with request limits. Allow GET, POST, DELETE and OPTIONS. Keep the planning API on loopback. Keep tokens out of URLs, logs and source control. The optional service has a single access token. Anyone with it can read, add and remove encrypted files. Rotate it by updating the environment and restarting the service. Store trusted client code separately from an untrusted file host.

On the capture page enter the task and passphrase. Under Optional self-hosted inbox enter the HTTPS origin and separate token, then choose Send encrypted task. The page returns a file identifier. In Settings enter the same passphrase, origin and token. Check inbox, select that ID, decrypt and review before accepting. A file remains available for another device until you choose Remove from inbox and confirm. Accepting a task never removes its file. This is additive task delivery. It does not propagate status changes, deletions, notes or schedule edits. Without a connection, use the encrypted download instead.

The service can observe timing, addresses, identifiers and sizes. It can withhold or replay files. Each capture is limited to 16 KiB. At 500 files it refuses new deliveries until some are removed. Remove files in Settings or directly in the dedicated directory. Nothing expires automatically. Removing an encrypted file has no effect on a previously accepted task. No public instance or scheduled service is provisioned.
