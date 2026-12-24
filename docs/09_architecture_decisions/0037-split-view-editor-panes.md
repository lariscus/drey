# 0037. Documents stand side by side in panes, one document in each, and Drey still has one current document

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-09 |
| **Decided by** | Owner |
| **Supersedes** | [ADR-0003](0003-multi-document-editor-tab-model.md) |
| **Superseded by** | none |

## Context

The editor showed exactly one document at a time. It kept one list of open
documents and one "current document". Many parts of Drey read that current
document directly: the Assistant, tasks, saving, the status bar, keyboard
shortcuts, the calendar and the tag search, about 20 files in all.

The owner wanted to see two documents side by side. That needs more than one
editor at the same time, which the model with one current document could not
express.

A **pane** is a place for a document in the window. The **caret** is the text
cursor. The pane with the caret is the one the owner writes in.

## Decision drivers

**Must**
- Different documents can be seen side by side.

**Weighed.** No order of importance was recorded.

- The parts that read the current document keep working.
- There is no complexity for a use nobody asked for.
- A later wish for more panes does not need a rebuild.

## Options considered

The choices were recorded as three separate questions.

### Can two panes show the same document?

| Driver \ Option | A | **Same document twice:** two panes may show one document | B | **Shown once:** a document that is open is revealed in its pane |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: two editors on one text, each with its own cursor and undo, race each other. Nobody asked for it | – | Chosen: the wish was to see different documents side by side |

### How are the panes arranged?

| Driver \ Option | A | **Two fixed panes** | B | **Split tree:** split right or down again and again |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: a later grid would need a rebuild | – | Chosen: it costs little more than two fixed panes |

### What does an editor belong to?

| Driver \ Option | A | **Editor bound to a document:** panes are only a way of drawing | B | **Editor bound to a pane** |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: everything that reads the pane in use would need a second identity | – | Chosen: one pane for each document gives that binding |

## Decision

One service holds where the documents stand, each in a pane with its own
editor. The service that holds the open documents keeps each of them once, and
presents the document of the pane with the caret as the current document. So
the parts of Drey that only need "the current document" did not have to change.

What follows for everybody who builds on it:

- Within one view (a saved arrangement of the window,
  [ADR-0089](0089-views-saved-layouts-with-their-own-tabs.md)) a document
  stands in one pane only. Opening it again reveals that pane.
- Editing and saving commands act on the document with the caret. An action
  that means another document must name it.
- A request that reaches every pane must say which pane answers it, or each
  pane acts on it.
- The **active** document, around which the visible panes are laid, can differ
  from the one with the caret. A plugin that asks for the document in focus,
  as the Assistant and Pia do, gets the active one.
- The visible documents stand in one row, one document in each pane, as many as
  fit the width, or fewer if the owner chooses so. A click into a pane in view
  moves the caret and does not move the row.
- Each dock (a side or bottom area of the window) can also hold one editor
  pane, with tabs of its own.

The split tree no longer holds. Drey offers no splitting by hand and no panes
above each other.

## Consequences

- Each pane is an editor of its own, with its own live preview and spell
  check.
- One view cannot show two places of the same document side by side.
- There are two notions of "current", the active document and the one with
  the caret. Code must choose the right one.
- Saving an untitled document under a name, from a pane without the caret,
  puts the saved file next to the pane with the caret, not at its old place.
