# 0080. A ticket's worktree lies in one visible folder of the tickets folder and is removed through Git

| **Status** | Accepted |
|---|---|
| **Date** | 2026-10-20 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

An agent of Crew works on a ticket in a **worktree**, a second checkout of the
repository on the ticket's own branch
(Crew's decision 0075). The
**tickets folder** is the folder that holds Crew's own files.

The worktrees lay hidden in a folder of this computer, and the owner could not
see them. No supported way removed them. A worktree deleted by hand stays
registered in Git, and a left-over one blocked the next run with "already checked
out".

## Decision drivers

**Weighed.** No order of importance was recorded.

- The owner sees the worktrees.
- Nothing that holds uncommitted work is lost without the owner's consent.
- A left-over checkout does not block the next run.
- The worktrees do not show up as notes or end up in commits.

## Options considered

Where the worktrees lie:

| Driver \ Option | A | **`tickets/_worktrees`** | B | **`_worktrees` at the root of the tickets folder** | C | **One root folder for the whole computer** |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: it broke a rule of the ticket file format and pulled skipped folders into the board's code | – | Chosen: visible, beside the tickets | – | Not chosen: the owner kept the visible folder |

## Decision

A worktree lies under `_worktrees/<ticket-id>` in the tickets folder unless its
repository names another place, and a worktree that Git knows is removed only
through Git, so that the owner sees the worktrees and Git's records stay right.

What follows for everybody who builds on it:

- **Reserved names.** A folder or file whose name starts with `_` directly at the
  root of a vault is left out of Drey's file tree and search index. This holds in
  every vault. Further down, and under `tickets/_meta`, the underscore means
  nothing. Git ignores `_worktrees`.
- **Another place.** A repository can name its own base folder with `worktrees:`
  in the list of repositories, absolute or relative to the tickets folder.
- **One place computes the path.** It is worked out when the run is put together
  and handed to the runner. The runner does not work it out again.
- **One folder for one worktree.** The folder name was chosen when ticket
  numbers were unique and a ticket had one repository. Two tickets of different
  workspaces, or two repositories of one ticket, must not share a folder.
- **Removing one ticket's worktree** goes through `git worktree remove`. A tree
  with uncommitted changes is refused unless the owner confirms. A tree that does
  not answer is an error. The branch stays, and the removal is logged.
- **Clean up all** removes the worktrees that no live run uses, also while the
  runner sleeps, and tidies Git's list. It keeps changed trees, and it keeps
  trees of unfinished tickets that hold files Git ignores. It reports what it
  removed, kept and could not remove.
- **Folders that Git does not know** are listed to the owner. *Clean up all*
  removes such a folder only if it holds nothing but links.
- **Before a run**, another checkout of the same branch is removed if it is
  clean, not locked, not in use and not the repository's own folder. One with
  ignored files is moved aside. A folder at the ticket's own path that Git does
  not list is deleted and made anew if it is clean and holds no ignored files.
  Otherwise it is moved aside and never deleted. If it is on another branch,
  the run does not start.

When a finished ticket's worktrees go is decided in
Crew's decision 0099. A review reads a second
checkout of its own, `<ticket-id>-review`, beside the ticket's worktree. Copies
of tickets for agents lie in `_workcopy`, so that they are not taken for
worktrees.

## Consequences

- The owner finds the work of each ticket in one folder.
- Folders that were moved aside stay until the owner deletes them.
- Clean up and the start of a run do not lock each other across programs. A
  start that collides with a clean up fails with a message. A lock was not
  chosen, because clean up skips what is in use and goes on after a failure.
