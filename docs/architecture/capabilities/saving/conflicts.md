# When the file has changed

You save, but the file is no longer the one your tab started from. Whose text counts, and how does Drey make sure that your answer still fits when you give it?

## The idea

In the morning you open `Winter mode.md` on your desktop and start a paragraph. At noon you add a line on your laptop, and the sync client brings it to the desktop. In the evening you finish the paragraph and press `Ctrl+S`.

Now there are two texts. The file has the line from noon, and your tab has the paragraph. A save that just wrote would erase the line. So Drey does not write. It opens the **merge view** with three columns: the text *On disk*, the *Result*, and *Your version*. For every block that differs you take one side, both or neither, and you can edit the result.

Drey helps by preselecting. It knows a third text, the one your tab had read in the morning. If only one side changed a block since then, that side is preselected. If both did, yours is preselected and the block is marked. Nothing of this is final: **Drey never merges a note without showing you the result.**

Your answer is given for two particular texts. If the sync client brings a third one while you are still thinking, your answer no longer fits. Then nothing is written and you are asked once more, with the new text.

**No question where there is nothing to decide.** Sync clients often change the time of a file but not its text. Drey sees that the text is still the one your tab had read, and saves.

**Cancel** changes nothing. The file stays as it is, your text stays in the tab, and the button **Changed on disk** appears above the note. With it you can open the same view later. The button also appears when Drey hears of a foreign change before you save ([When others write](other-writers.md)).

## Who takes part

```mermaid
flowchart TB
    DS["DocSaveService<br/>saves a tab"] -->|"write this"| WS["writeSettled<br/>repeats until it fits"]
    WS -->|"note:save"| GW["GuardedNoteWriter<br/>finds the conflict"]
    WS -->|"what shall be written?"| Q{"Which file?"}
    Q -->|"a note"| CS["ConflictService<br/>asks you"]
    Q -->|"chat note, draft"| MT["mergeTyped<br/>joins the texts"]
    CS --> CD["ConflictDialog<br/>and buildMerge"]
    DD["DocDiskSyncService<br/>the button Changed on disk"] --> CS
```

*Finding a conflict and settling it are kept apart. The writer never decides what the text shall be.*

| Component | Decides | Does not decide |
|---|---|---|
| `GuardedNoteWriter` | that there is a conflict. It returns the text on disk and its time | what to do about it |
| `writeSettled` | whether an answer still fits, and when to ask again | what the answer is |
| `ConflictService` | that there is only one question at a time | what happens with the answer |
| `buildMerge`, `mergeResult` | how the texts are cut into blocks, what is preselected, what the result is | |
| `mergeTyped` | how typed text joins a file that another writer continues | which files are treated this way |
| `DocDiskSyncService` | how a marked tab is settled without a save | |

## The flow

### A conflict, and one more change while you decide

```mermaid
sequenceDiagram
    participant Y as You
    participant W as writeSettled
    participant G as GuardedNoteWriter
    W->>G: my text, for the file of 9:00
    G-->>W: conflict: text B, 12:00
    W->>Y: merge view: B beside mine
    Note over G: the sync client brings text C, 18:05
    Y-->>W: result 1
    W->>G: result 1, for the file of 12:00
    G-->>W: conflict: text C, 18:05
    W->>Y: merge view: C beside result 1
    Y-->>W: result 2
    W->>G: result 2, for the file of 18:05
    G-->>W: written, C kept as a version
```

*Every answer is written against exactly the text that you saw.*

**1. The writer reports the conflict.** It returns what is on disk. Nothing has been written, and no version has been made.

**2. `writeSettled` compares the texts.** If the text on disk is the one the tab had read, only the time differs. The save is repeated with the new time, without a question.

**3. `ConflictService.ask` opens the view.** Only one can be open. The other saves wait in their line, so a second question can only come from the button **Changed on disk**. It gets the answer *cancel* and the button stays. The counter `rev:`, which the ticket store raises with every write, is taken over from the disk without a question, because nobody wrote it (`settleStoreCounter`).

**4. You answer.** There are three kinds of answer:

