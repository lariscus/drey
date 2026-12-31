# Git

The Git plugin shows the state of the Git repositories behind the vaults and runs the installed `git` on the owner's request. It covers status, stage, commit, branches, merge, stash, fetch, pull and push. It also reads the build pipeline of a repository for Pia. It is a block of its own because git rewrites files past Drey's guarded save: one place has to protect unsaved text before such a command and to report the change after it.

This page opens the block *Git* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- the panel **Source control** and the Git commands in the window,
- finding which vaults are repositories, and which repositories lie below a vault,
- running git for status, commit, branches, merge, stash, fetch, pull and push,
- refusing a command that would overwrite unsaved text of an open tab,
- telling the core which files git has rewritten,
- the letter and color of each changed file in the Files panel,
- reading the runs, logs and releases of a repository through the installed `gh`, and waiting for the end of a run the owner asked about.

**It is not responsible for**

- logins, SSH keys, hooks and `.gitconfig`: the installed git and its helpers, and the login of `gh`. Drey stores no password and asks for no token,
- drawing the Files panel and the comparison of two texts: the [Shell](../../shell/README.md). The plugin hands over marks and texts,
- the git calls of the core, which clones and creates the repositories of a workspace and reads repositories for a model,
- the history of a ticket store: Crew writes it,
- giving a model access to git: the only tools the plugin offers read the build pipeline,
- starting, cancelling or repeating a run: the owner does that on the page of the host.

A vault is a repository, or a folder inside one. If it is a folder inside, status, stage and stash cover only this folder. A commit does not: git commits everything that is staged, wherever it lies.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| Panel and settings page | Owner | Work with the repositories, set the path of git |
| Commands such as `git.commit` and `git.pull` | Shell: palette and keys | The same actions without the panel |
| Ability `git.pipeline` | Pia | Look at runs, logs and releases, and watch one run until it is over |
| Command `git.fileHistory` | Crew | The commits of one file |
| Stored path of the git program | The core's own git calls | Start the same program as the plugin |

**Uses**

| Neighbour | What for |
|---|---|
| [Plugin host](../../plugin-host/README.md) | Calls between the two parts, settings, registration |
| [Vault layer](../../vault-layer/README.md) | Vault list, managed marks, unsaved tabs, deleting a file, change notices |
| [Shell](../../shell/README.md) | Panel, settings page, open documents, file marks, comparison view |
| git | Every operation on a repository |
| gh | Runs, logs and releases of a repository on GitHub, with the owner's own login |

## Building block view

![Git consists of the Source control panel, RepoCommands and RepoSession in the window, and of the command handlers, VaultGitState, discoverRepos, refuseUnsaved, GitRunner and PipelineAbility in the main process](parts.svg)

*The window part asks and shows; only the main process part starts git.*

### `createSourceControlWidget`: the Source control panel

It draws the repository that the session names: branch, distance to the server, change groups, the message field, the history and a banner for an open merge or rebase. It owns the menus (`openRepoActions`), the pickers, the dialogs and the settings page, and keeps which groups are folded (`createFoldStore`). It decides only how the state looks; each click goes to a command or to the session.

### `RepoCommands`: before a command

They hold what happens before a command that needs care: the order of the checks and the questions to the owner. The commit asks about unsaved tabs, an empty index and staged files outside the vault. Staging asks before a file that still holds conflict markers counts as resolved. They refuse early what the main process refuses again, so the window is not the last word. A new question belongs here. ([Committing](capabilities/committing.md))

### `RepoSession`: what the window knows

It holds the reported state of all repositories, the message drafts and the running command. It decides which repository the panel shows, following the active document (`pickCurrentRepo`). It runs one command at a time, shows its error, and asks for a new status after a save or when the window gets the focus. It hands the file marks to the Files panel.

### The command handlers in the main process

One handler exists per operation that the window can ask for. A handler that changes a repository refuses a found one, and five of them (stage, discard, commit, pull, push) also a managed one, except where an open merge or rebase is to be finished. It then runs git, reports rewritten files and reads the status again. It decides whether a command may run and what the core hears afterwards. For the second it uses `RewriteAnnouncer`, which finds every vault that shows a rewritten file, because several vaults can lie in one repository. A new git command belongs here. ([Pulling, merging and switching](capabilities/pulling-and-merging.md))

### `VaultGitState`: the state of a repository

A refresh builds the state of each repository from git's answers and from files in the git directory: branch, changes, conflicts, stashes, an open merge or rebase (`readOperation`) and the last fetch (`lastFetchOf`). If the vault is only a part of its repository, it also names the conflicts beside it, because a commit fails on them as well. It keeps these states and the place of each repository, and sends the whole list to the window. It gathers quick causes into one run. The parsers of git's output, such as `parseStatus`, belong to it; they are pure functions.

### `discoverRepos`: repositories below a vault

It runs for a vault that is no repository itself and looks for folders with a `.git` entry below it. It reads the file system only. Its limits are three levels and 25 repositories, and it leaves out other vaults. A found repository is read-only until the owner registers it as a vault. ([Finding repositories](capabilities/finding-repositories.md))

