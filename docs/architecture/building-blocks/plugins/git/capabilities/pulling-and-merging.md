# Pulling, merging and switching

You pull while three notes are open. Git replaces two of them on the disk. How does Drey make sure that you lose nothing, and when do your tabs show the new text? And what if git cannot join the two versions?

## The idea

Take `Trip.md`. It is open in a tab, and on the laptop you added a line to it yesterday. Now you press **Pull** on the desktop.

If the tab has no unsaved text, all is simple. Git replaces the file, the plugin tells Drey "`Trip.md` has changed", and the tab shows the new line.

If you have typed something and not saved it, there would be two texts: yours in the tab and the new one on the disk. Drey would ask you later, when you save. But the pull does not have to come to that. **As long as a tab has unsaved text, commands that rewrite files do not start.** You save, perhaps commit, and pull again.

The same holds for everything that rewrites files: switching the branch, merging, aborting a merge, stashing and applying a stash. Discarding and resolving a file concern one file, so only that file's tab counts.

If the same line was changed on both computers, git stops and leaves both versions in the file. **This is not an error, but a state in which you have work to do.** The panel shows a banner with the open merge and a group **Merge conflicts**, until you complete the merge or abort it. If your git is set to rebase when it pulls, the banner names a rebase instead, and the same steps apply.

```mermaid
flowchart LR
    A["Before: no unsaved text<br/>in the files concerned"] --> B["Git rewrites files"]
    B -->|"done"| C["Announce the files<br/>that differ"]
    B -->|"stopped or cancelled"| D["Announce every vault<br/>in the repository"]
    C --> E["Search, links and<br/>open tabs follow"]
    D --> E
    D --> F["If a merge or rebase is<br/>open: the panel shows it"]
```

*The check comes before, the announcement after, also when git stopped half-way.*

## Who takes part

| Component | Decides | Does not decide |
|---|---|---|
| `cleanTabsOrExplain` (window) | names the unsaved notes of this vault early, in a friendly way | whether the command may run |
| `refuseUnsaved` (main) | whether any unsaved text is in the way. This is the check that counts | |
| `GitRunner` | when the command's turn comes. It calls the check at that moment | |
| `announceBetween` | which files differ between the commit before and the one after | what Drey does with this |
| `RewriteAnnouncer` | which vaults show the rewritten files, and which of the files lie outside every vault | |
| `readOperation` | whether a merge or a rebase is open. It looks for the files in which git notes that | |
| `VaultChangeAnnouncer` (core) | tells the indexes and the window | |

## The flow

### A pull that works

```mermaid
sequenceDiagram
    actor Y as You
    participant H as pull handler
    participant G as GitRunner
    participant U as refuseUnsaved
    participant A as announceBetween
    participant C as Core
    Y->>H: Pull
    H->>H: found or managed? then refuse
    H->>G: which commit is current?
    H->>G: git pull, with a check before it
    G->>G: wait for this repository's turn
    G->>U: is there unsaved text?
    U->>C: ask the window for its unsaved tabs
    U-->>G: none
    G->>G: run git pull
    G-->>H: done
    H->>A: before, after
    A->>G: which files differ?
    A->>C: announceChanges, for each vault that shows one
    C->>C: indexes and tabs follow
    H-->>Y: the new state
```

*The check runs when it is the command's turn, not when you click.*

**1. The window looks first.** It knows its tabs and can say at once "Trip.md is not saved". It only looks at the vault you pull in.

**2. The main process looks again, at the last moment.** The command may have waited behind another one, and you may have typed meanwhile. So `GitRunner`, which keeps a queue for each repository, calls `refuseUnsaved` directly before it starts git. This check is wider: it covers every vault that lies in the repository, and files opened from outside any vault. If the window does not answer, the command is refused.

**3. Git runs.** There is no time limit. The panel shows **Pulling…** with **Cancel**.

**4. The plugin compares the commit before with the one after** and announces the files that differ. If it cannot tell, it announces the vaults without naming files.

