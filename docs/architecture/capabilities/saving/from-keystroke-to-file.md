# From keystroke to file

You type a sentence and press `Ctrl+S`. What happens until it is in the file, and what happens when it cannot get there?

## The idea

A keystroke changes only the tab. The file changes when you save. You add *grey out the nuts under deep snow* to `Winter mode.md`, and the tab is dirty. It stays so until you save, even if you look at ten other notes in between. Switching tabs never asks you to save. Only closing does.

A save sends two things to the main process: the text, and the time the file had when the tab last read or wrote it. The time is the important part. The tab says with it: *this text is meant for that state of the file*. The main process can then see for itself whether that state is still there.

The look at the file and the writing must be one step. If your phone could save between them, its text would be gone without a word. So the main process takes a **lock** for this one note first. Drey Service takes the same lock when it saves for the phone.

```mermaid
flowchart TB
    S["You save"] --> L{"Is the lock<br/>of the note free?"}
    L -->|"not within 10 seconds"| X["Nothing is written,<br/>the tab stays dirty"]
    L -->|yes| U{"Is the file<br/>UTF-8?"}
    U -->|no| X
    U -->|yes| T{"Does it still have<br/>the time the tab knows?"}
    T -->|no| C["Conflict:<br/>you are asked"]
    T -->|yes| V["Keep the old text<br/>as a version"]
    V --> R["Replace the file"]
    R --> P["Tell the plugins"]
    classDef you fill:#ffe2b8,stroke:#b86e00,color:#222
    class S,C you
```

*Everything between the lock and the replaced file is one step for the others.*

### When Drey saves without being asked

Normally only you save: with `Ctrl+S`, with the save button, with *Save all*, or with *Save* in a question before a tab closes. There are some exceptions.

- **Chat notes and drafts save themselves**, 0.8 seconds after the last keystroke. A chat note is the file of a conversation. A **draft** is a file in `.drafts/`. You never chose a place for it, so Drey does not ask you to look after it.
- **Some actions include a save.** You tick a task by clicking its box, you mark a note as a concept, or you build a concept. These would have no effect if the change stayed in the tab. If the note had other unsaved changes, they are saved along with it.
- **A change by a model** to a file that is open in a tab is made in the tab and saved from there, unless it is only suggested. [When others write](other-writers.md) has more about it.
- **A copy gets the text of the tab.** If you duplicate a note in the Files panel, or copy and paste it there, while its tab has unsaved changes, Drey saves the text of the tab into the copy (`writeUnsavedInto`). The note itself is not saved, and its tab stays dirty.

A diagram in the draw.io editor and a comment are also written at once, but not on this path.

A save of an unchanged tab does nothing. An untitled tab has no file yet, so saving it asks for a place.

## Who takes part

```mermaid
flowchart TB
    subgraph W["The window"]
        ES["EditorService<br/>one save after another"] --> DS["DocSaveService<br/>sends the save, takes the answer"]
    end
    subgraph M["The main process"]
        NM["NoteManager<br/>the steps of a note save"] --> VM["VaultManager<br/>finds the file in the vault"]
        NM --> PH["PluginHost<br/>save hooks"]
        AW["atomicWriteFile"]
    end
    subgraph P["packages/workspace, also used by Drey Service"]
        GW["GuardedNoteWriter<br/>checks and writes"]
        GW --> NL["NoteLocks"]
        GW --> NH["NoteHistoryStore"]
    end
    VM --> GW
    GW --> AW
    DS -->|"note:save"| NM
```

*The window never touches the file. The decision to write is made in one class.*

| Component | Decides | Does not decide |
|---|---|---|
| `EditorService` | which kind of save it is, and that saves run one after another | how a file is written |
| `DocSaveService` | what the tab takes over from the answer | whether the file may be replaced |
| `NoteManager` | the steps around the write: the `updated:` field, the line ends, the plugins | whether there is a conflict |
| `VaultManager` | which file a path means, and whether the vault may be written | the order of check, version and write |
| `GuardedNoteWriter` | whether the write takes place | what happens after a conflict |
| `NoteLocks` | who may write a note now, across processes | what is written |
| `ExternalFileGate`, `saveGuarded` | the same for files outside your vaults | |

`GuardedNoteWriter` lies in a package of its own, because Drey Service uses it too. It gets the function that replaces a file handed in: Drey passes `atomicWriteFile`, the service passes `atomicReplace`.

## The flow

### A save that goes well

