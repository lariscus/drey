# Finding repositories

You add a folder to Drey. Which repositories does Source control show, how does it notice a change, and why can you not commit in some of them?

## The idea

There are three cases, and one folder on your disk can show all of them.

**The vault is a repository**, or lies inside one. `E:/notes` contains a folder `.git`, so it is one. You can do everything there.

**The vault only contains repositories.** You have added `E:/projects`, with the clones `website` and `drey-tickets` in it. `E:/projects` itself is no repository. "Not a repository" would be true and of no use to you. So the plugin looks for repositories below the folder and shows both: branch, changes, log. But it only shows them. Next to each stands **Add to this workspace** (**Add as vault** where no workspace is open). One click, and you can work in it.

Why this step? Among your clones may be one that a program keeps in order. `drey-tickets` is written by Crew, one commit for each step of a ticket. As long as nobody has registered it, nobody has claimed it either, and Drey cannot tell it from an ordinary clone. So a found repository is always read-only.

**The vault is managed by a plugin.** `drey-tickets` is now registered as a vault of its own, and Crew has marked it. Only the ticket store itself gets this mark. A folder of yours that contains a store, such as the main folder of a workspace, stays an ordinary vault. The panel shows it with a lock and "Managed by …". You can look at everything, but not stage, discard, commit, pull or push. Only an open merge or rebase can be finished there.

```mermaid
flowchart TB
    V["A vault"] --> Q1{"Does git know<br/>a repository here?"}
    Q1 -->|yes| Q2{"Marked by<br/>a plugin?"}
    Q2 -->|no| FULL["You can do everything"]
    Q2 -->|yes| MAN["Managed: look, but no<br/>stage, commit, pull, push"]
    Q1 -->|no| SCAN["Scan the folders below"]
    SCAN -->|"found some"| FOUND["Found: read-only<br/>until you register it"]
    SCAN -->|"found none"| NONE["Not a repository"]
    FOUND -->|"Add to this workspace / as vault"| V
```

*A found repository becomes an ordinary vault with one click, and then a mark of a plugin applies to it as well.*

## Who takes part

| Component | Decides | Does not decide |
|---|---|---|
| `locate` | asks git whether a vault lies in a repository, and where its root is. The answer is kept | |
| `discoverRepos` | which folders below a vault are repositories. Reads the file system only, git does not run | what is allowed there |
| `repositoryAppeared` | whether it is worth scanning again | |
| `computeState` | asks git for the changes and puts together the state of one repository | when that happens |
| `refreshNow` | runs all of this for one vault or for all, and sends the result to the window | |
| `scheduleRefresh` | gathers several causes into one run | |
| `ctx.vault.managedBy` (core) | whether a plugin manages this vault, and its name | what that forbids. The Git plugin decides this |

## The flow

```mermaid
sequenceDiagram
    participant S as RepoSession (window)
    participant H as Handlers (main)
    participant D as discoverRepos
    participant G as GitRunner
    participant F as Files panel (core)
    S->>H: status, when the window has loaded
    loop each vault
        H->>G: where is the repository?
        alt it is in one
            H->>G: status of the vault's folder
        else it is not
            H->>D: scan the folders below
            D-->>H: website, drey-tickets
            H->>G: status of each
        end
    end
    H-->>S: status-updated, the whole list
    S->>F: letters and colors for the changed files
```

*Drey's main process runs no git when it starts. The first question from the window does, also if the panel is closed.*

**1. Where is the repository?** Git answers with the root and with the path from there to the vault. The path matters when the vault is only a part of the repository: the panel limits itself to that part. Every failure counts as no. If git refuses the folder for another reason, for example because it belongs to another user, the panel gives that reason instead of "Not a repository".

**2. The scan.** It runs only if the answer was no. A folder is a repository if it has an entry `.git`. That can be a folder or, in a linked worktree, a file. The scan has limits, because a vault can be large:

- It goes three levels deep and shows at most 25 repositories. If there are more, the log says so.
- It leaves out folders whose name begins with a dot, `node_modules`, and folders at the top that begin with `_`, which are reserved for Drey.
- It does not follow links, and does not look into a repository it has found.
- It leaves out other vaults, and what lies inside or around them. They are shown already, and a managed one must keep its protection.

