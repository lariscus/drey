# 0113. Comments and suggested changes are kept in a file beside the note

| **Status** | Accepted |
|---|---|
| **Date** | 2026-11-20 |
| **Decided by** | Owner |
| **Supersedes** | [ADR-0049](0049-live-edit-mode.md) |
| **Superseded by** | none |

## Context

The owner reviews drafts that the Assistant and the AI workers write. To point
at a passage, he had to describe it in the chat. The model's rewrite was then
applied whole after one confirmation, or written straight into the open tab
([ADR-0049](0049-live-edit-mode.md)) with no record of what had changed.

He asked for what a word processor offers: mark text and comment on it, let the
model read the comments, revise and answer in each thread, and receive the
model's changes as suggestions that he accepts, rejects or comments one by one.

He named the storage format: MRSF, the Markdown Review Sidecar Format
([version 1.0](https://raw.githubusercontent.com/wictorwilen/MRSF/main/MRSF-v1.0.md),
a draft, read 2026-11-20). A sidecar is a second file beside a document. MRSF
has comments, threads and the place a comment points at. It has no field for
suggested text.

## Decision drivers

**Weighed.** No order of importance was recorded.

- A passage can be marked and discussed in place.
- A model's change is decided piece by piece, and nothing is applied unseen.

## Options considered

The owner named the storage format. No other options were recorded.

## Decision

The comments on a note and the model's suggested changes to it are kept in an
MRSF file beside the note, and comments are a feature of Drey's core.

What follows for everybody who builds on it:

**The comment file**

- The comments of `plan.md` are in `plan.md.review.yaml` in the same folder. A
  comment leaves the note itself untouched: no marker and no frontmatter (the
  block of properties at the top).
- The file exists only while there are comments.
- Several writers use it. Each sends single changes, which are applied to the
  file as it stands, under the save lock of the note
  ([ADR-0060](0060-save-conflicts-and-local-note-history.md)). Saving the note
  is a separate act.
- Drey reads major version 1 and refuses another one visibly. It keeps fields it
  does not know, also those of other tools. Its own fields begin with `x_drey_`.
- A comment is plain text. It carries the name of its author, the owner, or the
  persona, review or program that wrote it.

**Core and plugins**

- The core draws the highlights in the editor and the comment cards beside the
  text.
- A model reads, opens, answers and resolves threads with tools of the one vault
  toolset ([ADR-0071](0071-unified-vault-toolset-and-agent-loop.md)). The tools
  that write files refuse comment files.
- A plugin reaches comments through the SDK. Crew, the plugin for tickets and AI
  workers, is the exception: its engine writes comment files itself, with the
  same code as the core.

**Finding the passage again**

- A comment stores the marked words and their place. After an edit Drey looks
  for the exact words, then at the old place, then for similar text nearby.
- A comment whose passage is gone is shown as detached and is not deleted.
- A suggested change is applied only where Drey can place it for certain.

**Suggested changes**

- A change to an existing Markdown note that the Assistant or a plugin's model
  call makes with the vault tools, or proposes as rewritten text, waits in the
  comment file. The note stays as it is until the owner accepts.
- Accept puts the change into the open tab as an unsaved edit. Undo takes it
  back, and saving is the guarded save.
- A suggestion needs no confirmation dialog, because accepting it is the
  confirmation. A conversation that has read a *Private* folder still asks
  before it writes a suggestion outside *Private* folders
  ([ADR-0141](0141-one-read-point.md)).
- New files, moves, deletions, tabs that were never saved and other kinds of
  files do not become suggestions. They follow the rules of
  [ADR-0071](0071-unified-vault-toolset-and-agent-loop.md); diagrams have a
  rule of their own in [ADR-0124](0124-pia-s-changes-are-tracked-changes.md).
  Programs on Drey's MCP server (other programs that use Drey's tools) and
  Crew's AI workers make no suggestions. They write the file, each under the
  rules of its own server.
- How changes are cut and shown, and what happens to diagrams, is decided in
  [ADR-0124](0124-pia-s-changes-are-tracked-changes.md).

**Part of the vault**

- A comment file moves, is copied and is deleted with its note.
- While its note lies beside it, the file list, the search and the listings of
  the vault tools leave it out. Git commits it like any file.

## Consequences

- Comments and suggestions survive a restart, travel with the vault through sync
  or Git, and other MRSF tools can read them. Such a tool shows a suggestion as
  an ordinary comment.
- Drey depends on a draft specification and reads and writes it with its own
  code.
- Drey writes a file beside a note that the user did not create himself.
- A comment file has no local versions. A deleted thread is gone unless Git or a
  backup holds it.
- A note that another program renames leaves its comment file behind.

**Look at it again when** MRSF defines a field for suggested text.
