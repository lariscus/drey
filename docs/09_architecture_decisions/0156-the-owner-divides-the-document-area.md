# 0156. The documents stand in one row, and the owner sets its widths and divides it into areas

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-24 |
| **Decided by** | Owner |
| **Supersedes** | [ADR-0037](0037-split-view-editor-panes.md) |
| **Superseded by** | none |

## Context

The open documents of a view stand in one row under one tab row. Drey shows as
many of them side by side as fit at a readable 768 px, all equally wide
([ADR-0037](0037-split-view-editor-panes.md)). The owner can ask for one more
column, down to 420 px each, or for fewer. He cannot say how wide a column is,
cannot put one document above another, and cannot give two groups of documents
tab rows of their own.

He wants to divide the area himself. On 2026-12-24 he chose between two worked-out
designs with pictures: the row stays and he divides, or every column has its own
tabs.

Words used here: a *column* is a place in a row of columns that share one tab
row. An *area* is a tab row with its columns.

## Decision drivers

**Must**

- Open tabs, their places and unsaved text survive the change and every restart.
- A document stands once in a view, and Drey still has one current document.

**Weighed**

- He arranges the documents as his work needs it.
- A tab stays where it is unless he moves it.
- The text stays readable in a narrow window.
- There is little to tell apart.
- It can be built in small steps, each useful by itself.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Keep the row as it is** | B | **The row stays, he divides:** automatic columns, and areas only where he makes them | C | **Every column has its own tabs:** Drey cuts and joins the rows with the width | D | **A free grid**, as in VS Code: split any pane in any direction |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| He arranges | 1 | Not at all | **★ 5** | Widths, right, down | **★ 5** | The same | **★ 5** | Without limit |
| Tabs stay | **★ 5** | One row | **★ 5** | One row until he divides it | 2 | Opening or closing a dock moves tabs between rows | **★ 5** | Only he moves them |
| Readable when narrow | **★ 5** | Fewer columns | **★ 5** | Fewer columns, areas join | **★ 5** | Rows join | 2 | Every pane is squeezed |
| Little to tell apart | **★ 5** | One kind of side by side | 3 | Columns that share a row, and areas with their own | 4 | One kind, but some cuts are Drey's and some his | 3 | One kind, nested |
| Small steps | **★ 5** | Nothing to do | 4 | Widths first, then areas | 2 | No useful first step | 3 | A tree beside the row |
| **Total** | 21 | | **★ 22** | | 18 | | 18 | |

## Decision

The row stays what Drey does by itself. What the owner divides becomes an area
with its own tab row and size.

Total 22 is close to keeping the row at 21: that is the cheapest, but it does not
give him what he asked for. At 1600 px, two automatic columns fit only while both
side docks are closed. With a tab row for each column, every dock he opens would
move tabs from one row to another.

**Widths (built)**

1. The line between two columns can be dragged. It stops where one of the two is
   420 px wide.
2. A width belongs to the place and not to the document. It is stored as a share
   of the document area, with one set for each number of columns. What is drawn is
   computed from the set and the measured width; a column that would get less than
   420 px is held there and the others give. A window that gets its old width back
   therefore gets the old columns back.
3. A width never changes how many columns there are. The number still follows from
   the room, the open documents and his wish, and it stands still during a drag.
4. The widths are part of the layout of a view: stored with the session, saved and
   reverted with the view. A set that cannot be read means equal columns.

**Areas (built)**

5. He divides an area to the right or down. Areas stand in columns, and a column
   can be divided down; there is no column inside a lower half. An area is at
   least 420 px wide and 240 px high.
6. Each area is the row of today in small: its own tabs, its own automatic columns
   with their widths, its own number of columns and its own pair of *open beside*.
7. A tab moves when he divides, drags it or presses a key. It goes to a place in the
   row of another area, or to an edge of an area, which divides there: left and
   right give a column of full height, above and below a place in the column. It is
   never shown twice, and it keeps its text, saved or not, its undo history and its
   place in the text.
8. In a window that is too narrow or too low, the area divided off last joins the
   one it came from. This happens on the screen only: the stored layout does not
   change, and the areas come back in reverse order.
9. An area goes when its last tab is closed or moved away, and its room goes back.
   The last one stays, empty. *Reset layout* joins all areas into one.
10. The session keeps its one list of all documents in order. The areas are stored
    beside it, so a build or an entry without them shows everything in one row, and
    a document that no area names goes to the first one. An area below another also
    names its column and its part of the height. An area without them is a column of
    its own, and a build that does not know them shows all areas side by side.

**What stays valid of [ADR-0037](0037-split-view-editor-panes.md)**

- One service holds where the documents stand, another holds each document once.
- A document has one pane in a view, and each pane its own editor.
- Commands act on the document with the caret. The active document, around which
  the visible columns are laid, can be another one.
- Each dock can hold one editor pane with tabs of its own.

What ends is its rule that there is no splitting by hand and nothing stands above
another document.

## Consequences

- He gives the document he writes in more room, and Drey remembers it for each
  view.
- Text keeps its reading width: a wider column gives a wide table, a diagram or the
  comments beside the text more room, not longer lines.
- Code must ask for the width of a column. It cannot compute it from the area and
  the number of columns any more.
- With areas there are two kinds of side by side. Only the tab row tells them
  apart, and each further row costs 40 px of height.
- Code that asks for "the row" or "the active document", such as the Assistant and
  the plugins, must get the area with the caret. Every caller is checked when the
  areas are built.
