# 0043. Open tabs and unsaved text come back after a restart

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-10 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The owner asked that Drey start again exactly as it was left: the same panes,
the same tabs in them, the same active tab and pane. Tabs that were never
saved anywhere should keep their text, as in the editor Notepad++.

The docks (the side and bottom areas with panels) were already kept across a
restart. The open documents were not. Panes without tabs would have been
empty, so the pane layout was not kept either.

## Decision drivers

**Weighed.** No order of importance was recorded.

- The window comes back as it was left.
- Unsaved text is never lost.
- A damaged store never stops the start.

## Options considered

The question where the unsaved text is kept was recorded with two answers.

| Driver \ Option | A | **In the window's storage,** with the list of tabs | B | **In files of its own,** in the folder for user data |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen for the text: it can be large and must never be lost | – | Chosen for the text. The layout and the list of tabs are small and stay in the window's storage |

No other options were recorded.

## Decision

Drey keeps the arrangement of the panes and the list of open tabs in the
window's storage on this computer. It keeps a **session copy** of every
unsaved text as a file in its own folder for user data, outside every vault (a
vault is a folder of notes).

What follows for everybody who builds on it:

- Each workspace ([ADR-0116](0116-the-workspace.md)) has its own list of tabs.
  Without workspaces there is
  one list. Each tab names its vault ([ADR-0051](0051-multi-vault-registry.md)).
- A session copy exists only for text that no file holds: a tab never saved,
  or unsaved changes to a file.
- The copy also records the state of the file the text was typed over. If the
  file differs at the next start, the tab is marked, and saving it asks first
  ([ADR-0060](0060-save-conflicts-and-local-note-history.md)).
- Both are written shortly after each change. Typing without a pause delays
  this by about three seconds at most.
- Closing Drey and switching the workspace wait until the unsaved text is
  stored. If it cannot be stored, Drey stays as it is and says so. *Exit
  without saving* does not write the files, and the text still comes back. The
  exception is a tab that saves by itself, such as a diagram: it has no session
  copy.
- When Drey closes, it can save an untitled tab as a draft in the active vault.
  With *Exit without saving* or without a vault, the tab stays untitled and its
  session copy is used.
- A session copy is deleted only after its text was saved or discarded. A copy
  that no list names is kept.
- Text that cannot be given back now, for example because its drive is
  missing, stays for a later start.
- Of a damaged list, Drey restores what it can read, keeps a copy of the list
  and tells the owner.
- A plugin's kind of tab says what is stored for it and how it comes back.
  Without the plugin the tab is not restored.

## Consequences

- After a crash, at most about three seconds of typing are lost.
- A clean tab of a file outside all vaults is not restored, except where a
  plugin claims that file. Cursor, scroll position and undo steps are not
  restored either.
- Session copies can stay behind that nothing lists. Drey does not remove
  them.
- The sessions belong to one computer. They do not travel with a vault.
