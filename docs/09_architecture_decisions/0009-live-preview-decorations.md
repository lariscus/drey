# 0009. Notes are formatted inside the editor, as decorations over the Markdown source

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-07 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey keeps notes as Markdown files and edits them with CodeMirror, an editor
library. Until this decision the everyday view was a read-only page rendered
from the Markdown. It showed tables, footnotes and highlighted code, but
every edit meant leaving the page for the source text. The owner found this
unacceptable in daily use. The cursor should sit in the formatted text, with
Markdown marks shown only around the cursor.

This had been rejected once, because a prototype stalled on highlighted code
and on tables. Both turned out to have narrow solutions. Code needs no
replacement at all: the editor can parse the language of a code block and
color the text where it is. Only tables need a block that replaces their
source lines.

## Decision drivers

**Weighed.** No order of importance was recorded.

- Editing happens in the formatted text.
- Tables, footnotes and code are shown completely.

## Options considered

The scores were added later from the recorded arguments. 5 meets the driver
fully, 1 hardly.

| Driver \ Option | A | **Rendered page:** A read-only page made by a Markdown library, next to the source view | B | **Live Preview:** The editor itself hides and replaces Markdown marks |
|---|:-:|---|:-:|---|
| Editing in the formatted text | 1 | Every edit leaves the page | **★ 5** | The cursor sits in the formatted text |
| Complete rendering | **★ 5** | The library renders everything | 3 | Code is simple, tables need their own block |
| **Total** | 6 | | **★ 8** | |

## Decision

Notes are formatted inside the editor. This mode is called Live Preview. It
draws decorations, which change how the text looks without changing it, over
the Markdown source. It meets the first driver, which was the complaint, and
the cost for tables stays limited to tables and other blocks.

- Formatting never changes the text of the file. The source is what is saved.
- One editor view has three modes: Live Preview (the default), Source (the
  plain text) and View (formatted and read-only). A switch keeps undo history
  and selection.
- In Live Preview, the Markdown marks reappear where the selection touches
  them.
- What cannot be shown by hiding marks, such as tables, images and diagrams,
  is drawn as a block in place of its source. The source comes back when the
  cursor enters the block. Table cells can also be edited in the drawn table.
- The cursor must be able to step over or into every such block. A block it
  cannot handle breaks cursor movement with the arrow keys.
- HTML in a note reaches the page only after it is sanitized, which means that
  scripts and unknown elements are removed. A note can come from elsewhere,
  and the window can call into the application.
- The note editor, the Markdown views that plugins show and the notes in the
  web client Mission Control build on the same Markdown engine. The text field
  of a chat does not: it is plain text.
- The frontmatter, the block of metadata at the top of a note, is folded
  behind a label in Live Preview and View. Source shows it as text.

## Consequences

- Editing is direct. No separate page is needed to read a note.
- Every new kind of formatting has to be built as an editor extension.
- Where a mark reappears, the line shifts, because the mark takes room.
- The drawn blocks are computed over the whole note after each change or
  cursor move. In a very large note, blocks far down can appear a moment
  later.
- HTML inside a paragraph stays visible as text. Only HTML blocks are drawn.
