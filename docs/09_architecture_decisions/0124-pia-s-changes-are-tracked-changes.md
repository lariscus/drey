# 0124. A model's changes to a note are tracked changes that wait until the owner accepts them

| **Status** | Accepted |
|---|---|
| **Date** | 2026-11-30 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The owner wants to review a concept, a note that says what is to be built, as he
reviews a document in a word processor. Each edit of Pia, the name under which
Drey's assistant appears, is a *tracked change* that he accepts, rejects or
answers, and he sees where they are.

A model's change to a note already waited outside the note, as a suggestion in a
comment file beside it
([ADR-0113](0113-comments-and-suggestions-as-mrsf-sidecars.md)). It was cut one
per section of the note, which is too coarse for this way of reviewing.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Nothing unapproved is read as true.
- The owner keeps writing in his real document, and only the model's text shows
  as a change.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **Fine suggestions:** the waiting suggestions are cut per change and drawn as tracked changes | B | **Edits in the text:** the model writes into the note, tracked against an accepted copy | C | **Proposed copy:** a second document and a compare view |
|---|:-:|---|:-:|---|:-:|---|
| Nothing unapproved read as true | **★ 5** | The note holds accepted text only | 1 | Search, Git and other programs read it | – | not recorded |
| Owner writes in one document | **★ 5** | His typing is plain text | 2 | Each keystroke would need an author | 1 | He cannot go on in the real note |
| **Total** | **★ 10** | | 3 | | 1 | |

One score of C is not recorded. It cannot bring C level with A.

## Decision

What a model changes in an existing note waits beside the note as tracked
changes, and the note holds only text that the owner accepted or typed himself.

Which changes of which models wait this way is decided in
[ADR-0113](0113-comments-and-suggestions-as-mrsf-sidecars.md). Crew, the plugin
for work on tickets, has a Pia of its own; what she adds to a concept after the
owner confirmed it waits the same way, and is refused where an open change
already stands.

**What a change is**

- One call of the model's editing tool is one change, with a reason. It can have
  several places, for example a term renamed in ten passages. A call without a
  reason is refused. A model that cannot use tools gives no reason of its own.
- A sentence that is rewritten in more than one spot is one place, so it cannot
  arrive half.
- A later change of the same author to the same place replaces the earlier one.
  Nobody rewrites another author's open change.
- A review of a concept delivers its findings as such changes too.

**How the owner sees and decides it**

- The change is shown in the text and on a card with *Accept*, *Reject* and
  *Reply*. He can also see the text as it would read, or hide the marks.
- Only a model's edits are tracked. What the owner types is the text. This
  departs from word processors, which track every author.
- *Accept* puts all places into the open note as one edit, which he can undo. A
  change is applied whole or not at all. If one place can no longer be found,
  he cannot accept it.
- A reply or comment only writes. *Send to Pia* sends all messages she has not
  had yet, together with the changes he rejected, and she answers in each
  thread. So he can comment as often as he likes first.
- Saving never accepts. Handing a concept to Crew for building is an act of its
  own; what it does with open changes is decided in
  [ADR-0126](0126-the-simple-flow.md).

**Diagrams**

A diagram cannot carry marks. When a model call inside Drey may write and
changes an existing draw.io or PlantUML file, the change is written at once,
also when Drey is set to ask, and the version before it is kept beside the
file. With writing off, an attached diagram is asked first
([ADR-0071](0071-unified-vault-toolset-and-agent-loop.md)). The tab shows the
change with *Before*, *Keep* and *Restore* until the owner has decided; he
cannot edit the diagram meanwhile. *Restore* works only while the file is still
as the model wrote it. Otherwise the two versions are shown side by side. A
conversation that has read private content asks before it changes a diagram
outside *Private* ([ADR-0141](0141-one-read-point.md)).

## Consequences

- Changes stay open across saving and restarts, and other tools that read the
  comment file format see them as comments.
- A large rewrite produces several cards; *Accept all* and *Reject all* settle
  them together.
- The previous version of a diagram is kept in the file beside it, not in the
  local version history, so restoring also works on another computer.
- A diagram's change takes effect before the owner has decided on it.
