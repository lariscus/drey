# 0046. Notes link to each other by name, with wiki links that are resolved when used

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-12 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Notes could only refer to each other with Markdown links, `[label](path)`. The
path must be right, nothing helps to type it, and a renamed note broke the link
without a word. The owner asked for wiki links as the note application Obsidian
has them: type `[[`, pick a note, `Ctrl`-click to jump there. A link to a note
that does not exist yet creates it.

The grammar by which the editor parses Markdown had no element for such links.

## Decision drivers

No order of importance was recorded.

- A link is easy to write and leads to the note that was meant.
- A link can be written before its note exists.
- Following links works like the other navigation of the editor.

## Options considered

Where the feature lives.

| Driver \ Option | A | **Core:** part of the application itself | B | **Plugin:** a part that can be switched off |
|---|:-:|---|:-:|---|
| Why chosen, or why not | – | Chosen: it is navigation, and it keeps no data of its own | – | Not chosen: the tags plugin is one because it owns data, links own none |

No other options were recorded.

## Decision

Notes link to each other with wiki links, `[[Note]]`, and the core reads them.

A link is only text in the note. There are no hidden ids and no stored list of
connections. What a link leads to is worked out from the files that exist at
that moment.

What follows for everybody who builds on it:

- The forms are `[[target]]`, `[[target#heading]]`, `[[target|words]]`,
  `[[target#heading|words]]` and `[[#heading]]` for the same note. Text in code,
  in comments and in the frontmatter (the header block of a note) is no link.
- A target with a `/` is a path from the top of the vault (the folder of
  notes). Any other target is a name. If several notes have it, one in the
  folder of the linking note wins, then the shortest path, then the first in
  the alphabet.
- A note wins over another file of the same name, such as `[[paper.pdf]]`.
  Notes and files that git ignores are found only if nothing else matches.
- One function decides which file a link `[[...]]` names, for the click, the
  completion and the rename alike.
- A link stays in its own vault. The owner can let the links of a vault also
  look in the other vaults of the open workspace
  ([ADR-0051](0051-multi-vault-registry.md)). This is off by default. A tab
  that belongs to no vault looks in all of them, the active one first.
- A click on a link to a missing note creates it in the vault of the linking
  note. If a place that may hold the note cannot be read, Drey asks first. It
  never creates a file that is not a note, and a tab without a vault creates
  nothing.
- A plugin can claim a name that no file has, as Crew does for ticket ids. A
  file of that name always wins.
- `![[file]]` shows a picture or a PDF in the note. Such a file is looked for
  in the folder of the note, at the top of the vault and, for a bare name, in
  the `attachments` folders of both. A note is never shown inside another note.
- A rename in Drey keeps links whole
  ([ADR-0059](0059-link-integrity-on-rename.md)).

## Consequences

- Any other program can read the links, and everything Drey knows about them
  can be worked out again from the files.
- A new note can change where an old link leads, if it has the same name. The
  editor does not mark such a choice inside one vault.
- A wiki link cannot name a vault. When two other vaults hold a match, the
  first one is opened, and the link is marked as ambiguous. A tab without a
  vault shows no such mark.
- Completion offers notes only. A heading is typed by hand, and a renamed
  heading leaves its links opening the note at the top.