```mermaid
sequenceDiagram
    participant E as EditorService
    participant D as DocSaveService
    participant N as NoteManager
    participant G as GuardedNoteWriter
    participant P as Plugins
    E->>E: wait for the saves before this one
    E->>D: saveToVault(tab)
    D->>N: note:save (text, time, line end)
    N->>N: touchUpdated, restore the line ends
    N->>G: write, through VaultManager.writeGuarded
    G->>G: take the lock, read time and text
    G->>G: compare, keep a version, replace
    G-->>N: written (text, new time)
    N->>P: emitNoteSaved, one plugin after another
    P-->>N: perhaps a changed text
    N-->>D: text and time as they are on disk now
    D->>D: adoptWritten: the tab is clean
```

*The file is on disk before the first plugin hears of it.*

**1. The keystroke.** The editor hands every change to `EditorService.updateBuffer`. It puts the text into the record of the tab (`OpenDoc`). The record holds two texts, `savedContent` and `bufferContent`, and the tab is dirty while they differ. For a chat note or a draft it also starts the clock of the automatic save.

**2. The save gets in line.** `EditorService.save` runs one save after another. The tab is looked up only when its turn comes, so the save takes the text as it is then. Without this queue, a second save during a slow first one would be dropped or overtake it. While a merge view is open, the saves behind it wait.

**3. The kind of save.** `saveNow` chooses the way: a vault note goes through `saveToVault`, a file outside the vaults through `saveExternal`, an untitled tab through `saveAs`.

**4. `NoteManager.saveNote` prepares the text.** If the note's frontmatter, the block of properties at its top, has an `updated:` field, it is set to now (`touchUpdated`). Drey never adds anything to a note that did not have it, because the frontmatter may belong to another tool. Then the line ends of the file are put back.

Some files belong to a plugin that has an engine of its own, such as the tickets of Crew. For them a **document route** takes the save at this point. Nothing below happens then, and the plugin answers for the check itself.

A ticket is never written past its engine, not even right after the start, when Crew is still connecting. Until the engine has said where the tickets lie, `TicketDocuments` treats every file that looks like a ticket's document as one. Its save waits for the engine's first answer. If there is none, the save is refused: Drey says that Crew is not connected and that your text stays in the tab. The next save asks again.

**5. The lock.** `NoteLocks` creates a small file. Its name is computed from the note's real path (`lockNameOf`), so every way of writing the path leads to the same lock. Only one process can create it. A holder that has died or is older than 30 seconds loses the lock, so a crash blocks nobody for long. Somebody who waits gives up after ten seconds, and at once if the folder of the locks cannot be used. Then nothing is written, and you read that the note was not saved.

**6. The check.** `GuardedNoteWriter` reads the time of the file and then its text. Two milliseconds of difference count as equal, because file systems round. If the file is gone, a save creates it again without asking.

**7. The version.** If the old text differs from the new one, it goes into the history. For your own saves this happens at most every five minutes ([Versions](versions.md)). If the version cannot be written, your save goes on, because losing the new text would be worse. The log says so.

