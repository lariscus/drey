# 0049. In live edit mode the model changes the open note at once, without a dialog

| **Status** | Superseded |
|---|---|
| **Date** | 2026-09-13 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | [ADR-0113](0113-comments-and-suggestions-as-mrsf-sidecars.md) |

## Context

Until then the model changed a note by returning the whole new document, and
the owner confirmed it in a dialog. For a conversation about a text, such as
"restructure this section", this was heavy: the whole document each time, a
dialog per turn, and the model did not see the effect of its own change.

The owner asked for a mode as in coding assistants. A switch at the input field
of the Assistant, and while it is on, the model edits the open note directly.
His input in that note is blocked meanwhile, and the model changes only the
places concerned.

## Decision drivers

**Weighed.** No order of importance was recorded.

- The owner is not stopped by a dialog at every step.
- A change does not rewrite a large document as a whole.
- The model sees the effect of its change before the next one.
- The owner can take a change back and decides when it is saved.

## Options considered

| Driver \ Option | A | **As before:** a whole new document, confirmed in a dialog | B | **Live edit:** a switch per turn, small changes applied at once |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen for editing conversations: too heavy | – | Chosen: the owner picks it on purpose for one turn |

## Decision

With *Live edit* switched on, the model changes the open note with tools and no
dialog appears. This was an exception to the rule that a change is confirmed
first, and the owner chose it each time.

What followed for everybody who built on it:

- A change replaced exact passages, each of which had to match once, or nothing
  was changed. Writing the whole note was for full restructuring only. Live
  edit had its own tools for this.
- A change went into the open tab and was not saved. Each was one undo step.
- While the model worked, the owner could not type in the note.
- The applied result was recorded in the chat note
  ([ADR-0048](0048-chats-as-vault-notes.md)).
- The mode needed an open note and could not be used on Drey's own chat and
  draft files. A model that cannot call tools got a visible error.
- Every other way of changing text kept its confirmation.

Later the general tools for notes took over
([ADR-0071](0071-unified-vault-toolset-and-agent-loop.md)), and the block began
only with the first change of a turn.

## Consequences

- Editing became a quick conversation.
- The block on input was no hard guarantee, because a full write protection
  would also have stopped the model's changes. What the owner typed just before
  the block could be overwritten. Undo brought it back.
- A cancelled or failed turn left the changes made so far in the note.
- Changes to a tab that was closed during the turn survived only in the chat
  note.