### `refuseUnsaved`: text that is not saved yet

It asks the core for all open tabs with unsaved text and refuses the command if one of them lies in the files that git would rewrite. It covers every vault inside the repository and files opened from outside any vault. No answer from the window means no.

### `GitRunner`: running git

All git calls of the plugin pass through it. It starts git without a shell, with paths taken literally, so a file name is never a pattern or a command. It queues the commands of one repository, because git locks its index, and runs a given check right before git starts. It sets no time limit. On cancel it kills git, on Windows with all its child processes; on macOS and Linux a helper can go on. Commands that only read take no lock of git.

### `PipelineAbility`: looking at the build pipeline

It gives Pia tools that read the pipeline of a repository of the open workspace. The model names a run, a job, a branch or a repository; code checks each and builds the call, so no command and no free argument reaches a program. What comes back is short on purpose: the failed steps, and of their log the lines up to the first error and the end, with more on request. `gh` often gives the log of the whole job and names no step; the times of the steps then say which lines are theirs. Every call reaches the internet, so it needs the Web button and is asked about until the owner always allows it, and every answer counts as text from others ([ADR-0204](../../../../09_architecture_decisions/0204-pia-is-dreys-and-gets-abilities-over-two-layers.md)). In a *Private* repository an answer makes the chat private.

`PipelineHost` is the one place where the server is spoken to, today by `GitHubHost` through `GhProgram`. Another server is one more class behind it.

`RunWatches` waits for the runs the owner asked about, with one watch for each. The program looks every minute, no model does. A watch ends with its run, when he stops it, or when `gh` can no longer look; a time without network does not end it. It lies in the plugin's settings, so it goes on after a restart. The outcome comes into the chat he asked in ([ADR-0227](../../../../09_architecture_decisions/0227-pia-answers-by-herself-once-all-he-ordered-with-one-message-is-back.md)).

## Runtime view

The flows of a status, a commit, a pull and a conflict are on the three capability pages. Two further ones cross several components.

### One side of a conflict is kept

```mermaid
sequenceDiagram
    participant C as RepoCommands
    participant H as Command handlers
    participant G as GitRunner
    participant U as refuseUnsaved
    participant V as Vault layer
    C->>C: ask the owner
    C->>H: keep mine or theirs, for one file
    H->>G: which sides have this file? with the check
    G->>U: unsaved text in this file?
    U-->>G: no
    alt the chosen side has it
        H->>G: check this side out and stage it
        H->>V: the file changed
    else the chosen side deleted it
        H->>G: remove the file
        H->>V: the file is deleted
    end
```

A side of a conflict can be a deletion. The handler learns that from git's index (`sidesWithFile`), never from a checkout that failed: an index that a terminal has locked for a moment would otherwise cost the file. Any failure of git is reported, and the conflict stays as it was.

In a rebase git replays your commits onto the incoming ones, so it calls your version "theirs". The handler swaps the two names (`gitSideOf`), and **Keep mine** always keeps the owner's own version.

### A pull is cancelled

```mermaid
sequenceDiagram
    participant P as Source control panel
    participant H as Command handlers
    participant G as GitRunner
    participant V as Vault layer
    participant S as Refresh of the state
    P->>H: cancel, for this repository
    H->>G: abort the signal of the pull
    G->>G: kill git
    G-->>H: the pull failed as cancelled
    H->>V: the vault has changed
    H->>S: read the status again
    H-->>P: cancelled
```

Fetch, pull and push can be cancelled, also the push of a commit with push. A cancelled pull may already have written files, so the handler announces every vault in the repository without naming files. The window shows no error for a cancellation. When Drey quits, the running ones are cancelled too.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| State of each repository, result of the scan | Memory of the main process | Read again |
| Message drafts, one per repository | Memory of the window | Lost when Drey quits or the workspace is switched |
| Folded groups | Storage of the window | The history is folded, the other groups are open |
| Path of git | The plugin's settings | The `git` on the search path is used |
| Watched runs, and what came of the last ones | The plugin's settings | The owner is not told; the run itself is not touched |
| History, index and open merge or rebase | The repository itself | Owned by git, kept across restarts |

### Rules

The rules of each flow are on its capability page. Two invariants hold for the whole plugin, and other documents refer to them by their number.

##### INV-GIT-01 Found and managed repositories take no free-form changes

A **found** repository lies below a vault and was never registered by the owner. The plugin changes nothing in it. A **managed** vault belongs to another plugin that writes its history itself, such as the ticket store of Crew. A larger vault around such a store is not managed. In a managed vault the plugin refuses to stage, discard, commit, pull and push.

**Why:** Crew writes one commit for each step of a ticket. A commit made from the panel would stand in the middle of a history that a program reads.

**How:** Each command that changes something begins with the refusal, before it looks for the repository and before git runs. For a found repository the folder in the request is enough. For a managed vault the plugin asks the core, which knows the mark and the name of the manager. Two commands look at the repository first in a managed vault, because one case is allowed there: staging named files asks git which of them are in conflict, and the commit asks whether a merge or rebase is open. Both refuse before they change anything. A new command must begin with the refusal.