**8. The file is replaced**, as described [below](#replacing-the-file).

**9. The plugins are told.** A plugin can register an **on-save step** (`onNoteSaved`). The search over tags and tasks refreshes its index here, and git looks at the state of the file. `PluginHost` calls these steps one after another. An error in one of them is logged and does not stop the next. A step may change the note again and return the new text. The answer to the window waits for all of them, so a slow plugin makes the tab look unsaved for longer. An automatic save skips these steps. The indexes hear of it in another way (`noteWritten`).

**10. The tab takes the answer.** `adoptWritten` takes the text and the time as they are on disk now. If you went on typing during the save, your newer text stays in the tab, and the tab stays dirty.

### When it fails

| What happens | What you see | The file |
|---|---|---|
| The lock does not come free | *Not saved*, the tab stays dirty | unchanged |
| The file has changed | the [merge view](conflicts.md) | unchanged |
| The disk is full | the error, the tab stays dirty | unchanged |
| The file is write-protected | the error, the tab stays dirty | unchanged |
| The file is not UTF-8 any more | the reason, the tab stays dirty | unchanged |

Nothing tries again by itself. An automatic save that failed waits for your next keystroke.

### Replacing the file

`atomicWriteFile` makes a temporary file beside the note. Its name starts with a dot, so the file tree, the indexes and the watcher do not see it. The function writes the text, flushes it to the disk and renames the file over the note. If a virus scanner holds the note for a moment, the rename is tried three more times within about 170 milliseconds.

Two kinds of failure are treated differently, and the difference matters:

- **The text itself cannot be written**, for example because the disk is full. The temporary file is removed, the note stays as it was, and the error reaches you. Writing straight into the note would empty it first and then fail in the same way.
- **Only the way through the temporary file fails**: no temporary file can be made, or another program holds the note and the rename keeps failing. Then Drey writes straight into the file, so that a save works wherever a plain write would. If the computer goes down in the middle of it, the file can be left incomplete.

Drey Service has no such way out when it saves for a phone or a worker. There the save is refused.

### Files outside your vaults

You open a text file from the Explorer that lies in no vault. `ExternalFileGate` lets the window read and write only files that the main process itself received from the system or listed in a folder. `saveGuarded` then does the same check under the same lock and keeps a version, but three things are different:

- **It writes in place.** The file may have hard links or permissions of its own, and a rename would replace them. If the write fails, the old text is put back. After a power cut nobody can do that.
- **It adds nothing and tells nobody.** There is no `updated:` and there are no on-save steps. A file that is gone is not created again.
- **It has a limit.** A file over 50 MB is neither opened nor saved.

### Save as

`saveAs` asks for a place, and `DocSaveService.writeCopy` writes the text there. If a note already lies at that place, Drey first reads its state, or takes it from its open tab. The write is then checked like any other, and the replaced text is always kept as a version. A draft that is saved to another place disappears from `.drafts/`.

### Encoding and line ends

Drey reads and writes UTF-8. A file in another encoding would lose letters when it is read, so a text made from that reading must never replace it. `VaultManager.readFile` marks such a file (`otherEncoding`), and its tab takes no typing and says why. `GuardedNoteWriter` refuses the write once more (`assertUtf8File`), for every writer and also after an answered conflict. *Save as…* makes a new file from the text as shown and leaves the original alone.

A byte order mark, an invisible sign at the start of some files, stays where it was.

The editor works with Unix line ends. A file that has Windows line ends gets them back when it is saved. If a file mixes both, a save from the tab turns all of them into Windows line ends. Writers that change single lines of a closed note, such as a renamed tag, leave every other line as it was (`keepEachLineEnding`).

## What is written where

| Where | What | Read by |
|---|---|---|
| The note | the text, with a new `updated:` if it had one | everybody |
| `history/<vault id>/` | the text that was replaced | [Versions](versions.md) |
| `history/.locks/` | who is writing which note at this moment | Drey and Drey Service |
| `OwnWriteLedger`, in memory | the time of the write | the watcher, so that it does not report your own save as a foreign change |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Every write that replaces a note goes through `GuardedNoteWriter`.** Use `VaultManager.writeGuarded` in Drey, `NoteGuards` in the service. | A plain write skips the lock, the version and the check of the encoding. | *No test and no lint rule notices a new plain write.* |
| **Compare and replace under the same lock.** | Otherwise two saves both find the old state, and the later one erases the earlier. | `save-race.spec.ts`, with two real processes |
| **Read the time first, then the text.** | A save between the two then leaves an old time beside a new text, and Drey asks once too often. The other way round it would overwrite. | `disk-tool-vault.spec.ts`, but only for Crew's agents. *For a tab and for `GuardedNoteWriter` no test holds it, only comments in the code.* |
| **A text that cannot be written leaves the old file.** | A full disk would otherwise cost you the note. | `safe-file.spec.ts`, for files outside the vaults `external-save.spec.ts` |
| **Never replace a file that is not UTF-8**, not even when forced. | The history keeps text and could not hold the original. | `other-encoding.spec.ts` in `note-history/`, `rewrite-file.spec.ts` |
| **Never add frontmatter.** | The file may belong to another tool. | `note-manager.spec.ts` |
| **The answer to a save never replaces newer typing.** | You type on while the save runs. | `editor.service.spec.ts` |

## Where a change goes

**Another writer inside Drey:** call `VaultManager.writeGuarded`. Pass the time at which you read the file (`baseModifiedMs`), a name for the history (`origin`) and `mustExist` if the note may have been moved meanwhile. Then decide what a conflict means for your writer. `rewriteFile` is a good example, and plugins get it as `ctx.vault.rewrite`. A new `origin` needs its words in `historyOriginLabel`.

**Something that shall happen after every save:** register `ctx.save.onNoteSaved` in the main part of a plugin. Start slow work there without waiting for it, because the save waits for you.

**Another kind of file that saves itself:** `isAutoSavePath` in `shared/structural-folders.ts`. The same function also keeps these files out of the history.

## Architecture decisions

- [Conflicts, history, lock and encoding](../../../09_architecture_decisions/0060-save-conflicts-and-local-note-history.md)
- [Files from outside](../../../09_architecture_decisions/0054-opening-files-from-the-os.md)
