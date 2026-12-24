# The marks and their file

You marked a folder. Where does this stand, how does it follow the folder, and what does Drey do if it cannot be read?

## The idea

The marks stand in the file of your workspace, `.drey/workspace.md`:

```yaml
pia:
  folders:
    main/Investors: private
    main/Contracts: none
deny:
  - "*.sql"
```

`pia:` holds the marks, `none` is the written form of Deny, and `deny:` is the list *Never read*. The names are older than their present meaning. A third list, `foreign:`, names folders with [text from others](../text-from-others.md). It closes nothing, but it follows its folders and is remembered like the marks here.

A workspace has a main folder and can have further folders, for example a repository. Each of them is called a **source** and has a name. The main folder has the name `main`. A mark begins with the name of the source, and the path inside it follows: `main/Investors` is the folder `Investors` in the main folder.

The notes folder has such a file too, also when it is no project. Its marks are set on its page in the settings or in the file tree, like those of any workspace.

Because the marks are part of this file, they travel with it. Your second computer opens the same workspace and has the same marks. The trust in a connection does not travel. It belongs to the computer on which you gave it.

**A mark names a path, but you mean the folder.** If you rename `Investors` to `Backers` in Drey, the mark must go along, or the nut stores are open under their new name. So Drey changes the file together with the folder. If you rename it in another program, Drey cannot know the new name. The mark stays at the old one, and the settings show it as *Folder not found*. If you show Drey the new place of a whole source with *Locate…*, everything that closed it by its old place comes along; where that is not possible, Drey changes nothing and says why. Only marks follow a folder. A pattern in *Never read* that contains the name of a folder stays as you wrote it.

**A file that cannot be read closes everything it might have closed.** You write `privat` instead of `private`, or the drive with the workspace is away. Drey then does not know what is closed. If it skipped the line, the folder would be open. So the whole workspace is closed for every model until the file can be read.

## Who takes part

```mermaid
flowchart TB
    Y["You, in the settings<br/>or the file tree"] --> WM["WorkspaceManager<br/>holds the workspaces"]
    VM["VaultManager<br/>renames and moves"] -->|"before and after"| AM["AccessMarks<br/>lets marks follow"]
    AM --> WM
    WM --> F[("workspace.md")]
    WM --> D[("Device config<br/>what was read last")]
    WM -->|"lists of this moment"| RP["ReadPoint<br/>and Drey Service"]
    classDef you fill:#ffe2b8,stroke:#b86e00,color:#222
    class Y you
```

*In Drey only `WorkspaceManager` writes the marks. No note tool of a model reaches it.*

| Component | Decides | Does not decide |
|---|---|---|
| `WorkspaceManager` | when the file is read again, and that marks it cannot read are never replaced | what a mark means |
| `AccessMarks` | which rules a moved folder needs at its new place, in every workspace that holds it | whether the move is allowed |
| `piaThrough`, `strictestPia` and the functions beside them in `pia-places.ts` | how a rule of one source applies to a folder that is reached through another. Pure functions | anything about files |
| `lastReadOf`, `remembering` in `last-read.ts` | what this computer remembers of a workspace whose file is away | whether the workspace is open. It is not |
| `VaultManager` | that every rename, move and copy goes past `AccessMarks` | what happens to the marks |

## The flow

### You rename a marked folder

```mermaid
sequenceDiagram
    actor Y as You
    participant VM as VaultManager
    participant AM as AccessMarks
    participant F as workspace.md
    participant D as Disk
    Y->>VM: rename Investors to Backers
    VM->>AM: a folder is about to move
    AM->>F: read again, if it has changed
    AM->>F: add Backers: private
    VM->>D: rename the folder
    alt it worked
        VM->>AM: done
        AM->>F: remove Investors
    else it failed
        VM->>AM: not done
        AM->>F: remove Backers
    end
```

*For a moment both names are marked. If Drey crashes now, one mark is too many, but none is missing.*

