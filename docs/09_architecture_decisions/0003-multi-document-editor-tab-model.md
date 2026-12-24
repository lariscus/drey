# 0003. One service holds all open documents, and one editor view shows the active tab

| **Status** | Superseded |
|---|---|
| **Date** | 2026-09-05 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | [ADR-0037](0037-split-view-editor-panes.md) |

## Context

The editor held exactly one document. Opening another file replaced it and
asked first if there were unsaved changes. This had been deliberate: tabs were
to be built when there was more than one thing to hold.

The design prototype showed a bar of tabs above the text, each with a button to
close it and a mark for unsaved changes. The owner wanted to be asked about
unsaved changes when he closes the program, not when he switches tabs. So more
than one text had to stay alive at a time.

## Decision drivers

No drivers were recorded beyond the reasons in *Options considered*.

## Options considered

| Driver \ Option | A | **One service, one view:** one service holds a list of documents, and one editor view swaps its text | B | **One service per document:** each tab has its own service and view, and a further service keeps the list |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: one place owns the state, and the other parts of the window did not have to change. The price: the undo history is lost when the tab changes | – | Not chosen: needs a service for the list, and one to create and destroy with each tab. Each view would keep its undo history |

## Decision

One service holds all open documents and which one is active, and a single
editor view shows that one (option A).

One place kept all document state, and no service had to be created and removed
with each tab. The lost undo history was accepted for the time being. One view
per tab was the way back if it annoyed in use.

What followed for everybody who built on it:

- Switching tabs never asked. Unsaved text stayed in memory. Only closing a tab
  with unsaved changes asked.
- A daily note that did not exist yet opened as a draft from its template.
  Nothing was written until the owner had typed something and saved, so
  clicking through the calendar created no empty files.
- Other new text, such as exported search results, used the same kind of tab.
  Its first save asked for a place inside the vault.

## Consequences

- The tab bar and the list of open documents were only views of one state.
- Undo did not survive a switch of tabs.
- Closing the whole program did not ask about unsaved changes yet. That was
  left for later.
- A later watcher for changed files would have to leave drafts out, because
  they were open but not on disk.
