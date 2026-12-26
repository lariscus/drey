# UI: editing, the readable column, code and embeds

Read [`ui.md`](ui.md) first.

## Modes

- **Live Preview** is in-place (ADR-0009): syntax marks show only around the selection; table and image widgets show Markdown while selected. A table-only note stays editable (arrows step out).
- **Source** is plain: one mono face, no decoration or hidden marker, structure by `--syn-*` colour only. Anything decorating the surface honours `cm-source` / the `plainSource` facet.
- **View** never reacts to selection; anything revealing under the caret stays rendered under `cm-view`. Undo/redo work there for app controls but not in help or a file open read-only (the surface carries its read-only reason). The reading view can hold the focus, so key bindings reach it: a new command that changes the document checks `state.readOnly`.

## Layout of text

- **One body line height:** content size x 1.6, empty or not; inline elements set `line-height: 1`. A hover only overlays (in `document.body`, flipped when needed), never moves or clips; late controls have their place reserved.
- **Readable column:** 37.5em centred (Live Preview, Source, ticket and plugin documents); transcript 80 characters; code tabs uncapped. The comments lane docks at its right edge and moves it only as far as needed. Setting *Readable line length*.
- **Text setting "Washi & Sumi":** one left edge for headings, text, lists, tables, quotes and code (`--lp-edge`); list markers on the edge, text 24 px in per level; 14 px between blocks, 32 above and 8 below a section head, 4 between items; inline code is a wash of body ink (`wash()`); tables horizontal lines only; links underlined. Chat follows it, headings one step smaller (`live-preview/`, `transcript-chat.css`).
- **Line numbers** (`Ctrl+G`): one switch with two stored states; source files default on, Markdown off (`lineNumbersFor(path)`).
- **A row that does not fit scrolls** (`<app-scroll-strip>`, `src/app/scroll-strip/`); tabs never under 96 px, cut names end `…` with a tooltip.
- **Clamped text** folds only when at least five lines would hide: fade, then one row with chevron and count; open, the way back is an icon at the section heading (sticky), nothing below the text. All through `shared/cards/fold-toggle.ts`; labels are catalog keys.
- **Embeds:** shown source (`</>` button or caret) sits in a bordered container; an image keeps its picture under the raw line. `</>` = source, magnifier = zoom.

- **Changes of a note** (`libs/markdown-surface/src/changes/`, `ChangesViewService`): *Result* only has bars in the left margin; *Changes* draws old and new in place, words in the line, else the old block above the new one, in tables per cell, row and column. The places come from `shared/change-blocks/`, never from a model. Text of before is always a widget with `data-change-old`: table lookups and copies pass over it. Marks beside the text lie over the scroller; switching keeps the block at the window's top (`showChanges`).

## Code colours

Code is the one colourful exception: `--code-*` tokens in two sets (Vivid default, Muted) for Dark, Light and Washi, 4.5:1 on editor and code block. All highlight paths use `codePaletteRules` (`libs/markdown-surface/src/editor-theme.ts`); nothing but code reads `--code-*` (`test-support/look/code-readers.spec.ts`). Mission Control has Vivid only.

## A ticket in View

- View of a ticket with a plan is a dashboard (plan card, question card, folded decisions and out-of-scope), one text size, no frames; Live Preview and Source decorate nothing. View never paraphrases stored text.
- *Where:* files and *How to try it:* steps: a path row opens the file in a Drey tab (read-only for code; refused kinds get one sentence), a command is a card with icon-only Copy / Run / Stop and output below, a denied command only Copy with the reason as `title`.