| Your answer | What Drey does |
|---|---|
| A result, or your own version | It writes the text against the state you saw. If the result differs from your text, your text is kept as a version first and the result goes into the tab. |
| Exactly the text on disk | It writes nothing. The tab takes the text from disk, and your text is kept as a version. |
| *Cancel*, or `Esc` | It writes nothing. The tab stays dirty and gets the button **Changed on disk**. |

If other text came into your tab while the view was open, for example from the Assistant, your answer belongs to an older text. Drey then writes nothing, and the tab keeps what it has. There is one exception: if you chose exactly your own version, that text is written. The newer text stays in the tab, unsaved.

**5. The answer is written** like any other save, with the check, but always with a version of the text it replaces. The five minutes that otherwise lie between two versions do not count here. If the file has changed again, the flow starts over at step 1.

The versions follow the [limits of the history](versions.md#what-has-no-version). For a note over 2 MB, or while the history is switched off, neither of the two texts is kept.

### Without a save: the button

`DocDiskSyncService.resolveDiskChange` reads the file and opens the same view. Your answer goes into the tab, not into the file. The tab now stands on the new state of the file, and your next save goes through without a question. Because that save may fall within the five minutes, the text on disk is kept as a version at once.

### Chat notes and drafts: joined without a question

A chat note has two writers all the time. The chat adds every turn, and you may be correcting a line in its tab. Asking you after every turn would make this unusable. So `mergeTyped` joins the two texts by itself. It starts from the text the tab last read and looks where each side has changed it. A change goes into the result at the place where it was made.

| | The chat note |
|---|---|
| The tab last read | line 1, line 2 |
| The file now, after another turn | line 1, line 2, **the new answer** |
| Your tab | line 1, **a line of yours**, line 2 |
| The result | line 1, **a line of yours**, line 2, **the new answer** |

The rules for this are:

- Every line that one side added is in the result. Where both added lines at the same place, those from the file come first. If both begin with the same lines, these are in the result only once.
- Every line that one side removed is gone.
- In the frontmatter each property is settled as a whole. If both changed it, the value of the file counts. A mark that the chat has read Private content (`readPrivate: true`) always stays.

The result is written against the state it was made for, so this path has the same check as every other one. The automatic save of a draft uses it too.

## Limits of the check

- **A change that leaves the file's time as it was is not noticed.** Drey does not read and compare the whole text of the file on every save.
- **A file that is gone is no conflict.** A save creates it again. If you have moved the note with another program, there are two of them afterwards. A file outside your vaults is not created again.
- **Tickets and other files with an engine of their own** compare in their own way. If such an engine knows no times, `writeSettled` recognizes the version you have seen by its content and then sends your answer with `force`.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **An answer is written against the version it was given for**, never by force. | Otherwise a change that came in while you were thinking is lost. | `editor-conflict.spec.ts` |
| **An answer never replaces text that came into the tab after the question.** | It was given for another text. | `editor-conflict.spec.ts` |
| **Both sides are kept as versions**, whatever the five minutes say. | You may see only later that you took the wrong block. | `editor-conflict.spec.ts` for your text, `note-manager.spec.ts` and `external-save.spec.ts` for the text on disk |
| **A note is never merged without you.** `mergeTyped` is only for files that save themselves. | A wrong merge of your own text would be found much later, or never. | `editor-conflict.spec.ts` for the question, `editor.service.spec.ts` for the chat note that joins. `saveToVault` makes the choice with `isAutoSave`. |
| **A line typed into a chat note is never dropped.** | Nobody is asked, so nobody would notice. | `merge-typed.spec.ts` |

## Where a change goes

**The merge view** shall cut or preselect differently: `buildMerge` in `merge-model.ts`. It is a pure function, and picking one side everywhere must still give back that side byte for byte.

**Another writer that needs a question:** give `writeSettled` your own way to write, as `DocSaveService` does in `saveToVault`, `saveExternal` and `writeCopy`. Do not build a second loop.

**Another file that joins without a question:** it must be one that saves itself, so it belongs into `isAutoSavePath`. Think twice, because such a file has no versions either.

## Architecture decisions

- [Save conflicts and the local history](../../../09_architecture_decisions/0060-save-conflicts-and-local-note-history.md)
