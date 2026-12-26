# When a stored format changes

**Decision:** compatibility depends on who else reads a file. A file **in a vault** must work in both directions, between an older and a newer Drey. A file **in Drey's own folder** only has to be readable by the next version.

**Problem it solves:** a vault is shared, for example by two computers through a sync service, and they are not updated at the same moment. So a newer Drey reads files of an older one, and an older Drey reads files of a newer one, on the same day. Drey's own folder belongs to one installation.

A file that cannot be understood is never overwritten without a copy. This holds for the settings of Drey and of a plugin, and for the list of open tabs.

## Who reads what

| File | An older file | A file from a newer Drey |
|---|---|---|
| **In a vault** | | |
| Notes | are plain Markdown and have no version | the same |
| Definition of a workspace | older names of a list are still understood | unknown entries are kept |
| Comments beside a note | | unknown entries are kept; a new main version is refused |
| Chat notes | older headings are still understood | what cannot be read is left out of the view |
| Tickets (Crew) | a ticket program that is too old, or that answers in another format, is refused | the same for an answer in another format |
| **In Drey's own folder** | | |
| Settings | missing entries get their default | are read, and unknown entries are kept |
| Open tabs | the previous version is converted if it belongs to the vault that is open; otherwise what can be read comes back | every tab that can be read comes back, and every unsaved text; a copy of the list is kept |
| Arrangement of the panels | is converted step by step | is left alone |
| Settings of a plugin | the plugin decides | the plugin decides |

### Who converts and keeps

Each of these files has one place that reads it, and there an older or newer form is dealt with:

- **Settings.** `normalizeAppConfig` gives missing entries their default. `keepUnknownSettings` puts entries it does not know back when the file is written.
- **Open tabs.** `readStoredSession` converts the previous version and picks out what can still be read. `SessionService` keeps the copy.
- **Arrangement of the panels.** `FRAME_REVISION` is the number of the current arrangement. An older one is taken through the steps between.
- **Definition of a workspace.** `parseWorkspace` understands the older names.
- **Comments beside a note.** `MrsfSidecar` keeps the unknown entries and refuses a new main version.
- **Chat notes.** `parseChatNote` understands the older headings.
- **Settings of a plugin.** `PluginConfigStore` reads and writes the file, but does not look into it.

A damaged settings file, of Drey or of a plugin, is kept under another name, and the defaults apply. One that cannot be read, because another program holds it, stays where it is and is copied before Drey writes over it. For both kinds of settings `readJsonObjectGuarded` tells the two cases apart ([Errors and the log](errors-and-the-log.md)).

## What a change of a format must do

1. **Add, do not rename.** A new entry with a default harms nobody.
2. **Read the old name as well** when a rename cannot be avoided, and write only the new one.
3. **Keep what you do not know.** Whoever reads a file of a vault and writes it back must not drop entries that another version has added.
4. **Write the change down** in the description of the format: [notes](../../../specs/frontmatter-schema.md).
5. **Add a test with a file as the old version wrote it.**

A plugin does the same for its own data, because the core does not know what is in it.

## Rules

| Rule | Why | Held by |
|---|---|---|
| **An old settings file still works.** | An update must not lose the settings. | `app-config.spec.ts` |
| **Unknown entries of the settings are kept.** | The owner may go back to an older Drey for a while. [Going back to a version of your own](../capabilities/updating/own-versions.md) returns the settings as well, but tickets, chats and the data of a plugin stay as the newer version wrote them. | `unknown-keys.spec.ts` |
| **What cannot be understood is copied before it is replaced.** | It may hold the only copy of what the owner has set or typed. | `safe-file.spec.ts`, `plugin-config-store.spec.ts`, `session-backups.spec.ts` |
| **Unknown entries of a comments file are kept.** | Another program may have written them. | `mrsf-sidecar.spec.ts` |
| **Files are replaced as a whole**, see [Saving and history](../capabilities/saving.md#how-a-file-is-written). | A power cut would otherwise leave half a file. | explained there |

## Deviations and debts

- **An unknown value of a known setting is not kept.** If a newer Drey has added a choice, the older one replaces it by one it knows.
- **There is no common way.** Each file has its own habit, with or without a version number.
