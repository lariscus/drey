# 0045. A file watcher that is off by default reports changes by other programs

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-12 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

[ADR-0018](0018-manual-refresh-no-file-watcher.md) chose a refresh by hand over
a file watcher, a component that the operating system tells about changed
files. It left open to add one later.

The refresh proved too coarse. The owner's vault, a folder of notes, lies in
OneDrive. Changes from another machine or another editor stayed unseen in the
file tree, in the tag and task indexes and in open tabs until a click. The
refresh button was also only half a refresh: it read the file tree again but
left the indexes old.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Changes by other programs show up without a click.
- Whoever does not need this carries no moving parts.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **Refresh only:** stay with the refresh by hand | B | **Optional watcher:** a watcher that the owner switches on |
|---|:-:|---|:-:|---|
| Shows up by itself | 1 | Unseen until a click | **★ 5** | Tree, indexes and tabs follow |
| No moving parts unasked | **★ 5** | No watcher at all | **★ 5** | Off by default |
| **Total** | 6 | | **★ 10** | |

## Decision

Drey has a file watcher that is off by default, and the owner switches it on in
the settings.

It closes the gap for those whose files change elsewhere, and costs nothing to
those whose files do not. Refresh by hand stays the default
([ADR-0018](0018-manual-refresh-no-file-watcher.md)).

What follows for everybody who builds on it:

- The watcher covers every registered vault
  ([ADR-0051](0051-multi-vault-registry.md)).
- The watcher, the refresh by hand and writes by a model end in the same
  round: the indexes hear of each changed Markdown note, and then the window
  updates the file tree, the plugin panels and the open tabs.
- Drey's own writes are recognised and do not start a round a second time.
- The watcher leaves out what the file tree hides. It waits until a file is
  written completely, and gathers a burst of changes into one round.
- A tab without unsaved text reloads. A tab with unsaved text is left as it is
  and marked, and its save asks
  ([ADR-0060](0060-save-conflicts-and-local-note-history.md)). An open chat note
  always follows its file and keeps what was typed.
- A refresh by hand is a full one, whether the watcher is on or not.

## Consequences

- With the watcher on, outside changes surface on their own. With it off,
  nothing runs.
- Drey ships one more library, chokidar, in its version 3. That version gets
  no further development. Version 5 did not fit: it can only be loaded as an
  ES module, and the main process is built as CommonJS.
- If the watched folder disappears, the watcher stops. It starts again only
  with the next change of the vaults or of the setting.
