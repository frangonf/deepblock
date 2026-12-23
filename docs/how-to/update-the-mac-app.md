# Update the Mac app

The macOS app can replace itself with a newer published release. It contacts GitHub only when you press the button. On Debian, [install the new packages](../linux-development.md) instead.

1. Open **Settings → About DeepBlock** and choose **Check for updates**.
2. Read the notes and choose **Download**. You can keep working, also on other pages.
3. When it is ready, choose **Restart to update**. If you have unsaved plans, notes or settings, DeepBlock asks you to save or discard them first.

DeepBlock checks the signature of the download. When you restart, it saves a copy of your data, replaces the app and opens it again. If a step fails, it stops there and your current version stays installed.

If you quit without choosing **Restart to update**, nothing is installed. Check again when you want the update.

The first version with this button has to be [installed by hand](../releases.md#build-and-download-a-candidate).

## If it does not update

| Message                           | What to do                                                                                                             |
| --------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| A server runs separately          | Quit the app, run `deepb stop` and open the app again. The app can only update the server it starts itself             |
| The update could not be installed | Move DeepBlock to the Applications folder, open it from there and try again                                            |
| The signature is not valid        | Do not install that file by hand. Try later, and [report it](https://github.com/frangonf/deepblock/issues) if it stays |

## Go back to the previous version

A newer version can change the stored data so that an older one cannot open it. Each update first saves your data as it was in `~/.local/share/deepblock-backups/`, in a file named after the new version and the time.

1. Quit DeepBlock.
2. Move `~/.local/share/deepblock` somewhere safe. Keep it until you have checked the result.
3. Install the previous version and open it.
4. In **Settings → Data**, import the backup.

DeepBlock never deletes these backups. They contain your plans and notes in plain text, so remove the ones you no longer need.
