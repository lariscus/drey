# 0070. Notes are read in one extended Markdown dialect, in the editor and in the PDF

| **Status** | Accepted |
|---|---|
| **Date** | 2026-10-12 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The editor read standard Markdown with the tables, strikethrough, task lists
and automatic links of GitHub. Everything beyond stayed raw text: highlight,
math, footnotes, callouts (quoted blocks marked as a note or a warning) and
emoji names such as `:smile:`. A vault (a folder of notes) written with GitHub,
Obsidian or Pandoc brings all of these along.

Markdown is rendered twice in Drey. The editing surface, which the views are
built on ([ADR-0009](0009-live-preview-decorations.md)), has one parser. Table
cells, HTML blocks and the PDF export use a second library. Both must agree.

## Decision drivers

No order of importance was recorded.

- A note written elsewhere looks as its author expects.
- The same text means the same in every rendering.
- Plain text stays plain: a time such as `00:03:48` is no emoji.
- A note without math costs nothing for math.

## Options considered

Which emoji names count.

| Driver \ Option | A | **A fixed table** of names as GitHub has them | B | **Any name** between colons, as the parser library does |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: times stay plain text | – | Not chosen: `00:03:48` showed as an emoji |

How coloured text is written.

| Driver \ Option | A | **Pandoc span:** `[text]{.red}`, a fixed set of colours | B | **HTML:** `<span style>` | C | **Free colour:** any colour code in the span |
|---|:-:|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: the most widespread form, follows the theme | – | Not chosen: not Markdown, and the filter for unsafe HTML drops styles | – | Not chosen after a trial: the set follows the theme and keeps notes consistent |

No other options were recorded.

## Decision

Drey reads one dialect, and it is meant to be the same in the editor, in table
cells, in HTML blocks and in the PDF export.

It is GitHub's Markdown plus:

- `==highlight==`, `~sub~` and `^sup^`
- math between `$` or `$$`
- footnotes
- the five callout kinds of GitHub, with Obsidian's further names. The editor
  draws these names apart, the PDF folds them onto the five kinds.
- emoji names from the fixed table
- coloured text as `[text]{.red}`, in seven named colours

What follows for everybody who builds on it:

- A new construct is added to both parsers, or it is not part of the dialect.
- A single `$` before a space opens no formula, and one after a space closes
  none, so that amounts of money stay text.
- Footnotes are numbered automatically.
- A wiki link to a note stays plain text in the PDF.
- A callout marked `-` or `+`, as in Obsidian, folds on a click of its title in
  the editor and the reading view. In the PDF it is open.
- Math is typeset in the editor and the PDF. In the editor, table cells and
  HTML blocks show its source, and footnote marks stay text there. In the PDF,
  table cells are typeset like the rest. The editor loads the library for math
  with the first formula.
- A formula with an error keeps its source reachable.
- The chat answers of a model have a smaller renderer of their own, because that
  text is not trusted. It does not render the whole dialect.

## Consequences

- Notes from GitHub, Obsidian and Pandoc render largely as written.
- A file Drey writes stays readable in other programs.
- Drey needs a library for math and one for footnotes in the second parser.
  The emoji table is part of what is loaded at start.
- Spell checking has to skip math, footnote marks, callout marks and emoji
  names.
- Not part of the dialect: definition lists, which GitHub does not show. A click
  on a footnote number in the editor does not jump to its text.
