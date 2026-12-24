# 0059. A rename or move in Drey rewrites the links it would break

| **Status** | Accepted |
|---|---|
| **Date** | 2026-10-10 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Renaming or moving a note only renamed the file. Every wiki link
([ADR-0046](0046-wikilinks.md)) to the note then led nowhere, and a note moved
to another folder lost the pictures it showed by a path from its own folder. In
a vault (a folder of notes) that lives on links, this makes reordering notes
something to avoid.

Three questions were open: who owns the rewriting, whether to ask before other
notes are changed, and what happens to the attachments (pictures and other
files) of a note that changes its folder.

## Decision drivers

No order of importance was recorded.

- Links stay whole whichever plugins are switched on.
- The owner sees what changes in other notes.
- Pictures are not left behind or scattered.

## Options considered

Who owns the rewriting.

| Driver \ Option | A | **Core:** the application itself, scanning the notes at each rename | B | **Backlinks plugin:** it already lists who links where |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: links must not depend on an optional part, and each changed file has to be read fresh anyway | – | Not chosen: needs a new plugin interface for one caller |

Whether to ask.

| Driver \ Option | A | **Ask:** show the changes, with "Don't ask again" | B | **Always rewrite:** without a word, as Obsidian does by default |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: one click turns it into the other for whoever wants that | – | Not chosen: there was no way back to the old texts yet |

Attachments of a moved note.

| Driver \ Option | A | **Move the file:** it goes along with its note | B | **Rewrite the link:** the file stays, the note points to it |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: most pictures belong to exactly one note | – | Not chosen: pictures stay scattered where their notes were |

## Decision

The core keeps links whole when a note, a file or a folder is renamed or moved
in Drey, unless the owner says not to. It keeps no index of links for this: it
reads the notes of the vault each time. A plugin that manages files of its own,
such as Crew with tickets, can take over their rename.

The rule is to compare before and after, not to search and replace: what did a
link open before, and does the unchanged text still open that? Only a link
whose answer is no is rewritten.

What follows for everybody who builds on it:

- The rename reads links as the editor does ([ADR-0046](0046-wikilinks.md)):
  wiki links, Markdown links, embedded files and links in HTML. What the editor
  does not take for a link, such as text in code, stays as it is. One
  exception: a Markdown link inside a `==highlight==` is rewritten too, because
  the PDF makes a link of it.
- A rewritten link keeps its style as far as it can. A bare name stays a name
  while it is clear, else it becomes a path.
- For the owner's own rename the setting decides: ask (the default), always
  update, or never. Asking shows the changed lines and the files that travel.
  A rename that changes nothing asks nothing. Without the update no
  attachment travels.
- A move that a helper (the Assistant, another AI program, a coding agent) makes
  with Drey's tools always rewrites the links.
- An attachment travels with a moved note if the note points to it by a path
  from its own folder, no note outside the move uses it, and its new place is
  free. Else it stays and the link is rewritten. A helper takes a file along
  only if it could have moved that file alone without a question.
- A move never takes the place of another file. A note with unsaved text gets
  its new links in the tab, not on the disk. A note that was saved in the
  meantime is read and planned again, not overwritten.
- Links are kept whole inside one vault only. A move to another vault rewrites
  no link, so links to the moved note can lead nowhere afterwards. A link that
  finds its note in another vault is not changed when that note is renamed.
- When a note moves to another vault, its attachments follow: one used by the
  moved notes alone is moved, a shared one is copied.
- A note that could not be updated or read is named to the owner.

## Consequences

- Reordering notes no longer breaks links or leaves pictures behind.
- Every rename reads the notes of the vault, unless the setting is *never*.
- A rename is not one step that happens or does not. It can stay partly done.
- There is no record to play back. Undo is a rename in the other direction.
  Rewritten notes keep their earlier text in the history
  ([ADR-0060](0060-save-conflicts-and-local-note-history.md)), attachments do
  not.
- Not covered: renames by other programs, and links to a heading that is
  renamed.
- The backlinks plugin recognises code by a simpler rule of its own, so it can
  list a link that the editor and the rename do not take for one.
