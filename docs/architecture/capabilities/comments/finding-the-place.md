# Finding the place again

A comment points at a sentence. You write three paragraphs above it, change a word in it, and in the evening git brings a new version of the note. How does the comment stay at its sentence?

## The idea

The comment file records two things: the **words** of the passage and its **position** in line and column. While you type in Drey, neither is needed. The editor moves the passage along with every edit, so typing above it does no harm.

But there are moments in which nobody has moved anything along: another program has changed the note, or you open it after a week. Then Drey must search. For this there are two rules, because a mistake weighs differently.

**A comment may stand in the wrong place, but it should not get lost.** So Drey searches generously. If it finds only a similar sentence near the old place, the comment goes there.

**A suggested change must not stand in the wrong place.** Accepting it replaces words. If there are two sentences with *deep snow* and the new words go into the wrong one, the note is damaged. So Drey searches strictly here: the words must stand there exactly, and so must the words around them. If there is any doubt, the change has no place.

## Who takes part

```mermaid
flowchart TB
    E["Editor<br/>moves passages while you type"] -->|"position now"| R["ReviewDoc<br/>the comments of one open note"]
    F[("Comment file:<br/>words, position,<br/>words around")] --> R
    R -->|"a comment"| A["reanchor<br/>generous"]
    R -->|"an open change"| L["locatePlaces<br/>strict"]
    A --> S["Card beside the passage,<br/>or at the top: Detached"]
    L --> S
```

*One file, two rules. Which one counts depends on what an error would cost.*

| Component | Decides | Does not decide |
|---|---|---|
| `ReviewDoc` | which position counts now, and what is written back when you save | |
| `reanchor` | where a comment stands | whether something may be replaced there |
| `locatePlaces` | whether every place of a change is found beyond doubt | what is shown if not |
| `placeLane` | how the cards share the space beside the text | |

## A comment

`reanchor` tries this order and stops at the first hit:

1. **the exact words.** If they stand there several times, the nearest to the old position counts;
2. **the old position**, if at least half of the words there are still alike (similarity 0.5, compared by pairs of letters);
3. **a similar text** within 60 lines (similarity 0.7). Passages under eight letters are not looked for in this way, because three letters resemble too much.

If nothing is found, the comment is **detached**. Its card moves to the top and says so. It is not deleted, and at the next search it can find its place again.

A comment without a passage belongs to the note as a whole.

### Where a comment can go wrong

The exact words win over the old position. Suppose the comment is on *February* in the plan, and *February* also stands in a list further down. You change the plan to *April*. At the next search the comment moves to the list.

## A suggested change

A change can have several places. If the Assistant renames *acorn* to *nut* in ten sentences, that is one change with ten places. For each place Drey records up to 32 letters before and after it, on the same line. If the place is a whole line, it records the lines above and below.

`locatePlaces` accepts a place only in one of these cases:

1. the editor has carried it there, and the words stand there;
2. it is at the recorded position, with the same words around it;
3. the words with the same surroundings stand exactly once in the note.

A proposal in the text looks for each of its places on its own (`partsOf`), so one that is missing does not hold back the others. The marks of a card and a decision of **Build** need them all: if one of ten places is missing, the whole change has no place. The same holds if the places overlap or stand in another order. The card says that the change can no longer be placed, and only **Reject** is left. If you undo your edit or paste the text back, Drey finds the change again: it looks as soon as you pause for 0.3 seconds.

A change from a time when Drey did not record the surroundings yet is found by 1, or by 2 if its words stand in the note only once. A suggestion that another program wrote is searched like a comment.

## When Drey searches, and when it writes

```mermaid
sequenceDiagram
    actor Y as You
    participant E as Editor
    participant R as ReviewDoc
    participant F as Comment file
    Y->>E: open Winter mode.md
    R->>F: read
    R->>R: search every place
    Y->>E: type above the comment
    E->>R: passages moved along
    Y->>E: save
    R->>F: new lines and columns, only where they changed
    Note over F: an agent answers in a thread
    F-->>R: the file was changed
    R->>R: search every place again
```

*Between two searches the editor is the better witness. After a foreign change it no longer counts for comments.*

- **On opening**, and whenever the file is read again because somebody else wrote it, every comment is looked for again. For open changes the position in the editor still counts.
- **Your own changes** to a comment leave every comment that has a place where it is. Only those without a place are searched for again.
- **On saving**, `ReviewDoc` writes the new positions, and `anchored_text` if the words are others now. It never touches `selected_text`. That is the promise what the comment was about. If you have deleted the passage completely, its last position stays recorded.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **An open change is placed by `locatePlaces` only, never by similarity.** | New words would land in the wrong sentence. | `place-fit.spec.ts`, `change-fit.spec.ts` |
| **All places or none.** | A renamed term would be half renamed. | `review-doc.spec.ts`, `suggestions.service.spec.ts` |
| **A position alone proves nothing.** | After an insertion above, other words may stand there that happen to be the same. | `place-fit.spec.ts`: *stale coordinates holding the same words by chance do not count* |
| **Never rewrite `selected_text`.** | After a few edits nobody would know what the comment meant. | `review-doc.spec.ts` |
| **A comment without a place is shown.** | It would be lost without a word. | `reanchor.spec.ts`, `review-doc.spec.ts` |

## Where a change goes

**Other thresholds for comments:** the constants at the top of `reanchor.ts`. MRSF leaves them to each program.

**Something new that points into a note:** decide first what an error costs. If something is replaced there, use `locatePlaces`. If you only show something, use `reanchor`.

## Architecture decisions

- [Comments in a file beside the note](../../../09_architecture_decisions/0113-comments-and-suggestions-as-mrsf-sidecars.md)
- [What a model finds waits for you, what you asked for is written](../../../09_architecture_decisions/0174-a-requested-change-is-written-at-once.md)
