# 0089. A view is a named, saved layout with its own tabs

| **Status** | Accepted |
|---|---|
| **Date** | 2026-11-04 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey had one layout: three docks (the side and bottom areas with panels), one
area for documents and one set of open tabs. That fits a note app.

The agent system, which the tickets plugin brings, puts a second kind of work
next to notes: tickets, boards, reviews and the agents. With one layout the two
compete for the same docks and the same tab bar. Every switch of activity means
rearranging panels and closing or hunting tabs. The owner found the agent
system and the note app hard to tell apart.

## Decision drivers

**Must**
- The core knows no plugin features
  ([ADR-0044](0044-runtime-plugin-system.md)). A plugin contributes its own
  arrangement.
- A file that is open in two places has one text, one unsaved state and one
  save conflict.
- The Assistant's tools keep reading and changing open files through their
  tabs.

**Weighed**
- The two kinds of work are kept apart, in their panels and in their tabs.

## Options considered

| Driver \ Option | A | **One layout** with richer tab groups | B | **Shared tabs,** separate docks | C | **A second window** for each activity | D | **Views:** named layouts with their own tabs |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: the panels differ as much as the tabs | – | Not chosen: the tab bar is where the confusion shows | – | Not chosen: no shared documents or docks, and Drey runs as one instance | – | Chosen: panels and tabs change together, documents stay shared |

**Ruled out:**

- The browser page of Mission Control (the page that steers the agents) in a
  tab, because it has no editor, no docks and no links to other tools.
- A *Work* layout built into the core, because the core knows no plugin
  features.

## Decision

A **view** is a named, saved layout: which panel stands in which dock, the
sizes, the open documents with their places
([ADR-0037](0037-split-view-editor-panes.md)) and the tabs. Settings, theme,
status bar, notifications and the Assistant's history are the same in all
views.

The problem lies in the docks and the tab bar together, so both belong to the
view.

What follows for everybody who builds on it:

- *Notes* is always there. A plugin can offer views, either with panels in the
  docks or filling the whole space. The owner can save the current layout as a
  new view. Only the owner's views can be renamed or deleted.
- The owner switches in the title bar, with `Ctrl+1` to `Ctrl+9` or with a
  command.
- Tabs belong to views. The tabs of other views are hidden. One document can be
  shown in several views, and the tab's menu says in which.
- A document is open once, however many views show it. Closing its tab takes it
  out of the current view. The document closes, asking about unsaved changes,
  when no view holds it.
- A new tab opens in the current view, unless its plugin names a home view for
  it. Then Drey switches there. A plugin can ask to stay. The reverse, that a
  note opened from a plugin's view goes to *Notes*, is not built yet. Neither
  is a command for the owner to open such a document where he is.
- The layout a view has when it is first shown counts as saved. After that it
  is saved only when the owner says so. Other changes alter the working layout,
  which survives a restart and which he can revert.
- A plugin that changes its view's first layout does not overwrite what the
  owner arranged. One exception: a view with panels in the docks that a plugin
  registers as its own shows exactly the panels the plugin names.
- The list of views is the same in all workspaces
  ([ADR-0116](0116-the-workspace.md)). What a view holds belongs to the
  workspace.
- Switching back shows a view as it was left, with panes, sizes, tabs, scroll
  position and cursor. Folded header blocks and a text selection are to come
  back too; that is not built yet.
- A plugin can put a dot on its view's name to say that something there needs
  the owner.

## Consequences

- Docks and document area keep a layout for every view. Most other code stays
  unchanged, because it asks for the current document and not for its place.
- A tab can be out of sight in another view. The owner has to know in which.
- Views that are not shown draw no documents.
- A document has one remembered scroll position, shared by all views that show
  it.
