# When others write

A note is open in your tab, and somebody else changes its file: your sync client, git, your phone, the Assistant. When does your tab show it? And does the other one check for your changes before it writes?

## The idea

There are two directions, and they are easily confused.

**Somebody else has written, and your tab must follow.** You read `Winter mode.md` while your phone adds a line. If your tab is clean, it can simply show the new text. If it is dirty, it must not: your sentence would be gone. It keeps your text and shows **Changed on disk**.

**A tool of Drey wants to write, and you may be typing.** A program on Drey's MCP server, through which other AI programs reach your notes, wants to add an entry to a note that you have open. If it wrote into the file, your tab would be out of date at once. So it asks for the open tab first and makes the change there. Only when the note is not open does it go to the file. The Assistant does the same when you ask it for a change. What it finds by itself it only suggests.

The first direction has a condition: somebody must tell Drey that a file has changed. Tools that belong to Drey do. A foreign program does not. **By default Drey does not watch the folder.** A watcher on a large vault on a network drive or in a synced folder costs time and reports much that nobody needs. You can switch it on in Settings → *Vault*. Without it a clean tab may show an old text until you press *Refresh*, or until you save an edit. Then you are [asked](conflicts.md), so nothing is lost.

```mermaid
flowchart TB
    P["Phone or Crew's agents,<br/>through Drey Service"] --> A
    G["Git in Drey"] --> A
    T["Tools and plugins<br/>in Drey"] --> A
    X["Another program"] -->|"only if you<br/>switched it on"| W["VaultWatcher"]
    W --> A["VaultChangeAnnouncer<br/>which files changed?"]
    A --> I["Indexes: search,<br/>tasks, links"]
    A --> D{"DocDiskSyncService:<br/>unsaved text<br/>in the tab?"}
    D -->|no| N["The tab shows<br/>the new text"]
    D -->|yes| M["The tab keeps yours:<br/>Changed on disk"]
    classDef you fill:#ffe2b8,stroke:#b86e00,color:#222
    class N,M you
```

*All reports come together in one place. Another program is only heard through the watcher.*

## Who takes part

| Component | Decides | Does not decide |
|---|---|---|
| `VaultWatcher` | which changes in the folders of the open workspace are foreign, and when a burst of them is over | what a tab does |
| `OwnWriteLedger` | whether a change on disk was made by Drey itself | |
| `VaultChangeAnnouncer` | that the indexes hear of a change before the window does, and whether the report lists the files that changed | whether the change was good |
| `isGone` | whether a file that could not be read counts as deleted | |
| `DocDiskSyncService` | whether a tab follows or is marked | how a conflict is settled |
| `OpenDocsBridge` and `OpenDocsBridgeService` | how a tool in the main process reads and changes an open tab | whether the tool may |
| `commit` in the vault tools | whether a change is suggested, asked for or written | |

## The flow

### A file has changed, and a tab shows it

```mermaid
sequenceDiagram
    participant W as VaultWatcher
    participant A as VaultChangeAnnouncer
    participant I as Indexes of the plugins
    participant D as DocDiskSyncService
    participant T as The tab
    W->>W: wait until the burst is over, drop own writes
    W->>A: these files changed
    A->>I: read them again
    A->>D: vault:changed, with the paths
    D->>D: read the file
    alt the tab is clean
        D->>T: new text, the old one is kept as a version
    else the tab is dirty
        D->>T: Changed on disk
    end
```

*Whether the tab is dirty is looked at after the reading, so typing in the meantime counts.*

**1. The watcher** collects changes for 300 milliseconds, because a sync client writes many files at once. It asks `OwnWriteLedger` about each. Without this, every save of yours would come back as a foreign change.

**2. The announcer** tells the indexes first. When the window then asks for tasks or tags, they are already new.

**3. The tab** looks at its file if the report could mean it. There are two kinds of report. One says *these files changed* and lists their paths. Then only the tabs of these files read again. The other says only *something changed in this vault*. Drey sends the second kind after you press *Refresh*, when more than 200 files changed at once, and when a git command stopped half way. Then every open tab of the vault reads its file, and so does every tab of a file outside the vaults. A tab whose file is as it was is left alone, so its cursor stays where it is.

**4. A clean tab** takes the new text. The old text goes into the [history](versions.md), because the other program kept none. If the file is gone, the tab keeps its text as an unsaved file, and only an edit and a save create it again. A failed read alone does not prove that. Another program may hold the file, or the drive may be away. So a file counts as gone only while the folder of its vault can be reached. If the report did not name the file, the system must also say that it does not exist.

