# 0048. The chats of the Assistant are Markdown notes in the vault

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-13 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The Assistant answers questions about the owner's notes. A chat with it was
kept in a sidecar, a hidden JSON file beside the note it was about. Only the
text of each answer was stored. What the model's tools had done and the
changes it had made were dropped, so a follow-up question lost that context.
To keep the hidden file small, the history was also cut at about twelve
messages.

A hidden file of this kind cannot carry a faithful conversation. The owner
asked for conversations that are notes of their own: visible, editable and
searchable like every other note.

## Decision drivers

**Weighed.** No order of importance was recorded.

- A follow-up question has everything the model said and did before.
- The owner can see, edit and search a conversation like a note.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **Sidecar:** a hidden JSON file beside each note | B | **Chat note:** each conversation is a Markdown note of its own |
|---|:-:|---|:-:|---|
| Full history | 1 | Tool results and changes are dropped | **★ 5** | The note holds them |
| Works like a note | 1 | Hidden, not searched | **★ 5** | An ordinary file in the vault |
| **Total** | 2 | | **★ 10** | |

**Also considered:** for a question about selected text, a machine-readable
block of its own for the selection. It was rejected as a second format for
something that is simply part of the question. The selection stands above the
question as a quote.

## Decision

Each chat of the Assistant is a Markdown note in the vault, and that note is
the conversation.

Both drivers speak for it. A note holds as much as is needed, and every tool
for notes works on it.

What follows for everybody who builds on it:

- A new chat becomes
  `<chats folder>/<year>/<month>/<date>-<first words>.md` in the active vault. The
  chats folder is `chats/`; a workspace can name another one.
- Only a note in that folder with `kind: chat` in its frontmatter, the block
  of fields at the top, is a chat. Drey writes turns into no other note.
- Each question and each answer stands under a heading of its own, `## User`
  or `## Pia`. An answer keeps its tool calls and their results in full, in a
  `drey-tool` block.
- Attached files are stored as links, not as text. A file from outside the
  vaults is first copied into the vault.
- The next turn is built from the note. A provider that keeps a session of its
  own, such as Claude Code, may continue that instead, but the note alone must
  always be enough.
- What is sent is not the whole note word for word. Attached files are read
  again and checked against the access rules
  ([ADR-0141](0141-one-read-point.md)). Old tool results are shortened
  ([ADR-0071](0071-unified-vault-toolset-and-agent-loop.md)), and the oldest
  turns are dropped when a request gets too large.
- The store for chat notes belongs to Drey's core, not to the Assistant plugin
  ([ADR-0133](0133-one-conversation-core-in-the-base.md)). It writes a note
  only over the text it has just read.
- An open chat note saves itself and follows what Drey adds, also while it
  holds typed text. It never asks to be saved.
- A chat note is indexed like any note. The search panel lists chats only on
  request, and the Assistant's own tools do not search or change them.

## Consequences

- A conversation survives restarts and can be read without Drey.
- A long chat is large and costs much to send, up to the limit where old turns
  are dropped.
- No local versions are kept of chat notes
  ([ADR-0060](0060-save-conflicts-and-local-note-history.md)).
- A hand-edited chat is read as it now stands. A line that reads `## User`, `##
  Pia` or, as in older notes, `## Assistant` inside a text starts a new turn.
