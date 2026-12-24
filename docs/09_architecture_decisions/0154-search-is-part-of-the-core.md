# 0154. Search is a part of the core, and Tasks is a panel of its own

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-24 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Finding a word in the notes needs no plugin, and the search of a model, the tag
completion of the editor and the list of tasks all lean on it. A plugin is one
feature that the owner can switch off
([ADR-0044](0044-runtime-plugin-system.md)). If the search is a plugin, switching
off the colors of tags takes away the search, the replacement and the tasks.

A panel that shows the lists of several plugins needs one field and one scope for
all of them. A word typed for a search then empties the list of tasks.

A regular expression can take hours on a short line and cannot be interrupted.
In the main process it stops the whole of Drey.

The owner decided on 2026-12-22 that search moves into the core, and on
2026-12-24 for the simple draft: a search that does nothing but search, and Tasks
beside it. This record adds what belongs to which side and where a pattern runs.

## Decision drivers

**Must**

- No note is written that the owner did not see in the list and confirm.
- What a model may read does not change.
- No index on disk, no database, no file watcher.

**Weighed**

- Search works whatever plugin is switched off.
- One word has one meaning, and a search changes no other list.
- Little that a plugin author has to know.
- Drey stays usable whatever pattern is typed.

## Options considered

5 meets the driver fully, 1 hardly.

What belongs to the core:

| Driver \ Option | A | **Panel, index, matching and replace** | B | **The panel; the index stays in Tags** | C | **The panel, with a list of kinds that plugins fill** |
|---|:-:|---|:-:|---|:-:|---|
| Works without plugins | **★ 5** | Nothing is missing | 2 | The panel would find nothing | **★ 5** | The kinds of the core stay |
| A search changes no other list | **★ 5** | Tasks has its own field | **★ 5** | The same | 2 | Tasks follow the field |
| Little to know for authors | **★ 5** | A panel like any other | 4 | One more seam | 2 | Counts, first rows, order and waiting |
| **Total** | **★ 15** | | 11 | | 9 | |

Where a regular expression runs:

| Driver \ Option | A | **On a thread that can be ended** | B | **In the main process, after Enter only** |
|---|:-:|---|:-:|---|
| Drey stays usable | **★ 5** | The thread ends, Drey goes on | 1 | One bad pattern stops everything |
| Hits while typing | **★ 5** | Also for patterns | 2 | Only for plain words |
| Little that is new | 3 | A thread and its messages | **★ 5** | Nothing |
| **Total** | **★ 13** | | 8 | |

**Ruled out:** a check that recognises dangerous patterns, because no short check
finds all of them; another library for patterns, because it would match
differently from the one a model's search uses.

## Decision

**The core owns search:** the panel, the matching, the section index, and Replace.
It has two halves, one in the window and one in the main process. The plugin host
starts both like a plugin, before the first plugin, so they read and write through
the same guards. They are in no list and cannot be switched off.

**Tags keeps what is about tags:** colors, roles, renaming and merging. It asks the
index of the core for the names. Without Tags a `#tag` is still found, in its
automatic color.

**Tasks is a panel of its own** with its own field and scope. The head of both
panels, field and scope, is one control that the SDK offers to every plugin.

**There is no list of modes.** A plugin that lists things registers a panel. The
members of the SDK for modes stay until the next major version and do nothing.

**One comparison decides everything.** What the list marks is what Replace changes.
Upper and lower case and accents are ignored; *Match case* brings back only the
case. The places are counted in the original text. A regular expression sees the
text as it is written.

**A regular expression runs on a thread that is ended** when it takes longer than
five seconds, or soon after a newer search has taken its place.

## Consequences

- The search runs while the owner types. Each search goes over all sections in
  memory; in a vault of 5,000 notes this keeps the main process busy for about
  15 ms.
- The thread holds a copy of the sections while patterns are in use. It ends
  after a minute without one.
- A replacement across notes holds for the texts the confirmation showed. A note
  that holds another one by then is named and left alone.
- Two fields stand on the screen when both panels are open.
- Another provider for the search of sections is refused, because the core has
  registered its own.
- The word search of a model runs its patterns on the same thread. Drey Service
  has none and runs them itself.