**3. The state of each repository**: branch, changes, conflicts, how far it is ahead of or behind the server, the number of stashes, whether a merge or rebase is open, when you last fetched. All come from git or from its files (`readOperation` for the open merge, `lastFetchOf` for the fetch), and stand in one record, `VaultGitState`. How far behind you are is the state of the last fetch: Drey never fetches by itself. In a linked worktree `.git` is a file that names the real git directory, and the plugin looks there (`gitDirOf`). Such a worktree shares its fetched branches with the main checkout, so the newer fetch of the two counts.

**4. The whole list goes to the window.** `RepoSession` keeps it, the panel draws it, and the core gets the letters for the Files panel.

**Several repositories share a panel.** It shows the one that contains the note you are working in (`pickCurrentRepo`). You can choose another one in the list.

## How the picture stays current

The state is a copy, and git tells nobody when something changes. So the plugin looks again whenever there is a reason:

| Cause | What is done |
|---|---|
| A note was saved, a vault changed | Status of that vault, 250 ms later. Causes that follow quickly become one run. If they concern several vaults, it covers all |
| A tab of any file was saved, the window has the focus again | Status of all vaults, at once |
| A command of the plugin ended. After a failure only for pull, applying a stash, and the push of **Commit and push** | Status of that vault and of the other vaults in the same repository, at once |
| **Refresh** in the panel, a change of the vault list or of a whole vault, a note or folder renamed, another path for git | The place of the repository and the scan are thrown away and done anew, then status. Until then the states last known stay on show |

The scan is the expensive part, so its result stays. A normal status run only looks whether the vault itself has become a repository, or whether a new one appeared at its top level. A new clone further down shows up after **Refresh**.

If you commit in a terminal, nothing tells the plugin. You see it when you return to Drey's window, because that is one of the causes.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Each command that changes something begins with `refuseDiscovered`**, and those a manager must rule out with `refuseIfManaged` ([INV-GIT-01](../README.md#inv-git-01-found-and-managed-repositories-take-no-free-form-changes)). | The scan can show a history that belongs to a program. | `discovered.spec.ts`, `managed.spec.ts` for today's commands. *No test notices a new one.* |
| **A question about a found repository checks it against the scan and the disk.** Never use a path from the window without `repoOf`. | The window could name any folder, or one that is gone. | `discovered.spec.ts` |
| **`registerVault` takes only a folder the scan has found.** | The window could otherwise make any folder a vault. | `discovered.spec.ts` |
| **The state of a vault is kept only when its scan has ended.** | A question in between would be answered without the found repositories. | `discovered.spec.ts` |
| **A status run does not scan.** Only what throws the result away leads to a new scan. | With each save, Drey would walk through your whole project folder. | `discovered.spec.ts` |
| **An older status run never overwrites a later one, and a scan that began before its result was thrown away is not kept** (`StatusRounds`). | Runs overlap. A repository you have just registered would stay in the list of found ones until the next **Refresh**. | `discovered.spec.ts` |
| **What another vault shows is not shown again.** | You would see the same repository twice, and once without its lock. | `discover.spec.ts`, `discovered.spec.ts` |

## Where a change goes

**Another fact about the repository in the panel**, for example the number of tags: add the field to `VaultGitState`, read it in both branches of `computeState`, and draw it in `createSourceControlWidget`. It is read with every status run, so it has to be quick.

**A new command:** a handler in `plugins/git/main/index.ts` with the refusal first and `refreshNow` last, a function in `RepoCommands` that asks you, and an entry in `openRepoActions`. Add it to the list in `discovered.spec.ts`. If it rewrites files, read [Pulling, merging and switching](pulling-and-merging.md) first.

**Other limits of the scan:** `SCAN_DEPTH` and `SCAN_LIMIT`. If you change what is left out, change `repositoryAppeared` in the same way. It looks at the same folders, and would otherwise report something new each time.

## Architecture decisions

- [Managed repositories](../../../../../09_architecture_decisions/0082-per-vault-files-seam-and-plugin-managed-repositories.md)
