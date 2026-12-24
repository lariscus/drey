# 0134. One board component draws every board

| **Status** | Accepted |
|---|---|
| **Date** | 2026-12-12 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

A *board* is a row of *lanes* (columns) that hold cards. The owner wants the
board of Work, where Crew's tickets stand, to read like the kanban tool he uses:
lanes clearly apart from the background and from their cards, cards that do not
look like windows, and in each lane folding, a new entry where it makes sense,
sorting and above all a text filter. He wants this built once as a shared part,
not once for each board.

Drey had one board, drawn by the plugin for tickets. Mission Control, the web
page for Crew, will want one. Written one by one, boards would drift apart in
look and behaviour, as two chat transcripts did before
[ADR-0110](0110-the-chat-transcript-is-a-base-component.md).

A plugin may not import another plugin's code, and its window part reaches the
core only through shared code and the plugin SDK
([ADR-0044](0044-runtime-plugin-system.md)).

## Decision drivers

**Must**

- Every plugin and Mission Control can use the board.

**Weighed**

- Code that needs the page (HTML, CSS) is not placed where every plugin bundle
  and the main process see it.

## Options considered

| Driver \ Option | A | **Each board on its own:** every place writes its own lanes | B | **A shared module:** code in the folder that the window and the main process both use | C | **A library of its own:** plain page code that the core hands to plugins through the SDK |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Not chosen: boards drift apart | – | Not chosen: it puts page code where every bundle and the main process see it | – | Chosen: one board for everybody, and page code stays in the window |

**Ruled out:** a board inside the plugin for tickets. No other plugin and not
Mission Control could use it.

## Decision

Drey has one board component, a library without a framework, and plugins draw
boards with it through the SDK and build no lanes of their own.

It is the place that every board can reach without bringing page code into the
main process.

What follows for everybody who builds on it:

- A plugin creates a board with `ui.createBoard`. It hands over lanes of generic
  cards, a function that draws one card, and the options of each lane. It hands
  over the whole list each time.
- The component owns what every board needs: the lanes, folding a lane to a
  strip, a text filter and a sort menu in each lane, the `+` where the plugin
  asks for it, dragging cards, and the scroll position. An empty lane starts
  folded and opens when a card arrives, unless the owner chose otherwise. A
  plugin can switch this off. A lane is reordered by hand only while it shows
  the plugin's own order.
- Which lanes are folded and how each is sorted is kept for each board on this
  computer. Filter text and scroll positions last as long as the window.
- The component owns the look, taken from the app's colours and sizes. What a
  card shows is the plugin's.
- A board of Mission Control uses the same library. Mission Control has no board
  yet.

## Consequences

- A further board is a list of lanes and a way to draw a card, not a new
  component.
- The behaviour of boards changes in one place.
- The SDK carries the board's interface, so a change to it concerns each plugin
  that draws a board.
- The window has a third kind of surface, for boards only: a card's surface
  stands one step above its lane and never takes the colour of a tab.
