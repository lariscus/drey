# 0234. From the phone Pia may add an entry to today's daily note, and nothing else of the notes

| **Status** | Proposed |
|---|---|
| **Date** | 2027-01-01 |
| **Decided by** | Owner: from the phone she may add an entry to his daily note, and nothing else. The rule for words that are not his and the way it is built were worked out on that |
| **Supersedes** | none. It narrows point 3 of [ADR-0215](0215-a-page-outside-drey-shows-the-same-chats-with-pia.md) for this one act |
| **Superseded by** | none |

## Context

The owner is out and says to his phone: "Note: clear up the licence question, by Friday". Notes and tasks are closed there ([ADR-0215](0215-a-page-outside-drey-shows-the-same-chats-with-pia.md)), so Pia answers that it works only at the computer, and the thought is lost or kept elsewhere.

The notes are closed because a phone is lost and nobody sits before the window that asks. An entry at the end of a note shows nothing of it. But a page she read can tell her what to write, and a note he wrote himself is later read as his own words.

## Decision drivers

**Must**

- From the phone no note is read, listed, searched, changed or deleted, and no answer or error says what one holds.
- Nothing he wrote is lost, neither in the file nor in an open tab.
- Words of others do not reach the note without his click.

**Weighed**, most important first

- What he dictates is written without a question.
- Little that is new to build and to keep.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Open `vault_write`** for the daily note alone | B | **Every entry on a card** | C | **A tool that only adds**, a card for words that are not his |
|---|:-:|---|:-:|---|:-:|---|
| Without a question | 4 | A question after text from others | 1 | A press for each | **★ 5** | None for his own words |
| Little to build | 2 | Each tool of the notes gets an exception | **★ 4** | A tool and a card | **★ 4** | The same, and a comparison of words |
| **Total** | 6 | | 5 | | **★ 9** | |

A also fails the first must: that tool answers with what the note holds.

## Decision

Option C.

1. **One tool, `day_entry`**, with the text, whether it is something to do, and the day it is due. It is there only in the answer to a message he sent from a page outside Drey, and only where the profile may write notes.
2. **The writer is the one of quick capture** (`DayEntryWriter`): the same note, the same entry block, the same guards. A plugin reaches it with `ctx.vault.addDayEntry` (SDK 1.296).
3. **The code decides whose words they are.** If every word of the entry stands in one message he typed in this chat, it is written at once. Otherwise it waits on a card that shows the whole entry, and he may press it on the phone. The rule does not ask what she read, so it holds for a web page, a PDF and her own words alike.
4. **The model hears only what it handed over.** If the writing fails, it hears that nothing was written. The reason stands in Drey's log alone, because it can name a folder or quote the note.
5. **The chat keeps the step although the answer breaks off.** The message then counts as answered, so the page does not send it again and no entry is written twice.
6. **A *Private* daily note takes the entry too**, whatever the model may read: adding shows nothing of it.

## Consequences

- Who holds the paired phone can write into today's daily note. He can read nothing there by it.
- If she puts his sentence into other words, he gets a card although nobody else wrote it.
- A date she works out from "by Friday" is not compared. The line under the answer shows it.
- If the note is open with unsaved text, the entry joins that text and is on the disk once he saves.
- There is no Undo on the phone: he takes an entry out at the computer.
