# 0184. The Assistant changes a drawing by naming what changes, and Drey writes the file

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner, from drawn pictures; which plugin does the work, and how an open drawing is protected, were worked out while building |
| **Supersedes** | One sentence of [ADR-0064](0064-drawio-diagrams.md), see *Decision* |
| **Superseded by** | none |

## Context

The Assistant draws with Mermaid, a short text in the note that Drey shows as a picture. The user
cannot move a box of such a picture with the mouse. In the draw.io editor, which ships with Drey,
he can, but there the Assistant could not help him any further:
[ADR-0064](0064-drawio-diagrams.md) gave it no tool for diagrams.

It could only treat a `.drawio` or `.drawio.svg` as text. draw.io mostly stores a page packed, so
that text says nothing to a model, and one wrong name in the XML makes an arrow disappear without a
message. A `.drawio.png` was closed to it.

Drey can turn Mermaid into a draw.io drawing with the files of the editor alone, without a visible
window and without a network. The editor does not report a mistake in the text, though: it draws a
box that means nothing.

## Decision drivers

**Must**

- A drawing is never damaged by a model, and work of the user that is not saved yet is never
  overwritten.
- Nothing leaves the computer for it.

**Weighed**, most important first

- What the user moved, coloured or added by hand stays as it is.
- The Assistant can change a drawing in every format Drey opens.
- Little is added to Drey.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Names and orders:** the model reads a list of boxes and arrows and says what changes | B | **The model writes XML:** Drey unpacks the page and hands it over as text | C | **Mermaid only:** the Assistant changes the Mermaid text, and Drey converts it anew |
|---|:-:|---|:-:|---|:-:|---|
| Work by hand stays | **★ 5** | Drey touches only the cells that are named | 3 | Only if the model copies everything else exactly | 1 | Each conversion places everything anew |
| Every format | **★ 5** | The list looks the same for each | 3 | Large drawings do not fit | 2 | Only drawings that began as Mermaid |
| Little added | 2 | Reading, changing and showing drawings are code of Drey | **★ 4** | Packing and unpacking | 3 | A stored Mermaid text beside the drawing |
| **Total** | **★ 12** | | 10 | | 6 | |

## Decision

Recommended: A. A model gets the names, ids and connections of a drawing, and answers with orders:
rename, add, connect, remove. Drey carries them out in the file. A new drawing is made by Drey from
Mermaid text. A model never writes draw.io XML.

*Work by hand stays* decided against B and C.

This narrows [ADR-0064](0064-drawio-diagrams.md): its sentence "The Assistant has no tool for diagrams" no longer holds.
Everything else there stays, above all that the editor is draw.io's own and that the diagram lives
only in its file.

1. Three tools of the vault toolset do it ([ADR-0071](0071-unified-vault-toolset-and-agent-loop.md)):
   one reads, one changes, one makes a drawing from Mermaid text. All rules of the other changing
   tools hold for them: rights of a folder, private content, text from others, read-only paths and
   the question before a change. In the question the user sees names, not XML.
2. The orders of one call are carried out together or not at all. Every byte of the page outside the
   cells that are named stays as it was. If the page was packed, it is packed again.
3. For the Assistant the text tools are closed for drawings. Programs on the MCP server get the
   three tools as well and may still write such a file as text, as before.
4. The tools are there only while a plugin offers an *engine* that draws the picture of a drawing.
   Today that is Diagrams, when the draw.io editor is in the build. Without it a changed file would go on showing its old picture.
5. The engine works in a hidden window of its own: no Node, no file, no network, only the files of
   the plugin, one job at a time and with a time limit. Every other connection of the window is led
   nowhere, and web addresses of fonts are taken out of the picture. Mermaid checks the text there before
   draw.io gets it.
6. A drawing that is open in the editor saves by itself. So the tool first asks the tab to write what
   it holds, and asks again right before its own write. If the tab cannot do that, nothing is
   changed. A closed tab that still holds work does not write over a file that has changed since: it
   puts the work beside it as a file of its own and says so.
7. A drawing is unpacked only up to a fixed size. A larger or damaged file is refused with a
   sentence. Names out of a drawing are shown as text everywhere, never as HTML.
8. The change itself is kept as [ADR-0124](0124-pia-s-changes-are-tracked-changes.md) says for
   diagrams: written at once, with the version before it beside the file. The version before is
   written first; if it cannot be kept, nothing is changed. This holds for programs on the MCP
   server too, and the record carries the name of the program. Changes that follow each other share
   one record. Once the user has drawn in between, a new one begins with what he drew.

## Consequences

- The Assistant cannot move a box or change a colour or a shape. It says so when it is asked.
- A new box is put on free ground near the one that is named. Arrows keep the side they were
  attached to, so one can look bent after a change.
- draw.io cannot be turned back into Mermaid. Only *Undo* in the note brings the text back.
- The view of a change is drawn by Drey itself from the list of boxes and arrows. It shows where and
  what, not every colour and shape of draw.io.
- A new version of draw.io can change how it converts Mermaid. The trial over the built app has to
  be run then.
- The picture shows the page that was changed. In a file with several pages that can be another
  page than before.
- If the picture cannot be drawn, the change is saved all the same and the file keeps its old
  picture until the drawing is opened. The model is told.
