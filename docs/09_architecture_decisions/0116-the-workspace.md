# 0116. Drey opens one workspace: a main folder and further folders, defined in a file

| **Status** | Accepted |
|---|---|
| **Date** | 2026-11-23 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Two models answered the same question: which folders belong to this piece of
work?

- The registry of vaults ([ADR-0051](0051-multi-vault-registry.md)). A vault is
  a folder of notes. All registered vaults showed at once, and one of them got
  new content.
- The **projects** of Crew, the tickets plugin that lets agents work on
  tickets. A record in Crew's tickets repository named the vaults, folders and
  Git repositories of a project, and what a run may do with each.

The owner wanted one concept: a **workspace** that is what Drey opens, one at a
time, with each of its folders as a root of its own in the Files panel. Crew is
planned to move into a repository of its own, so the core must own the
workspace, and Crew must read it through a contract.

## Decision drivers

**Weighed.** No order of importance was recorded.

- There is one answer to what belongs together, for the owner, the Assistant
  and Crew.
- The definition reaches a second computer and the phone.
- The core does not depend on anything of Crew.

## Options considered

| Driver \ Option | A | **Keep both:** vaults and projects side by side | B | **Workspace, all shown at once** | C | **Workspace, one at a time** |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: two models, two settings pages and a filter as a bridge between them | – | Not chosen: the owner wanted one at a time | – | Chosen |

The question where the definition is kept was recorded too.

| Driver \ Option | A | **Drey's user data folder** | B | **Crew's tickets repository** | C | **A file in the main folder** |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: it does not travel, and Crew's background service would depend on Drey's private settings | – | Not chosen: it ties the core to Crew, against the planned split | – | Chosen: it travels with the folder |

## Decision

A workspace has a lasting id, a name, a colour, a few sentences about its
purpose, one **main folder** and any number of further folders. New notes,
daily notes and chats go into the main folder. A further folder can be switched
to *Read only*: then neither the owner nor a model writes into it through Drey.
Whether a folder is a Git repository is seen on disk and not stored.

The definition is a file, `.drey/workspace.md`, in the main folder or in one of
the workspace's repositories. It holds no absolute paths. Each computer keeps
for itself where the folders lie. One file answers the question for all, it
travels, and Crew can read it without Drey's code.

What follows for everybody who builds on it:

- One workspace is open at a time. Files, searches, tags, tasks, backlinks, Git
  and the tools that Drey offers to other programs over MCP (the Model Context
  Protocol) work over its folders. The watcher for outside changes
  ([ADR-0045](0045-optional-vault-file-watcher.md)) covers only the main folder
  so far.
- What git ignores is left out where many notes are searched. A repository is
  indexed like any other folder and at the same time.
- A switch asks about unsaved tabs. Each workspace keeps its own tabs, docks
  and saved views ([ADR-0089](0089-views-saved-layouts-with-their-own-tabs.md)).
  The list of views is the same everywhere.
- The core owns the workspace, and Crew reads it through a small shared
  package and through the list of workspaces that Drey hands on. Crew's code
  should take nothing else from Drey. This is not built yet: Crew's engine also
  uses Drey's shared code.
- A Crew project is a workspace. A run of an agent reads the folders of its
  workspace, within the access rules, and writes only notes in the main folder,
  where its profile allows it. It never writes a repository through Drey's
  note tools. It works on code in a separate Git working copy.
- Each workspace has its own store of tickets, and the board shows that of the
  one that is open. Where the store lives is decided in
  Crew's decision 0103.
- Crew's own files are no workspace. They have a home of their own.
- The tool names for other programs keep the word *vault*, because programs,
  prompts and models depend on them.
- Nothing is migrated. A computer works with plain vaults until the owner makes
  the first workspace.

## Consequences

- Notes of another workspace are a switch away and no longer always visible.
- A code repository in a workspace brings large folder trees into Files and the
  indexes.
- *Read only* holds for everybody. A folder cannot be writable for one and
  closed for another.
- A second folder of notes that agents may write needs a workspace of its own.
- Crew's background service keeps working while Drey is closed, from the last
  list of workspaces that Drey wrote.
