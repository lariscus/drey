# 0051. Several vaults are open side by side, each known by a fixed id

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-13 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

A vault is a folder of notes. Drey knew exactly one. Its path was stored in the
settings, and everywhere else a file was named only by its path inside that
folder: open tabs, the saved session, drag and drop, picture addresses, tools
for models and calls of plugins.

The owner wanted to see several vaults at once, to open and edit files from any
of them side by side, and to search in one file, one vault or all of them. A
layer for work by agents on top of Markdown vaults was also planned, and it
needs a stable identity for each vault.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Files of different vaults can be told apart everywhere.
- A vault keeps its identity when its folder is renamed or moved.
- Code that works with one vault keeps working.

## Options considered

The question how calls between the window and the main process name a vault was
recorded with two answers.

| Driver \ Option | A | **New calls:** a second set of calls that take a vault | B | **Optional argument:** the existing calls take a vault id as their last argument |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: existing callers would have to move | – | Chosen: most callers stay unchanged |

No other options were recorded.

## Decision

Drey keeps a registry of vaults, gives each a fixed id, and names every file by
vault id and path. One vault is the active one.

An id separates equal paths in different vaults and does not depend on the name
of a vault. The optional
argument leaves the callers that mean the active vault as they are.

What follows for everybody who builds on it:

- The registry is kept on the device. The id is created when a folder is
  registered, and it stays when Drey itself moves the folder. A folder that was
  renamed or moved outside Drey gets a new id when it is added or located
  again. The name of a vault is for people.
- New content, such as daily notes, chats and untitled notes, goes into the
  active vault. A registered folder that is missing stays registered, so a
  drive that returns is found again. On a device with a workspace, the
  workspace fills the registry and its main folder is the active vault
  ([ADR-0116](0116-the-workspace.md)).
- A call that names no vault means the active one. A tool call by a model that
  reads or writes one file takes the only vault within its reach, else the
  active one. A search without a vault covers all vaults within reach.
- An open document is identified by vault id and path together. A
  document that belongs to no vault has an address of its own. A plugin that
  names only a path gets the document of the active vault, else the only one
  with that path, and can name the vault instead.
- Picture addresses carry the vault id.
- Indexes, change reports and the watcher
  ([ADR-0045](0045-optional-vault-file-watcher.md)) work for each vault
  separately, with one watcher for each vault. On a device with a workspace,
  these are the vaults of the open workspace.
- A move between vaults copies and then deletes, and takes the files that
  belong to a note with it.
- A link written in a note is resolved in the note's own vault, and a note
  created from it goes there. The owner can let the links of a vault also look
  in other vaults when nothing matches in their own. This is off by default.

## Consequences

- A saved session names the vault of each tab. A tab whose vault is no longer
  registered is not restored, and unsaved text of it is kept aside.
- A bare path can be ambiguous across vaults. Callers that need to be exact
  must name the vault.
- A move between vaults costs more than a rename, and if it is interrupted it
  cannot be resumed.
- Apart from the choice for links, settings are the same for all vaults.
