# 0174. A change the user asks for is written at once, and what a model finds by itself is proposed

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-26 |
| **Decided by** | Owner, from drawn pictures; where the texts are kept and how a passage is named were worked out while building |
| **Supersedes** | [ADR-0124](0124-pia-s-changes-are-tracked-changes.md) for conversations |
| **Superseded by** | none |

## Context

A user works on a text together with a model: he says what he wants, reads the result, and
says the next thing. In Drey every change of an existing note waited beside it until he
accepted it, also a change he had asked for a moment before
([ADR-0124](0124-pia-s-changes-are-tracked-changes.md)). So he confirmed what he had just
ordered, change by change, on narrow cards that often held a whole table row.

It also made each change slow. The model had to copy the old passage letter by letter, write
the new one and give a reason. Half of what it wrote was text that already stood in the note.

A review is different. There the model finds something nobody asked it to change, and the
user reads it later.

Words used here: a *step* is what one request changed in one note, with the text from before
it. A *place* is one passage, table row or table column that differs.

## Decision drivers

**Must**

- No text of the user is lost: not what stood there, and not what he types meanwhile.
- What differs is worked out by the program. The model does not describe, mark or count it.
- A change nobody asked for never gets into a note by itself.

**Weighed**, most important first

- The user reads a finished text, and the comparison only when he wants it.
- One request costs one decision at most.
- Search, Git and other programs read the same text as he does.
- The model writes little besides the new text.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Written at once:** the text before is kept, Undo and a comparison on demand | B | **Waiting changes, accepted together:** as before, with one button for all of a request | C | **A second version:** the model writes a copy, and the user takes it over |
|---|:-:|---|:-:|---|:-:|---|
| Finished text first | **★ 5** | The note is the result | 2 | Old and new stand together until he accepts | 4 | Finished, but in another document |
| One decision at most | **★ 5** | None, unless he takes something back | 3 | One each time, also when all is well | 3 | One each time |
| Everybody reads the same | **★ 5** | The note is the text | 2 | Others read the old text until he accepts | 2 | As B |
| Little to write | **★ 4** | New text, and the name of the passage | 2 | New text and a reason for each change | 1 | The whole document |
| **Total** | **★ 19** | | 9 | | 10 | |

## Decision

Recommended: A. What the user asks for in a conversation is written into the note at once,
and Drey keeps the text from before until he is done with it. What a model finds by itself
is proposed.

*Finished text first* and *one decision at most* decided against B, *little to write*
against C.

**What is written and what waits**

1. In a conversation the model has two tools. `vault_edit` writes. `vault_propose` puts a
   proposal beside the note, with a reason, as
   [ADR-0113](0113-comments-and-suggestions-as-mrsf-sidecars.md) describes. That record
   now speaks only of such proposals.
2. A review pass, an answer in a comment thread and a caller that does not ask for direct
   writing can only propose. The program sees to it, not the prompt.
3. There is no setting for it.
4. The questions that stood before a write stay: after text from others
   ([ADR-0152](0152-a-change-is-asked-after-text-from-others.md)), in a conversation that
   has read private notes ([ADR-0141](0141-one-read-point.md)), and where changing files
   is switched off. Diagrams stay as they are ([ADR-0124](0124-pia-s-changes-are-tracked-changes.md)).

**The step**

5. The text before is kept before the write. When it cannot be kept, nothing is written.
6. All writes of one request to one note are one step. A note the request made itself has none.
7. The steps lie in Drey's own data on this computer, not in the vault. They outlive a
   restart, follow a renamed note, and go with *Done*, with Undo, with the note, or after 30
   days. The local versions ([ADR-0060](0060-save-conflicts-and-local-note-history.md)) are
   kept besides.
8. A tab with unsaved typing takes the change and stays unsaved.
9. A program connected from outside leaves a step too. It is asked as before, and a step that
   cannot be kept does not stop it.

**The comparison and Undo**

10. The places come from the two texts alone, by one function that every view uses.
11. Undo compares three texts: before, after and now. What the user typed stays. Where he
    wrote in the same place, both texts are shown and he chooses.
12. Undo takes back a whole step, several steps or one place.

**Naming a passage**

13. The model may name a table cell by row and column, or a passage by its first and last
    words. The program finds it in the text the model was given and requires the full old
    passage unchanged, exactly once, in the note as it is now. Otherwise nothing is written.
14. A whole note is only overwritten when the model has seen all of it as it is now.

## Consequences

- A wrong change stands in the note until the user notices it. The marks in the margin and
  the line in the chat are there for that.
- In a conversation the model decides by the wording whether something was asked for. A wrong
  choice costs one Undo or one *Accept*.
- The text of a note lies a second time on the computer while a step is open, also that of a
  private one, as with the local versions.
- A step does not travel to another computer. The change does.
- A request writes about 60 percent less than before, counted on one example with two table
  cells.