**Limits:** In a managed vault everything else stays allowed: unstage, stash, switching the branch, fetch and merge. The owner decided that. A merge that may begin must also be able to end, so while a merge or rebase is open, its files in conflict can be staged and the commit that finishes it is made. That commit never amends and is never pushed. Other programs, such as the terminal, are not covered.

**Held by:** `discovered.spec.ts` calls each of today's commands on a found repository and expects the refusal. `managed.spec.ts` does it for the five commands of a managed vault, and `rewrites.spec.ts` shows that an open merge can be finished there and nothing else be staged or committed. *No test notices a new command that forgets the check.*

##### INV-GIT-02 Files that git rewrites are announced to the core

After a command that rewrites files, the plugin tells the core which files these were, for every vault that shows one of them. If it does not know the files, it names only the vaults in the repository. It does so before it answers the window. A command that can stop half-way announces then, too: pull, merge and applying a stash.

**Why:** Drey does not watch the folder unless the owner switches that on. Without the message, a tab would go on showing the text from before the pull, and search and links would answer from old text.

**How:** `RewriteAnnouncer` finds the vaults and calls `announceChanges` of the core, which starts the same round as any change from outside. Files outside every vault go through `announceFileChanges`. [Pulling, merging and switching](capabilities/pulling-and-merging.md#what-drey-hears-afterwards) shows it.

**Limits:** A hook that rewrites files during a commit is not noticed, because a commit itself rewrites none.

**Held by:** `rewrites.spec.ts` for a switch and a file outside every vault, which are named, and for a merge that stopped, which is announced to each vault. *No test notices a new command that announces nothing.*

| Rule | Why | Held by |
|---|---|---|
| Start git only through `GitRunner`. | It alone fixes the shell, the queue and the environment. | *nothing* |
| Take a path literally, never as a pattern. | A note called `*.md` would stage all others with it. | `git-runner.spec.ts`, `machine-state-args.spec.ts` |
| Give a command that rewrites files the check `refuseUnsaved` in the git call, not before it. | The owner can type between the click and git's start. | `unsaved-tabs.spec.ts` for today's commands; *nothing* notices a new one |
| Leave Drey's drafts and half-written files out of stage all and stash. One that git already tracks is staged if the owner names it. | Half-written text would be committed. | `machine-state-args.spec.ts` |
| Ask the index which side of a conflict has the file. | A checkout can fail for many reasons. Taken for a deletion, the failure would remove the file. | `rewrites.spec.ts` |
| Name a stash by its commit id, not by its place. | Another program can make a stash while the list is open, and the places shift. | `rewrites.spec.ts` |
| Never force a push, and never amend a commit that lies on a branch of a remote. | Others may have built on it. | `published-history.spec.ts` |

## Architecture decisions

**Drey runs the installed git as a program.** The owner's credential manager, SSH keys, hooks and configuration then work unchanged, and Drey collects no password. The price is that git must be installed, and that a passphrase without an agent cannot be asked for. ([ADR-0065](../../../../09_architecture_decisions/0065-git-vaults-source-control-plugin.md))

**Git knowledge stays in the plugin.** The core offers neutral functions: file marks, a comparison view and a notice that files have changed. A Files panel that knew git would leave dead code when the plugin is off. The price is that the state is a copy, which is read again after saves, commands and focus. ([ADR-0065](../../../../09_architecture_decisions/0065-git-vaults-source-control-plugin.md))

**Network commands have no time limit but can be cancelled.** A pull over a slow line may take long. The price is that a command that hangs blocks the queue of its repository until the owner cancels it. ([ADR-0014](../../../../09_architecture_decisions/0014-no-chat-timeout-cancellable-tasks.md))

**A repository that the scan found is read-only.** It may be a ticket store that no plugin has claimed yet, and Drey cannot tell it from an ordinary clone. The price is one extra step to register it.

**The scan is part of this plugin, not of the core.** The core would have to register each find as a vault, and these hidden vaults would then appear in tabs, file marks and documents. The price is that without the plugin Drey finds no repositories.

**A managed vault is read-only only where history or files are at stake.** A plugin that manages a vault writes its history itself. INV-GIT-01 lists what stays allowed. ([ADR-0082](../../../../09_architecture_decisions/0082-per-vault-files-seam-and-plugin-managed-repositories.md))

## Risks and technical debt

- Git writes past the local versions. A note that is not open keeps none when a pull replaces it, and uncommitted text that is discarded is gone unless the note was open. An untracked file that is discarded goes to the recycle bin.
- A conflict from applying a stash has no banner, because no merge is open. The panel lists the files and the stash stays. A cherry-pick or a revert that another program left open has no banner either.
- What a pull brings while the owner types is not covered: `refuseUnsaved` runs before git starts.
- The queue covers only this plugin. The core's own git calls and a terminal can still meet a locked index.
- The core reads the path of git from this plugin's settings, so it knows the plugin by name.
- The command handlers and the refresh of the state share one file, `plugins/git/main/index.ts`, of more than 1,100 lines.