**5. A dirty tab** is only marked. A chat note is the exception. It is written by the chat while you may be typing in it, so it always follows, and your typing is [joined](conflicts.md#chat-notes-and-drafts-joined-without-a-question) into it.

**6. A file was moved.** If the report says from where to where, the tab goes along with its unsaved text. This works even if the report lists no changed files. Otherwise the tab's next save would create the old file again.

### Who reports, and what you see

| Who changed the file | A clean tab follows |
|---|---|
| Drey itself, its tools and plugins | yes |
| The phone and Crew's agents, through Drey Service | yes, while Drey runs |
| A pull or a checkout in the Git panel, also one that stopped half way | yes |
| Another program, watcher off | after *Refresh*. Clicking the note in the tree only shows the open tab |
| Another program, watcher on | yes, in every folder of the open workspace. In a folder that git ignores: after *Refresh* |

The Git panel refuses to pull, to switch or to discard while a note it would touch has unsaved changes. So it never makes a dirty tab out of date. [Pulling and merging](../../building-blocks/plugins/git/capabilities/pulling-and-merging.md) explains it.

### A tool changes a note

```mermaid
sequenceDiagram
    participant M as Model
    participant C as commit, vault tools
    participant Y as You
    participant B as OpenDocsBridge
    participant V as VaultManager
    M->>C: change this note
    C->>B: is it open? give me the text of the tab
    alt a Markdown note, and you did not ask for the change
        C->>Y: suggested change on a card
    else a Markdown note, and you asked the Assistant for it
        C->>C: keep the text before
        C->>B: put it into the tab, or into the file
    else another file, or a program on Drey's MCP server
        C->>Y: may I? (depends on your setting)
        Y-->>C: yes
        C->>C: has the text changed while you were asked?
        alt it is open
            C->>B: put it into the tab and save
        else
            C->>V: writeFile
        end
    end
```

*The tab comes before the file. Whether the Assistant writes or suggests depends on whether you asked.*

A model in Drey always sees the text of the tab, including what you have not saved. So it does not answer about an old state. A change that goes through the tab is saved from there like one of yours, with the same check and the same question. Only where the tab already held unsaved text, a change you asked for stays unsaved with it. The history lists it as a change by the Assistant. The tab takes the change only while it holds the text the change was made from. If you typed in between, nothing is changed and the model reads again. After the save, `OpenDocsBridgeService` looks whether the saved text holds the change: you may have been asked and have chosen the version on disk. Then the model is told that its change is not in the note.

A **suggested change** touches neither the tab nor the file. It is written into the note's comment file, and only *Accept* writes it, like a change you asked for: into the file, or into a tab that has unsaved typing. [Comments](../comments.md) has the details.

A change to a file that is not open goes to `VaultManager.writeFile`, together with the time the file had when its text was read. If the file has another time by now, nothing is written, and the model is told to read it again. This also holds when no question was needed, and when the model only adds text at the end.

Deleting is always asked, and the question says whether the note has unsaved changes. Which tools may write at all, and when a chat that has read Private content must ask, is on [Private folders](../private-folders.md).

## Who checks before it writes

*Checks* means: the writer notices that the file has changed since it read it. *Keeps* means: the replaced text can be found in the File history.

| Writer | Checks | What it does about a change | Keeps |
|---|---|---|---|
| Your save, and a tool through an open tab | yes | asks you | yes |
| The Assistant or an MCP program, file not open | yes | refuses, and the model reads again | yes |
| Links updated after a rename (`LinkRewriter`) | yes | plans anew, up to three times, then names the note as not updated. In a dirty tab it changes the text and leaves it unsaved | yes |
| Renaming a tag, ticking a task in a closed note (`rewriteFile`). A task of an open note is changed in its tab, by the list and by the task provider | yes | tries once more, then leaves the note alone | yes |
| Pia's journal (`DailyJournal`) | yes, by reading the note twice: once to add its entry, and once more right before it writes | writes nothing this time and tries again later. It also waits as long as the daily note has unsaved text in a tab | yes |
| A chat, into its own note (`VaultChatNoteStore`) | yes | tries again, up to five times | no, chat notes have no versions |
| Other plugins with `ctx.vault.writeAnnounced` | no | | yes |
| The phone (`DeviceNoteWriter`) | yes | asks on the phone | yes, or it does not write |
| Crew's agents (`GuardedVaultWrites`) | yes | refuses, and the agent reads again | yes, or it does not write |
| Comments and suggested changes, all writers | yes, comment by comment | applies the change to the file as it stands now. A decision on a comment that changed meanwhile is left out and told | no |
| The draw.io editor | no | | no |
| Git and other programs | no | | no, except for the text of an open tab |

*Keeps* always means Markdown notes within the [limits of the history](versions.md#what-has-no-version).

**Comments** follow a rule of their own, because several writers often work on one comment file. Nobody writes the whole file from what they read earlier. `CommentFiles` takes the save lock of the note, reads the comment file again and changes only the comment in question. So if you answer a comment in the moment in which an agent writes one, both are there afterwards. Drey and Drey Service use the same class and the same lock. [The comment file](../comments/the-comment-file.md) has the details.

## Start and end of the watcher

`VaultWatcher` starts after the window, because the first look through a large vault takes a while. It then watches every folder of the open workspace, each on its own (`FolderWatch`), so a change is always reported for the folder it belongs to. If one folder lies inside another, only the inner watch reports what happens there.

What the file tree leaves out is not watched, and neither are the folders that git ignores: a code project's `node_modules` alone has thousands. The ignore files are read when the watch of a folder starts. Once that first look is done, the folder is read anew, because nobody heard of changes before that.

Another workspace, a folder that is added, removed or moved, or a changed setting starts and stops only the watches concerned. If a folder is not there, or the system reports an error, only that folder goes unwatched. Drey does not try again by itself, only with the next change of the folders, the workspace or the setting. While Drey renames a folder, it lets go of it and of the watched folders inside it, since Windows would otherwise refuse the rename. Another program can rename a folder in a watched one, and the watched folder itself, but not a folder that has a watched one in it. The watcher ends when Drey quits.

`OwnWriteLedger` remembers a write for 30 seconds with its exact time, and a rename or delete for 3 seconds. A foreign change to a folder that you have just renamed can therefore be overlooked. The next refresh brings it into the tree and the indexes.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **A dirty tab is never replaced by a foreign change**, also when you began typing during the read. | It is the only place where your text exists. | `editor-conflict.spec.ts` |
| **The text a clean tab gives up is kept as a version.** | The foreign program kept none. | `editor-conflict.spec.ts` |
| **A tool asks for the open tab before it goes to the file.** | Otherwise it works from an old text and your next save is a conflict. | For the vault tools `electron/mcp/vault-tools.spec.ts`. *No test covers a new plugin that writes directly.* |
| **Every write of Drey is entered in `OwnWriteLedger`.** | Your own save would otherwise come back as a foreign change. `VaultManager` does it for you. | `vault-manager.spec.ts` for the entry, `vault-watcher.spec.ts` for what the watcher then drops |
| **A report of changes lists the paths of the changed files, if they are known.** | Without the list each open tab of the vault reads its file again. | *No test. Nothing fails, it is only slower.* |
| **A tab counts as gone only while its vault can be reached.** | A drive that is away would turn all its tabs into unsaved files. | `editor.service.spec.ts` |
| **A change is reported once, for the innermost folder of the workspace it lies in.** | Two folders would otherwise both index the note. | `vault-watcher-folders.spec.ts`, `vault-watcher-nested.process.spec.ts` |
| **An open tab takes a change only if it still holds the text the change was made from.** | What you typed in between would be gone. | `open-docs-apply.spec.ts`, `electron/mcp/vault-tools.spec.ts` |
| **What was asked is compared again after the answer.** | The question may stand there for minutes. | `electron/mcp/vault-tools.spec.ts` |

## Where a change goes

**A plugin that rewrites notes:** ask `ctx.vault.openTab` first and change an open note in its tab with `writeOpenTab`. Hand it the text you read; if it answers `refused`, read again. It does not bring the tab to the front. For a note that is not open use `ctx.vault.rewrite`, behind which stands `rewriteFile`. It reads, computes, and writes only if the file is still the same. Otherwise it tries once more. It also keeps the line ends. `ctx.vault.writeAnnounced` does not check, but open tabs and indexes hear of it. If the plugin changes files by another way, as git does, report them with `announceChanges` and their paths.

**A new tool for models:** let it go through `commit` in `shared/vault-tools/`. The rules about asking, suggesting, Private content and open tabs then apply without further work.

**Another folder to watch:** `VaultWatcher` watches what its `vaults` names, which `app-services.ts` takes from `VaultManager.listVaults`. When that list changes, call `syncFromConfig`.

**A new writer of comments:** describe the change as operations (`SidecarOp`) and give them to `CommentFiles`. In Drey this is `changeReviewSidecar` of `VaultManager`, in Drey Service that of `DiskToolVault`. Never write the text of a comment file yourself: you would remove what others wrote since you read it.

## Architecture decisions

- [No watching by default](../../../09_architecture_decisions/0018-manual-refresh-no-file-watcher.md)
- [The optional watcher](../../../09_architecture_decisions/0045-optional-vault-file-watcher.md)
- [One toolset for models](../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)
- [Comment files](../../../09_architecture_decisions/0113-comments-and-suggestions-as-mrsf-sidecars.md)