1. **All workspaces are asked**, not only the open one. Two of them may hold the folder.
2. **If the marks of a workspace that holds the folder cannot be read, the folder does not move.** The same is true if marks would have to be written into such a workspace. You read why, and which file or drive is meant. A single file moves all the same, because marks belong to folders.
3. **The rules below the folder come along**, Allow as well.
4. **A stricter mark wins.** If an old rule at the new name says Allow, it does not open a private folder that arrives there.
5. **A copy is marked like its original.**
6. **While the list of workspaces cannot be read, no folder moves at all.** Drey does not know then which folders carry a mark ([below](#the-list-of-workspaces-cannot-be-read)).

Two results may surprise you:

- **A folder that has no mark of its own opens when it leaves a private one.** `Investors/Letters` is closed only because `Investors` is. If you drag it to the top, it lies in an open place and is open. Nothing warns you when you do it yourself. A model is refused such a move, or you are asked.
- **An Allow stays an Allow.** If you move an Allow folder into a private one, it remains open, because you marked it on purpose.

### A folder becomes a source of its own

The repository of the game lies inside your main folder, in `projects/nutty-maps`. You add it to the workspace as a source of its own. The same folder now has two names: `main/projects/nutty-maps` and `nutty-maps`. A model can ask for a file under either of them, so a mark must not depend on the name.

**When you add the source**, `WorkspaceManager` rewrites the marks on this folder and below it, so that they begin with the new name. If the folder had no mark but was closed by the folder around it, the new source gets a mark of its own. When you remove the source, the marks go back to the old name.

A repository that you clone into a marked folder keeps that mark too. It can bring a workspace file of its own. If you have marked something while the first clone was running, `WorkspaceManager` writes this into the file that arrived, and where the two differ, the stricter mark wins. If the lists in that file cannot be read, Drey does not take it over while you have marks to add.

**When a file is read**, Drey also looks at the marks that stand under the other name. It takes over only those that close something. The table shows what this means for the repository:

| What you marked as Private | Asked for as `main/projects/nutty-maps` | Asked for as `nutty-maps` |
|---|---|---|
| the source `nutty-maps` | private | private |
| the folder `main/projects` | private | private |
| the folder `main/projects`, and the source `nutty-maps` is on Allow | private | **open** |
| the whole source `main`, after `nutty-maps` became a source | private | **open** |

The last two rows are the limits. An Allow on the inner source counts more than a mark on a folder further up. And a mark on the main folder as a whole does not reach a source inside it. The repository stays open under its own name until you mark it too.

### Somebody else changes the file

You edit the file by hand, or `git pull` brings a new mark. Drey does not watch the file. It compares its date and size each time somebody needs the lists, and reads it again if they differ. So the new mark counts from the next request on. An answer of the Assistant that is already being written keeps its lists.

One thing is remembered longer: where a link on the disk leads. Drey finds this out when it reads a workspace. If you point such a link to another folder while Drey runs, marks that are reached through it follow only after the next read, for example after a change of the workspace or a restart. The file itself is still judged by its real place.

### Starting Drey, with the drive away

```mermaid
sequenceDiagram
    participant WM as WorkspaceManager
    participant F as workspace.md
    participant D as Device config
    participant RP as ReadPoint
    WM->>D: which workspaces do I know?
    WM->>F: read each file
    alt the file can be read
        F-->>WM: marks and Never read
        WM->>RP: these lists count
        WM->>D: remember them, and where the folders lie
    else away, gone or broken
        WM->>D: what did I read last?
        D-->>WM: the folders and the old lists
        WM->>RP: this workspace is closed, with all these folders
    end
```

*The lists count before anything is saved. A computer that cannot save them still obeys them.*

The workspaces are read before the first request can come. What this computer remembers is needed when one workspace is out of reach and another one uses the same folder. Say you have two workspaces:

| Workspace | Where its file lies | What it holds |
|---|---|---|
| *Nutty* | on an external drive | the repository `nutty-maps`, which lies on your own drive |
| *Games* | on your own drive | the same repository |

You unplug the external drive. Nobody can now read which folders *Nutty* closes, so everything that belongs to *Nutty* must be closed. The repository belongs to it, but the file that says so is on the drive. Drey knows it only from its memory. Because of this, the note tools, attached files and Crew's agents find the repository closed in *Games* as well.

The memory holds only what closes folders: the sources, the marks, *Never read*, and the places on this disk. The old lists are never used while the file can be read, and never written back into it. If the file can be read but the folder of a source is away, only the place where that folder lay is taken from the memory. If this computer has never read the workspace, it knows only where its main folder is, and closes that. It cannot know which other folders belong to it. If another workspace holds one of them, only the marks of that other workspace count there. The settings tell you so.

At the end of Drey nothing has to be saved. Every change was written when you made it.

### The file cannot be read whole

Your workspace is closed, and its page in the settings says which entry is wrong. The functions in `definition-guard.ts` look after this case: `closingUnreadable` closes the folders, and `keepUnreadable` protects what cannot be read. While this lasts, the card with the marks (`WorkspaceAccess`) takes no changes. You can still change the colour or the name of the workspace. If the mistake is in the marks, in *Never read* or in the list of folders, Drey then writes this part back exactly as it stood, with the mistake, because it cannot know what you meant. If even the header is broken, Drey does not write the file at all. Repair it by hand, and everything works from the next request on.

### The list of workspaces cannot be read

Which workspaces this computer has stands in a file of its own, `workspace-config.json` in the user data folder. If this file is damaged, Drey does not know which folders are Private or Deny, not even which files would say so. It could start as if there were no workspaces, but then every mark would be gone without a word.

```mermaid
flowchart TB
    S["Drey starts and<br/>cannot read the list"] --> C["Every folder is closed<br/>to every model"]
    C --> T["You are told, and<br/>the file stays as it is"]
    T --> L{"Readable now?<br/>asked every 5 seconds"}
    L -->|"no"| L
    L -->|"yes"| O["Your workspaces open<br/>by themselves"]
```

*Drey waits for the repair. It never writes over the damaged file.*

- **Your own work goes on.** The notes folders open in the editor. Only models read nothing.
- **Workspaces cannot be changed**, and folders cannot be renamed, moved or copied in Drey. A single file can.
- **When the file is right again, everything opens without a restart.** A file that is gone is no repair, because an editor that saves takes the file away for a moment. To start over without the list, delete the file and restart Drey.
- **Drey Service hears nothing of it.** Drey sends it neither the lists nor the notes folders, because the folders it knows now may have other ids than those in the lists the service holds. The service goes on with what it was sent last.

## What is written where

| Where | What | Who writes it | Who reads it |
|---|---|---|---|
| `.drey/workspace.md` | marks, the default for folders without one, *Never read* | the settings, *Mark private* in the file tree, `AccessMarks`, and you by hand. The default can be set only by hand, the settings can only take it back | `WorkspaceManager`, and Drey Service to compare |
| Device config (`workspace-config.json`) | which workspaces there are, which one is the notes folder, what was read last, and where the folders lay. Entries that this version of Drey does not know stay in it | `WorkspaceManager`, after each successful read that brought a change | `WorkspaceManager`: the list at the start, the rest only while a workspace file or a folder is out of reach |
| Memory of Drey | the workspaces as read | `WorkspaceManager` | everybody who asks for the lists |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **The new rule is written before the folder moves, the old one goes after.** | A crash in between would leave the folder open. | `access-marks.spec.ts` |
| **Every rename, move and copy of a folder goes through `VaultManager`.** | On another way the mark stays behind. | nothing for a new way |
| **Marks that cannot be read are not replaced and not skipped.** | One wrong letter would cost you all your marks. | `definition-guard.spec.ts` |
| **A list of workspaces that cannot be read closes every folder and is never written over.** | Without it nobody knows that there are marks at all. | `workspace-config-unread.spec.ts` |
| **A clone takes no mark away.** | A folder would open because a repository arrived in it. | `workspace-clone.process.spec.ts`, `access-lists.spec.ts` |
| **A workspace out of reach stays closed, with every folder it had.** | A drive that is unplugged must not open a folder. | `workspace-away.spec.ts` |
| **A list counts as soon as it is read**, before this computer has remembered it. | If the disk is full or locked, a new mark would otherwise not count. | `workspace-away.spec.ts` |
| **What this computer remembers holds no address and no description.** | The workspace file can contain the password of a repository. | `workspace-away.spec.ts` |
| **A mark without its folder stays in force and is shown.** | Only you know where the folder went. | `access-marks.spec.ts` |
| **A mark on a folder also holds when the folder is reached through another source.** An Allow on that source stands against a mark further up. | Whoever knows the other name would read it. | `pia-places.spec.ts` |

## Where a change goes

**A new kind of mark:** add the state in `pia-access.ts` and decide its rank in `strictestPia`. Then give it a meaning in `shared/vault-tools/access.ts`, and a list in the card of the settings.

**A new operation that moves folders:** build it in `VaultManager`, inside `withMarks`.

**A new list in the workspace file that closes something:** read it in `parse-workspace.ts`, and add it to `closingText` in `last-read.ts`. Otherwise it is forgotten when the drive is away. Send it to Drey Service in `registeredOf`, and compare it in `currentLists`.

## Architecture decisions

- [The workspace](../../../09_architecture_decisions/0116-the-workspace.md)
- [Marks per folder](../../../09_architecture_decisions/0130-the-gate-of-pias-access.md)
- [One read point](../../../09_architecture_decisions/0141-one-read-point.md)
