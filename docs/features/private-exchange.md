# Private exchange preview

Use Settings → Encrypted transfer on a trusted device with Web Crypto. Choose a long random passphrase and keep a separate backup. There is no recovery key. Only share the passphrase through a separate trusted channel. The file itself reveals the format version, content type and approximate size.

## Carry a task

The web build also contains /capture.html. Open it from a trusted secure origin on a phone. To self-host the page serve the built capture.html, favicon and assets directory as static files over HTTPS. It has no planning API dependency. Once loaded, enter text offline or use your device keyboard’s dictation according to its privacy settings. The application does not request microphone access. Download an encrypted file and transfer it to another computer through a channel of your choice.

Open the file with the same passphrase in Settings. Review the text and accept the task. Reopening an identical capture while the task exists preserves its local state. A conflicting label is rejected. Deleting a task and explicitly importing it again recreates it. No calendar entries are created.

## Carry a dataset

Save an encrypted snapshot of up to 10 MiB. This wraps a standard portable bundle, including saved notes and configuration. It excludes local observations and unsaved drafts. On the destination open the file in Encrypted transfer. Compare counts and affected notes before explicitly approving a full replacement. Independent edits require manual reconciliation. Keep copies of both datasets. A preview sends the decrypted bundle to the local planning server for validation and normal recovery handling.

## Format and review

Version 1 uses Web Crypto with PBKDF2-HMAC-SHA256 at [600,000 iterations](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html#pbkdf2), a fresh random 16-byte salt, AES-256-GCM and a fresh random [12-byte IV](https://developer.mozilla.org/en-US/docs/Web/API/AesGcmParams) per file. The authenticated additional data binds the version and kind. The envelope stores salt, IV and ciphertext with tag as base64. This is experimental code. It has no independent security audit, sender verification, automatic synchronization, revocation or replay protection for snapshots. It does not encrypt the live database.
