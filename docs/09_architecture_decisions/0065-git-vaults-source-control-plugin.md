# 0065. A vault can be a Git repository, and a plugin works with it through the installed git

| **Status** | Accepted |
|---|---|
| **Date** | 2026-10-11 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

A vault is a folder of notes. The wish was to keep documentation that lives in
a Git repository, next to the code, in Drey as a vault and to work with it
there: see which files are changed, new or deleted, commit, push and pull, and
switch branches.

Three things stood in the way. The Files panel showed nothing about a file but
its name. Drey had nothing for Git at all. And Drey's own bookkeeping disturbed
such a repository: every save of a note with frontmatter (the header block of a
Markdown file) set the date of the last change and added a missing creation
date, which shows up as a change in every page touched.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Git works as the user has set it up: logins, SSH keys, proxies, hooks.
- No native code module (compiled code that ships with the application).
- It works without an installed git.
- The core knows nothing about Git.
- Files of others are not changed unasked.

## Options considered

How Git is reached. 5 meets the driver fully, 1 hardly. The scores were added
later from the recorded arguments.

| Driver \ Option | A | **Installed git**, run as a program | B | **isomorphic-git:** Git written in JavaScript | C | **nodegit:** a native binding of a Git library |
|---|:-:|---|:-:|---|:-:|---|
| The user's setup works | **★ 5** | Logins, keys, hooks and settings unchanged | 1 | No SSH, no hooks; Drey would store passwords in plain text | 2 | Less compatible with the setup than the program |
| No native module | **★ 5** | Another program, no module | **★ 5** | Pure JavaScript | 1 | A native module |
| Works without installed git | 1 | git is required | **★ 5** | Needs none | – | not recorded |
| **Total** | **★ 11** | | **★ 11** | | 3 | |

C is missing one score. At most it would reach 8. It was also recorded against
B that it is slow on large repositories.

How the Files panel learns the state of a file.

| Driver \ Option | A | **Neutral marks:** a plugin hands in a sign and a colour per file | B | **Git inside the Files panel** |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: small, and other sources can use it later | – | Not chosen: the core would know Git, and code would be left over with the plugin off |

Where a deleted file shows.

| Driver \ Option | A | **In the panel of the plugin** | B | **As a row without a file** in the Files panel |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: the tree shows what is on disk | – | Not chosen: opening, renaming, dragging and selecting would all need exceptions |

What a save does to frontmatter.

| Driver \ Option | A | **Update what is there, add nothing** | B | **A switch per vault** for Drey's dates |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: no setting, and right for own and foreign notes | – | Not chosen: one more setting to explain, with a wrong default somewhere |

## Decision

A plugin that can be switched off holds the Git features of the vaults. It runs
the installed git as a program, and the core only offers neutral functions to
it.

The user's setup decided: the target user has git installed, and the installed
program brings their logins, keys and hooks without Drey storing a password.

What follows for everybody who builds on it:

- git is run without a shell, so a file or branch name is not read as a
  command. Commands on one repository run one after another.
- git does not ask for a password in a terminal. A credential helper or SSH
  agent answers, or the command fails with git's own message.
- Network commands have no time limit and can be cancelled
  ([ADR-0014](0014-no-chat-timeout-cancellable-tasks.md)).
- A vault is the root of a repository or a folder inside it. In a folder,
  status, stage and stash cover that folder only. A commit takes whatever is
  staged, and Drey says when staged files lie outside the vault.
- The core offers marks on files, a read-only comparison view and a notice that
  files have changed. After git has rewritten files, the tree, the indexes and
  the tabs without unsaved text follow.
- Nothing is lost without a question. A commit with unsaved tabs asks. A
  command that would rewrite a file with unsaved text in a tab is refused.
  Discarding asks, and an untracked file is deleted the way Drey deletes any
  note.
- The plugin covers status, stage, commit, amend, branches, merge, stash,
  history of the repository and of a file, fetch, pull and push. A rebase that
  a pull started can be continued or aborted, and "keep mine" means the owner's
  version there too.
- Drey never forces a push, and refuses to amend a commit that a branch on a
  server already has, as far as the last fetch or push shows. The plugin does
  not clone, starts no rebase or cherry-pick and stages no parts of a file.
- A repository that Drey merely found below a vault is read-only. A vault that
  another plugin manages takes fewer commands
  ([ADR-0082](0082-per-vault-files-seam-and-plugin-managed-repositories.md)).
- A save adds no frontmatter. It updates the date of the last change only where
  the note already has that entry. This holds in every vault.

## Consequences

- Without an installed git the feature is missing. The rest of Drey works, and
  the settings take the path of the program.
- An SSH key with a passphrase and no agent can fail, because git cannot ask.
- The state is read again after saves, changes, the plugin's own commands and
  when the window gets the focus. A change made outside Drey shows up on the
  next of those ([ADR-0018](0018-manual-refresh-no-file-watcher.md)).
- The history of a file ends at a rename.
- Hidden files such as `.gitignore` do not show in the Files panel.
- Drey creates chat notes, drafts and daily notes in the active vault. A
  documentation repository is better not the active vault, or those files land
  in it.
