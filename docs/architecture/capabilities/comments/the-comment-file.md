# The comment file

You answer a comment in the same second in which a coding agent writes one into the same note. Then you rename the note. Why are both comments still there, and why do they still belong to this note?

## The idea

The comments of `Winter mode.md` are in `Winter mode.md.review.yaml`, in the same folder. The file is made with the first comment and removed with the last one. A settled thread stays in it.

It is text in the format [MRSF 1.0](https://raw.githubusercontent.com/wictorwilen/MRSF/main/MRSF-v1.0.md), a draft for comments beside Markdown files. Other programs that know the format, such as the plugin Sidemark for Obsidian, can read your comments, and Drey can read theirs.

**Nobody writes the file as a whole.** A tab may have read the file an hour ago. If it wrote back what it knows, everything that others wrote since would be gone. So a writer only says what changes: add this comment, change these fields of that one, remove a third. One class, `CommentFiles`, takes the lock, reads the file as it is now, applies these changes and replaces it.

**A change can come too late.** You accept a proposal, but the Assistant has just replaced it with another. The change says which text you had before you. If the file says something else by now, this one change is left out, all others are applied, and Drey tells you.

**The file follows its note.** Whatever Drey does to the note, it does to the comment file too: move, copy, delete. A new note never gets the comments of an old one that had the same name.

As long as the note lies beside it, you do not see the comment file in the Files panel, and neither the search in all notes nor the lists of notes that a model gets show it. (The tools for repositories do.) If the note is gone, the file appears, so that you can find your comments again.

## What is in it

One entry is one comment:

```yaml
mrsf_version: "1.0"
document: Winter mode.md
comments:
  - id: 3f0c…
    author: Assistant
    timestamp: 2027-03-01T09:12:00.000Z
    text: Below one metre the squirrel still digs, so only the deep ones are lost.
    type: suggestion
    resolved: false
    line: 4
    end_line: 4
    start_column: 13
    end_column: 32
    selected_text: nuts under deep snow
    x_drey_proposed: nuts under more than one metre of snow
```

| Field | What it holds |
|---|---|
| `id`, `author`, `timestamp`, `text` | who said what, and when |
| `resolved` | whether the thread is settled |
| `reply_to` | the comment that this one answers. An answer to an answer joins the same thread. If you delete the first comment, its answers go with it |
| `line`, `end_line`, `start_column`, `end_column` | where the passage was when it was last recorded |
| `selected_text` | the words the comment is about. Drey never rewrites them |
| `anchored_text` | the words at this place now, if they are others |
| `type`, and all fields that start with `x_drey_` | what a suggested change or the record of a diagram needs: the new words, further places, the words around them, how it ended. `x_drey_wordings` holds the answers that a question offers |

MRSF has no field for proposed words, so Drey uses names of its own. Another program therefore shows a suggested change as an ordinary comment, without the new words. The other way round, `MrsfSidecar` (this file in memory) keeps every field and every YAML comment that it does not know. It does not write a file that it cannot read, or one of another major version of the format. The note then shows a warning. All fields are in the [format specification](../../../../specs/frontmatter-schema.md).

## Who takes part

```mermaid
flowchart TB
    subgraph WIN["Window"]
        CS["CommentsService<br/>comments of the open notes"] --> OB["CommentOutbox<br/>sends, tries again"]
    end
    subgraph MAIN["Main process"]
        VM["VaultManager<br/>moves, deletes, saves"]
        VT["VaultTools<br/>a model's tools"]
        CF["CommentFiles"]
        VM --> CF
        VT -->|"single changes"| VM
    end
    subgraph DS["Drey Service"]
        DV["DiskToolVault<br/>a coding agent's tools"] --> CF2["CommentFiles"]
    end
    OB -->|"single changes"| VM
    CF --> F[("Comment file")]
    CF2 --> F
```

*Two processes, one class, one lock. Whoever wants to change a comment has to pass it.*

| Component | Decides | Does not decide |
|---|---|---|
| `CommentFiles` | that the file is read and replaced under the lock, and what becomes of it when the note moves | what a comment says |
| `applySidecarOps` | which changes still fit the file | what you are told about the others |
| `MrsfSidecar` | how the file is read and written, and what of it stays untouched | where a comment stands in the text |
| `CommentsService` | which files the window has read, and when it reads them again | |
| `ReviewDoc` | the comments of one open note, with their places | when they are written |
| `CommentOutbox` | the order of the writes of a note, and what happens after a failure | whether a change is right |

Drey builds `CommentFiles` with `commentFilesOn`, Drey Service with `commentFilesOver`. The lock is the save lock of the note itself (`NoteLocks`), so a save, a move and a comment never cross.

## A change goes into the file

```mermaid
sequenceDiagram
    actor Y as You
    participant C as CommentsService
    participant O as CommentOutbox
    participant F as CommentFiles
    participant A as Coding agent
    A->>F: add a comment (Drey Service, same lock)
    Y->>C: reply
    C->>O: add(reply)
    O->>F: change, through the main process
    F->>F: take the lock of the note
    F->>F: read the file, with the agent's comment
    F->>F: apply: add the reply
    F->>F: replace the file, release the lock
    F-->>C: the file as it is now
    C-->>Y: both comments
```

**1. The window says what changes.** This happens at once, with every reply and every decision, and does not wait for the note to be saved. A change is a `SidecarOp`: `add`, `update` or `remove`. An `update` also carries what the fields said when you saw them. Rejecting and deleting carry the text and the proposed words that were on your screen. Accepting carries only the proposed words, because only they go into your note. If you decide one place of several, the window sends two changes: a settled record of that place, and the comment with the places that are left.

**2. The changes of one note go out one after the other.** `CommentOutbox` does not send a second one while the first is under way.

**3. `CommentFiles` checks and writes.** If neither the note nor its comment file exists any more, it refuses, so that a deleted note does not leave a new file behind. Otherwise `applySidecarOps` puts in what fits:

| What the file says now | What happens |
|---|---|
| the comment is as you saw it | the change goes in |
| the change is already in | it counts as done. So sending it twice does no harm |
| only the line numbers are others | your decision goes in |
| the text or the proposed words are others, or the comment is settled | your decision is left out, and Drey tells you |
| the comment is gone | removing it counts as done, everything else is left out |

**4. The file is replaced in one step**, like a note ([Replacing the file](../saving/from-keystroke-to-file.md#replacing-the-file)). If nothing changes, nothing is written.

### When it cannot be written

Another program may hold the file. The note then shows a warning, and the change stays in the outbox. It belongs to the note, not to the tab:

- It is tried again after two seconds, then after four, and so on up to every five minutes. Coming back to the window and saving the note are also occasions.
- If the note is moved, the change goes along. If the note is deleted, it goes too.
- What you are still typing in a comment is nowhere yet. A crash loses it.
- After the first failure a copy lies among the [session copies](../saving/restart.md). At the next start the outbox takes it up again. A crash during the very first try can lose the change.
- Before the tab closes, Drey tries once more, for five seconds at most. If that fails, you are asked. When the workspace changes or Drey quits, all waiting changes together get four seconds.
- When Drey quits, everything that waits is kept in that copy.
- If the note is gone, its tab is closed and three tries have failed, the outbox gives up and says so.

## The note moves, and its comments follow

```mermaid
sequenceDiagram
    participant V as VaultManager
    participant C as CommentFiles
    participant D as The folder
    V->>C: carry: Winter mode.md to Snow.md
    C->>C: lock both names, always in the same order
    C->>D: move the note
    opt comments of an earlier Snow.md lie there
        C->>D: rename them to Snow.md.review-orphan.yaml
    end
    C->>D: move the comment file
    C->>D: write the new name into it
    C->>C: release both locks
```

*Nobody can create a new note under the old name in between and get its comments.*

| What happens to the note | What happens to the comments |
|---|---|
| Renamed, moved or copied in Drey, also into another vault | They go along. This holds for diagrams as well |
| A folder is moved or copied | They go along with the folder, and the names in them are corrected |
| Deleted in Drey | They go the same way, normally into the recycle bin. If they cannot, they stay, and Drey tells you |
| A new note under a name that has old comments | The old ones are set aside as `<note>.review-orphan.yaml`, then `-2` and so on. They are never mixed in. If they cannot be set aside, the new note shows them, and Drey tells you |
| *Save as* | A new file has no comments. An existing file that is replaced keeps its own |
| An older version is restored | They stay, and their places are looked for again |
| Renamed by another program | They stay behind and become visible in the Files panel. Give the file the note's new name, and they are back |
| Its file vanished, and you save its open tab | The same note comes back, with its comments |

The note always goes first. If the comments cannot follow, the move stands, and Drey tells you what happened. If another program holds the comment file, `CommentFiles` writes its text to the new place and says that a copy has stayed behind. A coding agent gets this as part of the answer of its tool.

## Several panes, devices and writers

Two panes with the same note share one `ReviewDoc`, so they always show the same. For everybody else the question is how the window hears of a change:

| Who wrote | When the open note shows it |
|---|---|
| A comment tool of a model in Drey, or a coding agent | at once |
| Another program, a sync client, git outside Drey | with the file watcher at once. The watcher is off by default. Otherwise after *Refresh*, after you open the tab again, or after your own next change |
| Crew's Pia, who adds a requirement to a concept note | **Target:** at once. **Today:** like another program |

You and your laptop do not share a lock. The sync client brings the comment file like any other file. Drey asks no question about it, because each change concerns one comment only. Two cases need you: a git merge conflict leaves a file that cannot be read, and Drey shows a warning. And if the sync client puts a second copy under another name, Drey does not read it.

## Models do not touch the file

A model has four tools for comments. With a tool that writes, edits, moves or deletes files, it cannot change a comment file, and `refuseCommentFile` also refuses a link that leads to one. Otherwise it could write your approval into the file itself. It may read the file like any other text, if it may read the note.

## What is written where

| Where | What | Read by |
|---|---|---|
| `<note>.review.yaml` | the comments of the note. Also for `.drawio`, `.drawio.svg`, `.puml` and `.plantuml` | the window when the tab first shows the note, each tool at each call |
| `<note>.review-orphan.yaml` | comments whose note is gone | nobody. You can read it |
| `session-backups/` in the user data folder | changes that wait after a failure or at the exit | `CommentOutbox` at the next start |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Change a comment file only through `CommentFiles.change`, with single changes.** | Whoever writes back an old state deletes what others wrote since. | `sidecar-ops.spec.ts`, `comments-together.spec.ts` with two writers |
| **A decision says what was on the screen.** | You would accept words that you never read. | `sidecar-ops.spec.ts`: *accepts only the change that was read* |
| **Applying a change twice is the same as once.** | The outbox does not know whether a failed write had arrived. | `sidecar-ops.spec.ts` |
| **Keep what you do not know.** | Other programs use the file as well. | `mrsf-sidecar.spec.ts`, `sidecar-ops.spec.ts` |
| **Two locks are always taken in the same order.** | Two moves in opposite directions would wait for each other for ever. | `comment-files.spec.ts` |
| **Whoever moves, copies or creates a file goes through `CommentFiles` as well.** | Comments would lie beside the wrong note. | `comment-files.spec.ts` and `vault-manager-review.spec.ts` for the ways that exist. A new way: *nothing* |
| **No tool that writes files accepts a comment file.** | A model could write your approval itself. | `comment-file-guard.spec.ts` |

## Where a change goes

**A new field:** add it to `MrsfComment` and to the list in `mrsf-fields.ts`, and describe it in the format specification. Decide whether a change to it can contradict a decision of yours.

**Another program or process that writes comments:** give `CommentFiles` a disk (`CommentDisk`) and the lock of the notes (`FileLock`), as `commentFilesOver` does. Report the changed path afterwards, or an open note will not see it.

## Architecture decisions

- [Comments in a file beside the note](../../../09_architecture_decisions/0113-comments-and-suggestions-as-mrsf-sidecars.md)
- [Conflicts, history and the lock](../../../09_architecture_decisions/0060-save-conflicts-and-local-note-history.md)