What you type while the pull is still fetching is not covered: the check is over by then. Git may then rewrite the file under your unsaved text. Nothing is lost: Drey asks you before it saves. If the pull went through, the tab also shows **Changed on disk** ([Conflicts](../../../../capabilities/saving.md#conflicts)).

### What Drey hears afterwards

`announceChanges` starts the same round as any change that came from outside. The Files panel reads the folder again, search and links read the changed notes. A repository can hold more than one vault, so every vault that shows a rewritten file is told. What open tabs do depends on what the plugin announces:

- **The files, by name:** after a pull, a merge or a switch that went through, after discarding and after resolving a file. A tab without unsaved text takes the new text and keeps the old one as a local version. A tab with unsaved text is marked.
- **Only the vaults:** after a pull or merge that stopped, after an abort, and after stashing or applying a stash. The core also drops the names if there are more than 200 in one vault. The window (`DocDiskSyncService`) then reads the file of every open tab of the vault, and of every tab outside the vaults, and does the same as above where the text differs. A tab counts as deleted only if its file is missing while the vault's folder is there: a drive that is away deletes nothing.

A note that is not open leaves no local version. Git's writing does not go through Drey's way of [saving](../../../../capabilities/saving.md).

### A conflict

```mermaid
stateDiagram-v2
    state "No merge open" as N
    state "Merge open, conflicts left" as O
    state "Merge open, all resolved" as R
    [*] --> N
    N --> O: pull or merge stops
    O --> R: last file resolved
    R --> N: commit completes the merge
    O --> N: abort
    R --> N: abort
```

*Git keeps this state in the repository, not Drey. It is still there after a restart.*

**After Merge** the plugin sees that a merge is open and does not report an error. It announces the vault, because git has written its markers into the files, and the panel shows the banner. **After Pull** you see git's message first, and the same banner behind it.

**A rebase looks the same.** Drey starts none by itself, but `git pull` does where your git is set to it. The banner then says **Rebasing**, **Abort** ends the rebase, and the commit button continues it ([Committing](committing.md#the-idea)).

**For each file you have three ways:**

- **Keep mine** takes your own version, also in a rebase, where git calls it "theirs".
- **Keep theirs** takes the incoming one. In both cases the file is staged at once. If that side had deleted the file (`sidesWithFile`), it is removed.
- **Edit it yourself.** Open the file, or go to its tab, which shows git's markers by now. Remove them, save, and choose **Mark as resolved**. This stages the file. If markers are left, you are asked first, and the main process refuses the file without your answer.

**Then you commit.** Until the last conflict is gone, that is refused. If your vault is a folder of a larger repository, a file beside it can be in conflict too. The banner names such files. You have to settle them in the repository, with another program. **Abort merge** goes back to the state before. Everything you did to resolve the conflicts is lost then, and you are asked first.

### Switching, stashing, discarding

- **Switching the branch** goes like a pull, without the network. A branch that only exists on the server gets a local one that follows it. If your uncommitted changes are in the way, git refuses, and nothing has happened. Creating a branch rewrites no file and needs no check.
- **Stash** puts the changes of your vault away, with new files but without Drey's drafts. **Apply** brings them back and then removes the stash. The plugin finds the stash by its commit id (`stashPlace`), because its place in the list shifts when another program makes one. If that causes a conflict, git keeps the stash. The panel lists the files, but shows no banner, because no merge is open. Before stashing, the check for unsaved text covers only your vault, since nothing else is put away. The list shows the stashes of the whole repository.
- **Discard** gives a file back its staged text, or the committed one if nothing is staged. A file git does not know goes to the recycle bin instead. The discarded text of a tracked file cannot be brought back, unless the note was open in a tab: then it is kept as a local version.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **A command that rewrites files gets `unlessUnsaved`**, in the options of the git call, not as a check before it. | Between your click and git's start you can type. Text and file would part without a question. | `unsaved-tabs.spec.ts`: each command, other vaults of the repository, files from outside, the right moment. *No test notices a new command without it.* |
| **No answer from the window means no.** | The check would be worthless exactly when the window is in trouble. | `unsaved-tabs.spec.ts` |
| **Announce before you answer, and also after a failure** ([INV-GIT-02](../README.md#inv-git-02-files-that-git-rewrites-are-announced-to-the-core)). | A pull that stopped has rewritten files all the same. | `rewrites.spec.ts` for a merge that stopped. *No test notices a new command.* |
| **Announce through `RewriteAnnouncer`**, not with `announceChanges` directly. | A second vault in the repository would keep the old text. | `rewrites.spec.ts` |
| **A file with markers is staged only with the owner's answer.** | Git takes staging for "settled", and the markers go into the commit. | `rewrites.spec.ts`, `repo-commands.spec.ts` |
| **`UnsavedTabsError` is passed on at once.** Git has not run, so there is nothing to announce and nothing to conclude. | The core would read every vault of the repository again for nothing. | `unsaved-tabs.spec.ts` for the refusal |
| **An untracked file is deleted through the core**, never with `git clean`. | Only the core puts it into the recycle bin. | *No test.* |

## Where a change goes

**A new command that rewrites files**, for example cherry-pick: a handler in `plugins/git/main/index.ts` with, in this order, the refusals, the current commit, the git call with `unlessUnsaved`, `announceBetween`, and `refreshNow`. In the error case call `rewritten.folder`. If it can stop half-way, `readOperation` must recognize that state, or the panel shows conflicts without a way out.

**Another text in a question:** the questions are in `RepoCommands`, their words in the plugin's `strings.en.json`.

## Architecture decisions

- [Git as the installed program](../../../../../09_architecture_decisions/0065-git-vaults-source-control-plugin.md)
- [No time limit, but cancel](../../../../../09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md)
- [No file watcher by default](../../../../../09_architecture_decisions/0018-manual-refresh-no-file-watcher.md)
