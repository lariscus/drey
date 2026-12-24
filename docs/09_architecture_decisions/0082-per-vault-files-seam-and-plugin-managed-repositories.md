# 0082. A plugin can veto or take over file operations, and can mark a vault it manages

| **Status** | Accepted |
|---|---|
| **Date** | 2026-10-29 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey shows the files of a *vault*, a folder of notes, in its Files panel. The
panel treated every vault the same way
([ADR-0051](0051-multi-vault-registry.md)): moving a file only moved a file.

Some folders are not free to change. A tickets repository is one: its files,
folders and Git commits are the state of a board. A file that is renamed or
deleted by hand, or a commit made in the Source control panel
([ADR-0065](0065-git-vaults-source-control-plugin.md)), can damage that state or
mix with the commits that record each change of a ticket. Hiding such a folder
would be wrong too: the owner wants to see its files, and its branch, status and
history.

## Decision drivers

**Weighed.** No order of importance was recorded.

- A plugin can stop an operation before anything happens.
- The plugin's own code stays the one that writes its data.
- The folder stays visible.
- An action on a file is offered at that file.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments. A dash means that nothing was recorded.

### Where does a plugin step in?

| Driver \ Option | A | **In the window:** the Files panel asks the plugin before it does anything | B | **In the main process:** the plugin is asked where files are written |
|---|:-:|---|:-:|---|
| Stops in time | **★ 5** | Before links are updated, a confirm dialog opens or a file changes | 2 | These steps have already started in the window |
| Plugin writes | **★ 5** | A takeover uses the plugin's own queue of writes | – | not recorded |
| **Total** | **★ 10** | | 2 | |

### What happens to a managed folder in Source control?

| Driver \ Option | A | **Visible, with writes refused** | B | **Hidden** |
|---|:-:|---|:-:|---|
| Stays visible | **★ 5** | Branch, status, log and file history are shown | 1 | The owner sees nothing |
| **Total** | **★ 5** | | 1 | |

### How does a plugin offer its own actions on a file?

| Driver \ Option | A | **Rows in the menu of the file** | B | **Commands in the command palette** |
|---|:-:|---|:-:|---|
| Fits the file | **★ 5** | The rows depend on the file that was clicked | 1 | A command is global, not tied to a file |
| **Total** | **★ 5** | | 1 | |

## Decision

A plugin can step into the file operations of the Files panel, and it can mark
a vault that it manages. The check sits in the window, because an operation
starts there. It comes after a name is typed, but before links are updated, a
confirm dialog opens or a file changes.

**File operations** (`api.files` in the plugin interface)

- A plugin registers a handler for operations and rows for the context menu.
- The panel asks the handlers before it creates, renames, moves, copies,
  duplicates or deletes.
- A handler answers *allow*, *refuse* with a reason, or *handle*. On *refuse*
  the panel shows the reason and does nothing. On *handle* the plugin does the
  operation itself.
- The first refusal wins. Without one, the first plugin that handles the
  operation does it. A handler that fails counts as a refusal.
- After a move that a plugin handled, open tabs follow the file.
- Deleting several files of one vault is checked as one: one refused file stops
  all of them.
- Only the Files panel asks. The tools of the Assistant and of other programs
  do not.

**Managed vaults**

- A plugin marks the vaults it manages. The mark carries the plugin's name and
  is removed when the plugin is switched off or put aside after a failure. If
  two plugins claim a vault, the first one keeps it.
- In a marked vault, the Source control panel refuses to stage, discard, commit
  (also amend), pull and push, and says "Managed by" with the plugin's name.
- Everything else stays: looking at the vault, unstage, stash, checkout, a new
  branch, fetch and merge.
- A merge or rebase that is open can be finished: a file in conflict can be
  staged and the commit that ends it can be made, without amend and without
  push. A merge that can begin but not end would leave the vault stuck.
- Plugins do not talk to each other. Drey passes the mark on.

## Consequences

- A plugin can protect its data without the core of Drey knowing the plugin.
- Crew, the part of Drey that runs AI agents on tickets, uses the mark to
  protect its ticket repository.
- No plugin registers an operations handler today, so no file operation is
  vetoed or taken over. Some plugins add menu rows.
- A menu entry that a plugin refuses is still shown and explains itself when
  clicked.
- The mark does not stop a terminal or another program from changing the folder.
