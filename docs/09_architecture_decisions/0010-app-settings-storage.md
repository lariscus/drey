# 0010. App settings are stored in the user data folder, not in the vault

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-07 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The Settings screen brings the first lasting settings of Drey, such as the
connection to a language model and confirmation preferences. They need a
place.

A vault is a folder of Markdown files, and everything Drey had written so far
was vault content. So a settings file inside the vault looked plausible. But
settings are not knowledge: nobody writes or reads them as a note. A vault can
also lie on a synced drive and be opened from several machines.

Some settings are secrets, such as keys for hosted models and credentials of
external tool servers. A backup or a synced folder must not hand them out.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Settings belong to one installation on one machine, not to the notes.
- Settings are not set up again for each vault.
- The answer fits what Drey already does.

## Options considered

The scores were added later from the recorded arguments. 5 meets the driver
fully, 1 hardly.

| Driver \ Option | A | **Vault file:** A settings file inside the vault | B | **User data file:** A file in the folder the operating system gives the application |
|---|:-:|---|:-:|---|
| Belongs to the installation | 1 | A local server address travels to other machines | **★ 5** | Stays on this machine |
| Once for all vaults | 1 | Each vault is set up again | **★ 5** | One set for every vault |
| Fits what Drey does | 3 | Everything written so far was vault content | **★ 5** | The list of vaults already lives there |
| **Total** | 5 | | **★ 15** | |

## Decision

App settings are stored in one JSON file, `app-config.json`, in the user data
folder. They never go into a vault. Settings describe this installation, not
the knowledge in the notes.

- Only Drey's main process writes the file. The window asks for the settings
  and sends changes. The small window of Drey Service, a separate program,
  reads the address of the local model from the file. Settings that are missing
  get their default. Settings that a newer Drey wrote are kept.
- Settings hold for all vaults. One exception: the active workspace, a set of
  folders that belong together, may name the folders for daily notes,
  templates and prompts. Whether links may look in other vaults is chosen for
  each vault, but kept in the same file.
- A plugin keeps its settings in a file of its own in the user data folder
  ([ADR-0044](0044-runtime-plugin-system.md)).
- A change applies as it is made. There is no Save step.
- Secrets are stored encrypted with the protection of the operating system,
  where it offers one. The other settings stay readable text and can be edited
  by hand.

## Consequences

- Settings survive a change or a move of the vault. They do not travel with a
  vault that is copied to another machine, which is intended.
- A settings file copied to another machine or user account cannot open its
  secrets. Drey says so and keeps a copy of the file.
- Encryption protects the file at rest, not against a program that runs as the
  same user.
- A damaged file is set aside, and Drey starts with defaults and says which
  file it was.
- A change cannot be discarded. It has to be set back by hand.
- Small preferences of the window, such as the last editor mode, are kept in
  the window's own browser storage and not in this file.
