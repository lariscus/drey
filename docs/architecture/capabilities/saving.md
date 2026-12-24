# Saving and history

You type into a tab, and the text has to reach a file. Nothing may be lost on the way: not your new text, and not the text that was in the file before. How does Drey do this, when you are not the only one who writes?

Say you are working on `Winter mode.md`, the plan for the winter mode of Nutty Maps, the map for squirrels. You add the sentence *grey out the nuts under deep snow*. Meanwhile your phone has saved the same note, the Assistant has an idea for it, and a sync client is just bringing a version from your laptop. All of them change the same plain file, and any of them may be faster than you.

Drey does not try to keep the others away. It cannot, because a vault is an ordinary folder. It follows four ideas instead:

- **Look before you write.** A tab remembers which state of the file it started from. If the file has changed since then, nothing is written, and you are asked.
- **Keep what you replace.** The text that a write replaces is kept as a **version**, outside the vault.
- **Never leave half a file.** The new text is written beside the old file and then takes its place in one step.
- **Copy what exists nowhere else.** Text that is only in a tab is copied aside while you type, so that it survives a crash.

```mermaid
flowchart LR
    K["You type"] --> T["Tab"]
    T -.->|"a copy, every<br/>few seconds"| B[("Session<br/>copies")]
    T -->|"you save"| G{"File still as<br/>the tab knows it?"}
    G -->|no| Q["You are asked"]
    Q -->|"your answer"| G
    G -->|yes| V[("Old text kept<br/>as a version")]
    V --> F[("The file")]
    O["Phone, Assistant,<br/>sync, git"] --> F
    classDef you fill:#ffe2b8,stroke:#b86e00,color:#222
    class K,Q you
```

*One path to the file. The copies on the side are for the moments when something goes wrong.*

The question *Is the file still as the tab knows it?* is asked in one class, `GuardedNoteWriter`. It also keeps the version and replaces the file. In the window, `OpenDocsStore` holds the tabs with their text, and `EditorService` leads their saves.

A tab is **dirty** while its text differs from what Drey last read from the file or wrote to it.

## The parts

Each part has its own page. It begins with the idea and goes on to the classes, the order of their calls and the rules for changing them.

| Part | The question | Page |
|---|---|---|
| **Saving** | What happens between your keystroke and the file? | [From keystroke to file](saving/from-keystroke-to-file.md) |
| **Conflicts** | The file is no longer the one you started from. Who decides, and how? | [When the file has changed](saving/conflicts.md) |
| **Versions** | Which old texts are kept, for how long, and how do you get one back? | [Versions](saving/versions.md) |
| **Unsaved text** | What survives a crash, an exit or a change of the workspace? | [What survives a restart](saving/restart.md) |
| **Others who write** | How do tabs follow a change that did not come from you, and which writers check before they write? | [When others write](saving/other-writers.md) |

## How a file is written

Drey writes the new text into a temporary file in the same folder, makes sure that it is on the disk, and renames it over the note. Whoever reads the note at that moment, a sync client for example, finds the old text or the new text, never a mixture. If the disk is full, the old file stays as it was and you see the error.

There are two exceptions, in which Drey writes straight into the file. One is a vault file that cannot be replaced, because another program holds it open or because no temporary file can be made beside it. The other is every file outside your vaults. If the computer goes down in the middle of such a write, the file can be left incomplete. The details are on [From keystroke to file](saving/from-keystroke-to-file.md#replacing-the-file).

## Conflicts

A **conflict** means that the file changed after your tab last read or wrote it. Drey notices it when you save. It writes nothing and shows you both texts side by side. You choose block by block, and Drey writes your answer only if the file has not changed once more in the meantime. [When the file has changed](saving/conflicts.md) tells the whole flow.

## The File history

*History…* in the menu of a note shows its earlier texts. They lie in Drey's own data folder, not in the vault. By default a version is kept for 30 days, and a note keeps 50 of them.

The history is a safety net, not a backup. Your own saves make at most one version in five minutes, some files have no history at all, and other programs leave none. [Versions](saving/versions.md) says exactly what is kept.

## What lies where

| What | Where | Whose |
|---|---|---|
| Your notes | in the vault | yours, plain files |
| Drafts: untitled tabs, saved when Drey closed | in the vault, in the hidden folder `.drafts/` | yours, plain files |
| Comments and suggested changes | in the vault, beside the note: `<note>.md.review.yaml` | yours, see [Comments](comments.md) |
| Versions | `history/` in the user data folder | Drey's, removed after a time |
| Locks | `history/.locks/` in the user data folder | Drey's, gone after each save |
| Copies of unsaved text | `session-backups/` in the user data folder | Drey's, removed when the text is saved or discarded |
| Which tabs are open where | the storage of the window (`localStorage`) | Drey's |

What the last column calls Drey's does not lie in the vault. So none of it is synced or committed, and none of it can become a sync conflict itself.

All of these are unencrypted. A [Private mark](private-folders.md) decides what a model may read. It does not change how a note, its versions or the copies of its unsaved text are stored on your computer.

## What you can rely on

- **Saving a note does not silently replace a newer text**, as long as the change moved the file's time. This also holds for a tab that comes back with unsaved text after a restart, and for a file that changes again while you are being asked.
- **A save that fails leaves your text in the tab**, and the tab stays dirty.
- **Unsaved text comes back** after a crash, up to about the last three seconds. This includes files outside your vaults.
- **A file that is not UTF-8 is never overwritten by Drey.** It opens read only.

What you cannot rely on:

- **The File history is no backup.** It is limited, and it is gone with the user data folder.
- **Not every writer checks before it writes.** [The table of writers](saving/other-writers.md#who-checks-before-it-writes) says which one does.

- **Without the watcher you hear of a foreign change late**, namely when you save. The watcher is off by default.
- **Two computers do not share a lock.** What one of them does reaches the other only when the sync client has delivered the file. Then it is a conflict or an outside change like any other.

**One Drey at a time.** A second start hands its files to the running Drey. But Drey Service, Drey's background process, writes notes too, for your phone and for the coding agents. The locks (`NoteLocks`) keep these two processes apart.

## Where to find it

- [Comments](comments.md): why accepting a suggested change is not yet saving it
- [Conversations](conversations.md): how a chat is written into its note
- [Links](links.md): what happens to links when a note is renamed
- [Pulling and merging](../building-blocks/plugins/git/capabilities/pulling-and-merging.md): why git waits for your unsaved tabs
- The invariant behind this page: [one guarded writer for notes](../README.md#inv-sys-02-one-guarded-writer-for-notes)

Decisions: [conflicts, history, lock and encoding](../../09_architecture_decisions/0060-save-conflicts-and-local-note-history.md), [the session](../../09_architecture_decisions/0043-session-history.md), [no watching by default](../../09_architecture_decisions/0018-manual-refresh-no-file-watcher.md) and [the optional watcher](../../09_architecture_decisions/0045-optional-vault-file-watcher.md).
