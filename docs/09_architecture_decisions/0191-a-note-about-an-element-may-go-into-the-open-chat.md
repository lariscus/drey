# 0191. A note about an element of a web page may go into the open chat

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner: the open chat is a choice beside a new one, and stands first; how the list learns of it was worked out while building |
| **Supersedes** | none; changes one sentence of [ADR-0158](0158-main-points-at-an-element-of-a-web-page.md) |
| **Superseded by** | none |

## Context

[ADR-0158](0158-main-points-at-an-element-of-a-web-page.md) says that each note about an element opens a chat
of its own in the Assistant. The owner often points while he talks about that very page. The new chat knows
nothing of the talk, and he has to say it again.

What a page says is text from others. It stays with the conversation that read it, and from then on every
change is asked there ([ADR-0152](0152-a-change-is-asked-after-text-from-others.md)).

## Decision drivers

**Must**

- The owner sees which chat gets the note before he sends it, and it goes into no other.
- A chat that gets a note counts as one that read text from others.

**Weighed**, most important first

- A second remark about the same page takes no extra step.
- Little is added to the plugin interface.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A second receiver, offered while a chat is open** | B | **The note goes into the message field of the chat** |
|---|:-:|---|:-:|---|
| No extra step | **★ 5** | The open chat stands first | 2 | He sends a second time |
| Little interface | 4 | Two optional members | **★ 5** | None |
| **Total** | **★ 9** | | 7 | |

**Ruled out:** one receiver that takes the open chat by itself. The owner would not see where the note goes.

## Decision

A.

1. The Assistant registers two receivers: the open chat, named with its title, and a new chat. The open one is
   first. It is offered only while a chat is open (`ElementNoteReceiver.offered`), and tells the list when it
   is another one (`onChange`).
2. A note goes into the chat that was named when he sent it. If he opened another one meanwhile, or the chat
   is answering, nothing is sent and the note stays open and says why.
3. The note carries its own files only. What waits in the message field, words, skills or a selection, stays
   there.
4. The chat is marked with the page's name before the model gets the text, as a new one is.

## Consequences

- A chat about the owner's notes asks before every change once he sent such a note into it. That cannot be
  taken back; a new chat starts without it.
- A page the owner points at can now try to give orders to a chat that knows more than a new one does. The
  marking guards changes, not what such a chat looks up in the web.
- A chat an errand began takes notes like any other. An errand still writes at its own place without a
  question ([ADR-0176](0176-an-errand-in-a-note-is-started-by-a-press.md)).
