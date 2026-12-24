# Outline

The Outline plugin shows the headings of the open note as a tree in a panel, marks the heading at the caret and moves the caret to a heading on a click. It reads the text of the tab, so it has no index, no main process part and no data of its own. It is a block of its own because it can be switched off; apart from the sample plugin it is also the smallest one with a panel.

This page opens the block *Outline* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- the heading tree of the open tab, its folding and the highlight of the current heading,
- moving the caret to a heading,
- drawing the marks that other plugins set on sections.

**It is not responsible for**

- what a heading is: the core,
- who sets a mark and what it means: the plugin that sets it, for example Crew,
- headings of notes that are not open: none. Search over sections is [Search](../../../capabilities/search.md).

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| Panel in a dock | Owner | See the structure and jump |

The panel keeps the id `outline`. Outline registers nothing for other plugins.

**Uses**

| Neighbour | What for |
|---|---|
| [Plugin host](../../plugin-host/README.md) | Registration |
| [Shell](../../shell/README.md) | The open note, its text and the editor |
| `SectionStatesService` of the core | The marks of other plugins |

## Building block view

![Outline consists of the panel, the caret tracker and the heading tree, all in the window](parts.svg)

*All of Outline runs in the window; text and caret reach the panel on two separate ways.*

### The outline panel

It draws the tree of the open tab and builds it anew from the whole text after each change, which the core reports about 150 milliseconds after typing stops. It owns the folding of each note and a button that folds all; both are forgotten when Drey ends. A click on the arrow of one heading ends "fold all": this heading opens, the others of the note stay folded. It draws the mark that another plugin set on a heading of level 2 or 3, addressed by title and by which one of that title it is, without knowing who set it. On a click it moves the caret in the editor used last, and opens the note through the core if it has no working editor for it. For a file outside every vault the click then does nothing.

### The caret tracker

The core does not report when the caret moves, so the plugin adds a small extension to each editor that does. It moves only the highlight; the tree is not built again. The highlighted row is the last visible one at or above the caret, so a folded part highlights the heading above it. It remembers the editor used last for the jump.

### `buildOutlineTree`: the heading tree

It turns the headings of a text into a tree by their levels. It names each row by the titles above it (`parentKeys`), its own title and its position among equal ones, not by line number. It also counts which section of a title each heading is, for the marks (`sectionOccurrences`). What a heading is comes from the core (`noteHeadings`): one to six `#`, a space and a text, outside fenced code and frontmatter.

## Runtime view

A click can come while the tree on screen is a little older than the text.

```mermaid
sequenceDiagram
    participant P as Outline panel
    participant H as buildOutlineTree
    participant E as Editor (core)
    participant S as Shell
    P->>H: current text: where is this row now?
    H-->>P: line of the row
    alt an editor of this note is known
        P->>E: put the caret there and focus
    else none is known, and the file is in a vault
        P->>S: open the note at that line
    end
    E-->>P: caret moved, highlight the row
```

The row carries a line number from the last build. The panel looks the row up again by its name in the current text and uses the old number only if the row is gone. The way through the editor is preferred because it works for each tab, also for one that belongs to no vault, and cannot open a second tab.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Headings | The text of the open tab | Read again on each change |
| Folding per note | Memory of the window | Until Drey ends |
| Marks of sections | The core | Until the tab of the note closes |

### Rules

| Rule | Why | Held by |
|---|---|---|
| Take headings only from the core's heading rule. | A mark would sit on the wrong row as soon as a code block holds a `#`. | `outline.spec.ts` |
| Do not use a line number as the identity of a row. | Folded parts would jump while the owner types. | `outline.spec.ts` |
| Do not build the tree again when only the caret moves. | The caret moves with each key. | *nothing* |
| Keep the panel id `outline`. | The layout of the core names it; a new id would lose its place in the dock. | *nothing* |

## Architecture decisions

**The tree is made from the text in the tab, not from the file.** It shows what the owner sees while writing, before a save, and nothing can be out of date. The price is that it shows no note that is not open.

**A row is identified by titles, not by line number.** Line numbers change with each added line, and folded parts would jump. The price is that renaming a heading forgets its folding.

**The heading rule is the core's, the one that addresses the marks.** A row and its mark then cannot disagree about a code block or the frontmatter. The price is that this is not the rule that search uses (see below).

## Risks and technical debt

- Drey has two rules for what a heading is. Outline uses the stricter one. [Search](../../../capabilities/search.md), tags, tasks and backlinks use another, which does not skip the frontmatter and is easily confused by nested code blocks. A comment line `# ...` in the frontmatter can therefore be a section in a search result that the Outline does not show. One rule for both would change what a search finds, so it is a change of its own.
