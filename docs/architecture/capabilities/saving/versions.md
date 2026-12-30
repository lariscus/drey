# Versions

You notice today that a paragraph was better yesterday. Does Drey still have it, how do you get it back, and why is it sometimes not there?

## The idea

Whenever Drey is about to replace the text of a note, it first puts the old text aside. This is a **version**. `Winter mode.md` once said *hide the nuts*. Today it says *grey out the nuts*. The version from before that save still has the old words.

A version answers the question: *what was in the file before this write?* It remembers who was about to write. So the list does not only show times, but says *Before a save*, *Before a link update* or *Before a write by Ben*.

The versions lie outside the vault, in Drey's own data folder. If they lay beside your notes, your sync client would copy them, git would commit them, and they could become conflicts themselves.

You do not want hundreds of versions that differ by one word. So there are limits, and the most important one concerns your habit of pressing `Ctrl+S`: **your own saves make at most one version in five minutes.** The others do not have this limit, because you did not see their changes coming. Only a coding agent, which may write a hundred times in one run, leaves one per run.

Restoring is careful too. **Restore** puts the old text into the tab, not into the file. You look at it, you can undo it, and only your save makes it real.

## When a version is made

| Who writes | A version of the replaced text |
|---|---|
| You, with a save | not if the note already has a version from the last five minutes, whoever caused it |
| A coding agent of Crew, through Drey's note tools | once per run: the text before its first change. Once more if another writer's version came in between |
| A coding agent of Crew, with its own program | when the program ends, for each note that is another one now, was moved or was deleted: the text from before. Also before each message to the agent, so that what you wrote in between is kept |
| Everybody else: the Assistant, a plugin, your phone, a link update, *Save as…* onto a note, your answer to a conflict | every time |

A version that would be equal to the newest one is not written. Line endings do not count: a tab gives its text without the carriage returns of the file.

Some texts are in no file yet, only in a tab. The window has them kept (`DocDiskSyncService`, `captureNoteHistory`) when they are about to disappear:

- You take the text from disk or a mixed result in a [conflict](conflicts.md): your own text is kept.
- You restore a version: the saved text and, if it differs, the unsaved text are kept.
- You delete a note that has unsaved changes: the unsaved text is kept.
- A clean tab follows a [foreign change](other-writers.md): the text it showed is kept. For a change by another program this is the only version there is.

### What has no version

- Files that are not Markdown: diagrams, pictures, files of comments. The one exception is a text file outside your vaults that you edit in Drey.
- Chat notes and drafts, because they save themselves all the time.
- Notes over 2 MB.
- Anything written while the history is switched off in Settings → *Vault*.
- What other programs replace, including git, unless an open tab of the note follows the change.

The own program of an agent writes past Drey, so nobody can keep a version in the moment before. Instead, Drey Service copies the notes in the folders the agent is told of before the program starts, and compares them afterwards. A note anywhere else is not covered.

If a version cannot be written, your own save goes on. The phone and Crew's agents are refused instead: nobody sits in front of them who would notice the loss.

## Who takes part

```mermaid
flowchart TB
    GW["GuardedNoteWriter<br/>before each replacement"] -->|capture| NH["NoteHistoryStore"]
    SG["saveGuarded<br/>files outside the vaults"] -->|capture| NH
    TAB["The window<br/>text that only a tab holds"] -->|"history:capture"| NH
    VM["VaultManager<br/>renames and moves"] -->|rename| NH
    ST["Start of Drey"] -->|sweep| NH
    HS["HistoryService<br/>the dialog"] -->|"list, read"| NH
    NH --> IX[("index.json<br/>and the versions")]
```

*One class keeps all versions, in Drey as well as in Drey Service.*

| Component | Decides | Does not decide |
|---|---|---|
| `NoteHistoryStore` | whether a text is kept: the kind of file, the size, the five minutes, the run, the equality | whether the note may be written |
| `prune` | which versions go | when |
| `NoteLocks` | who may change the history of a vault now | |
| `HistoryService` | for which tabs the dialog is offered, and what a restore keeps first | how versions are stored |

## The flow

### Keeping a version

```mermaid
sequenceDiagram
    participant G as GuardedNoteWriter
    participant H as NoteHistoryStore
    participant D as Disk
    G->>H: capture(old text, who writes)
    H->>H: a kind of file that is kept, small enough, switched on?
    H->>H: take the lock of this vault's history
    H->>D: read index.json and entries.json
    H->>H: five minutes, same run, or same text? then stop
    H->>D: write the version, then entries.json without the expired ones
    H-->>G: kept, or not
    G->>D: replace the note
```

*The version is on disk before the note changes.*

All work of one process runs in a queue. The lock of the vault's history keeps the other process away. It is another lock than the one of the note, which `GuardedNoteWriter` holds at the same time.

### Where a version lies

```
history/
  .locks/                         the locks, for notes and histories
  .before-runs/<run>/             the notes as they were before an agent's program; gone when it is over
  .before-runs/aside/             texts from there that have no version: over 2 MB, or not UTF-8
  <vault id>/
    index.json                    path of the note -> folder id
    index.last.json               the same once more
    <folder id>/
      entries.json                the versions of this note, oldest first
      <time>-<random>.md          the text of one version
```

