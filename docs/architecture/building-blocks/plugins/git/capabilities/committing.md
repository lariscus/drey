# Committing

You have changed some notes and want to record this state, perhaps also send it to the server. What happens between **Ctrl+Enter** and the new commit?

## The idea

A commit in Drey is git's commit, no more and no less. Git takes what is **staged** and writes it down with your message. The plugin does not change that. It only makes sure that the commit contains what you think it contains.

But you can be wrong about that. The table shows how, in the order in which Drey looks:

| What you may not have noticed | What git alone would do | What Drey does |
|---|---|---|
| The repository was only found, or another plugin manages it | commit | explains why you cannot commit here |
| A merge or rebase is open and a conflict is left | refuse | says that you have to resolve it first, and names the files if they lie beside your vault |
| The message is empty | refuse | asks for one |
| `Trip.md` is changed in its tab, but not saved | commit the older text from the disk | offers **Save all and commit** or **Commit anyway** |
| Nothing is staged | refuse | offers to stage all changes |
| Something is staged in another part of the repository, outside your vault | commit it as well | tells you how many files these are, and asks |

**A merge and an amend are commits, too.** While a merge is open, your commit completes it, and you may leave the message empty: git has prepared one. While a rebase is open, your commit continues it: git makes the commit it stopped at, with your message if you typed one, and replays the rest. It can stop again at the next commit. That is no failure, and the panel shows the new conflicts. **Amend the last commit** puts the last message into the field if it is empty, and your commit then replaces the last one. This is refused if any branch on a server already has the commit, as far as the last fetch or push knows, also when your branch has no counterpart there.

## Who takes part

| Component | Decides | Does not decide |
|---|---|---|
| `commit` in `RepoCommands` (window) | what you are asked, and in which order | whether the commit is allowed in the end |
| `RepoSession.run` | shows what is running, reports an error, takes over the new state. One command at a time | |
| The `commit` handler (main) | checks again what must not happen: found, managed, open conflicts in and beside the vault, no message, an amend of a published commit | whether unsaved tabs matter for an ordinary commit. Git itself rewrites no file in it. Continuing a rebase does rewrite files, so there the unsaved-tab check runs, before the commit is made |
| `stageCalls` | which files **Stage all** leaves out | |
| `pushArguments` | where a branch goes that was never pushed | |

## The flow

```mermaid
sequenceDiagram
    actor Y as You
    participant C as commit (window)
    participant H as Handlers (main)
    participant G as GitRunner
    Y->>C: Commit and push
    C->>Y: the questions, where they apply
    C->>H: commit(message, push)
    H->>H: refuse? check the state again
    H->>G: git commit, the message as input
    G-->>H: done
    H->>G: git push
    alt the push fails
        H-->>C: "The commit was created, but pushing it failed"
        C-->>Y: the message stays in the field
    else
        H-->>C: the new state
        C->>C: empty the message field
    end
```

*A failed push does not undo the commit.*

**1. Staging.** You stage single files or all of them. **Stage all** takes the vault, not the whole repository, and includes deleted files. It leaves out Drey's drafts and the half-written files of a save. Staging a file in conflict tells git that it is settled. So if one still holds git's markers (`filesWithMarkers`), you are asked first, and if its tab has unsaved text, it is not staged.

**2. The questions** run in the window, in the order of the table. If you choose **Save all and commit**, the tabs of this vault are saved first and the status is read again. If one is still unsaved afterwards, because you cancelled a question or the save failed, nothing is committed. What you had staged stays as it was staged: if `Trip.md` was staged before you saved, the commit has the staged text, and the saved one is still listed under Changes. That is git's rule.

**3. The commit.** The handler reads the state once more, because time may have passed. The message goes to git as input, not as an argument, so any character and any length works. Your hooks run and can refuse. If a hook rewrites files, a formatter for example, Drey does not hear of it: an open tab keeps the text from before, and Drey asks when you save it.

**4. The push**, if you asked for one. A branch that has no counterpart yet is published under the same name on `origin`, or on the first remote if there is no `origin`. For such a branch the push is refused if the repository has no remote, and also if you are on no branch at all. A push that the server rejects is reported with git's words. Drey never forces it: pull first, then push.

**5. Afterwards** the new state goes to the window, and the message is deleted from the field. If anything failed, it stays there. After a failed push the commit exists already, so do not commit again. Press **Push**.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Never `--force`, and no amend of a commit the server has.** The handler asks git for a remote branch that holds the commit, as of the last fetch or push. | Others may have built on it. | `published-history.spec.ts` |
| **Stage and stash through `stageCalls` and `stashPushCall`.** | Your half-written texts would otherwise be in a commit, and soon on a server. | `machine-state-args.spec.ts` |
| **A file name is never a pattern.** Only the two functions above switch patterns on, and they mark your paths as literal. | A note called `*.md` would stage all others with it. | `git-runner.spec.ts`, `machine-state-args.spec.ts` |
| **Save all and commit stops when a tab is still unsaved.** | The older text on the disk would be committed. | `repo-commands.spec.ts` |
| **Conflicts beside the vault count.** The state lists them in `conflictsOutside`. | Git refuses the commit because of them, and the panel would say that none is left. | `conflicts-outside.spec.ts` |
| **A failed push says that the commit exists.** | You would commit a second time. | *No test.* |

## Where a change goes

**Another question before a commit:** in `commit` of `RepoCommands`, at the place where its subject is known. If the case must never happen, check it in the `commit` handler as well. The window is not the last word.

**Another kind of file that Drey writes into a vault for itself:** add it to `MACHINE_STATE_EXCLUDES` and `isMachineStatePath` in the shared list, not in this plugin. The status of the panel leaves out the same files.

## Architecture decisions

- [Git as the installed program](../../../../../09_architecture_decisions/0065-git-vaults-source-control-plugin.md)
