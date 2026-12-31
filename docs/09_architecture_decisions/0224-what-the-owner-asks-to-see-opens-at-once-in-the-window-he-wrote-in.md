# 0224. What the owner asks to see opens at once, in the window he wrote in

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-30 |
| **Decided by** | Owner: it opens at once, with one grey line and no card, only in answer to his own message, where he wrote it, and once. How it is built was worked out on that |
| **Supersedes** | none. It adds to the abilities of [ADR-0204](0204-pia-is-dreys-and-gets-abilities-over-two-layers.md) |
| **Superseded by** | none |

## Context

The owner says to Pia "open the concept" or "open the settings for models". An answer can carry a link, which he then has to press. A card would be a second click for something that changes nothing.

What opens moves the window he works in. A turn that a schedule, a plugin or an errand started must not do that, and neither must a message from his phone. Text of a web page can stand in a chat, so it must not reach the window by a turn he did not start.

## Decision drivers

**Must**

- It opens only in answer to his own message, in the window that message came from, and never again when the chat is read later.
- Nothing unsaved is lost, and nothing is written, started or deleted.

**Weighed**, most important first

- Few words that go along with every message.
- A plugin can add what is its own.
- Little to build and to keep.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Run a command** by its name | B | **A tool for each** kind of thing | C | **One tool** with a kind and a name |
|---|:-:|---|:-:|---|:-:|---|
| Few words | 2 | The list of commands goes along | 2 | Each tool has its own description | **★ 5** | One description, a word for each kind |
| A plugin can add | **★ 5** | Every command is there already | 4 | One more tool each | 4 | One more kind each |
| Little to build | **★ 4** | The commands exist | 2 | The same rules several times | **★ 4** | The rules once |
| **Total** | 11 | | 8 | | **★ 13** | |

A also fails the second must: a command can write, start and delete, and nobody says which one does.

## Decision

Option C.

1. **One tool, `open`, with `kind`, `name` and for a note `heading`.** Drey's own kinds are `file`, `chat`, `panel`, `view` and `settings`. A plugin adds kinds with `PluginAbility.opens` (SDK 1.282).
2. **The tool is there only in an answer to his own message from a window of Drey**: one he typed, his answers on a card, a Retry or a Continue. On every other turn the model does not have it, and a call of it is refused.
3. **The message carries the window it came from**, and only that window gets the call. Another window and the phone show the chat and do nothing.
4. **The window finds Drey's own kinds itself** and opens them on the ways a click takes, so a tab with unsaved edits stays as it is.
5. **The grey line is read from the answer of the tool in the chat note.** Reading the chat again draws the line and calls nothing.
6. **What cannot be opened comes back as `Error:`** with the reason. For a file it names no other file, because a name can come from a private folder.

## Consequences

- A plugin that adds a kind promises that opening changes nothing. Drey cannot check that.
- A file outside the folders of the workspace cannot be opened this way.
- Text from others that stands in the chat can still talk the model into opening something on a turn he did start. The harm is a tab he did not ask for.