The folder has a random name instead of the path of the note. A deep path inside the user data folder would run into the limit for path lengths on Windows, and a rename would have to move folders. This way a rename changes one line in `index.json`.

Files outside your vaults share one index of their own (`OUTSIDE_VAULTS_HISTORY_ID`). The window can read those versions only while the main process serves the file itself.

### What makes versions disappear

`prune` removes versions older than 30 days and keeps the 50 newest ones of a note. You can change both numbers in the settings. One version is protected from the count: the newest one that was not caused by an agent of Crew. Otherwise an agent with many runs could push out your last own text.

`prune` runs when a note gets a new version, and for all notes at every start of Drey. The second one is called `sweep`, and `buildAppServices` starts it. It runs in the background and nothing waits for it. Drey Service does not sweep.

### When the list is damaged

`index.json` is the only place that says which folder belongs to which note. If it were taken as empty because of one failed read, the next version would write a new, short list, and all other notes would have lost their history. So the reading distinguishes three cases (`readStoredList`):

| What is found | What Drey does |
|---|---|
| No `index.json` | It uses `index.last.json`. If that is missing too, the history is empty. This is the normal beginning. |
| A file that cannot be read now | It tries again a few times. Then this one version is not kept, and nothing is changed. |
| A file whose content is damaged | It tries again a few times, because another program may be writing it. Then it uses `index.last.json`. Before a new list is written, the damaged one is set aside as `index.json.damaged-<time>`. |

If `entries.json` of a note is damaged or missing, the versions are found again by their file names, which contain their time. Only who wrote is no longer known. The list then says *Found again, its list was damaged*.

### When a note moves

`VaultManager.renameEntry` calls `rename` after every rename or move in Drey, also for a whole folder and into another vault. If the new path already has a history from an earlier note, the two lists are merged. A move by one of Crew's agents through Drey's note tools does the same.

A rename by another program or by git is not noticed. The note then begins a new history, and the old one stays under the old path until it expires. This holds for notes and for folders inside a vault. If the folder of a vault itself was moved, its notes find their versions again once you show Drey the new place ([the vault layer](../../building-blocks/vault-layer/README.md#workspacemanager-workspaces)). A copy also begins without a history. If the note had unsaved changes when you copied it, the copy gets this text, and its first version is the saved text of the note.

A deleted note keeps its versions until they expire, but Drey has no way to open them, because the dialog needs an open note. If you create a note with the same path, you see them again. A vault that you remove from the plain vault list and add again gets a new id. Its older versions are not shown any more.

### Getting a text back

1. *History…* calls `HistoryService.show`. The dialog compares the chosen version with the text in the tab.
2. **Restore** first keeps the saved text and the unsaved text as versions. This matters because the save that follows is an ordinary one of yours, and the five minutes might leave it without a version.
3. The old text goes into the tab as one edit, and one undo takes it back.
4. You save, and only now does the file change.

A tab whose file is not UTF-8 takes no text, so nothing can be restored into it.

### The same history in Drey Service

Drey Service has no window and no `VaultManager`, but it keeps versions with the same classes. `NoteGuards` gives it one `GuardedNoteWriter` with one `NoteHistoryStore`. `DeviceNoteWriter` uses them when it saves for the phone, `GuardedVaultWrites` for Crew's agents. Both write the same folders as Drey, so *History…* shows their versions too.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Keep the version before the note is replaced.** | After that the old text exists nowhere. | `save-race.spec.ts`: the kept text is the replaced one |
| **A list that cannot be read is not an empty list.** | One failed read would erase the history of a whole vault. | `note-history-damage.spec.ts` |
| **Only your own ordinary save is slowed down to five minutes.** The limit applies only to a write that is passed with `throttled: true`, and no other writer may pass that. | You did not see the other changes coming. | `note-manager.spec.ts`, `note-history-store.spec.ts` |
| **An agent never pushes out your last own text.** | Its runs may write hundreds of times. | `note-history-store.spec.ts` |
| **Every change of the history runs under the lock of its vault.** | Drey and Drey Service write the same `index.json`. | *No test lets two processes change one index at the same moment. In `save-race.spec.ts` they use it one after the other.* |
| **A phone or an agent writes nothing if the version fails** (`versionRequired`). | Nobody is there to notice. | `worker-write-history.spec.ts`, `notes-service-history.spec.ts` |
| **Restoring writes no file.** | You shall see the old text before it counts. | `history.service.spec.ts` |

## Where a change goes

**Other limits:** the defaults are in `shared/app-config.ts`, under `vault.history`. The five minutes and the 2 MB are constants in `note-history-store.ts`.

**Another kind of file with a history:** `holds` in `note-history-store.ts` and `canShow` in `history.service.ts`. Both must say yes, or you keep versions that nobody can open.

**Another writer in the list:** pass an `origin` and give it words in `historyOriginLabel`. A plugin gets *Before a change by …* with its id by itself, except Tags: a tag renamed or merged reads *Before a replace across notes*, as a replacement in the Search panel does.

## Architecture decisions

- [Save conflicts and the local history](../../../09_architecture_decisions/0060-save-conflicts-and-local-note-history.md)
