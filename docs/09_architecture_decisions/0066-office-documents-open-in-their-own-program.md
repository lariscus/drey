# 0066. Office documents are not shown in Drey, they open in their own program

| **Status** | Accepted |
|---|---|
| **Date** | 2026-10-11 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The owner asked for Office documents (Word, Excel, PowerPoint, Loop) to be
shown inside Drey. PDF files already were, because the browser engine of the
window draws PDF itself. It draws none of the Office formats.

A document dropped into a note was copied into the `attachments/` folder beside
the note and linked. A click on the link or on the file then opened it as text:
unreadable characters, and saving would have written them back over the file.

## Decision drivers

**Weighed.** No order of importance was recorded.

- The document is shown faithfully and can be edited.
- Little is added that has to be shipped, installed or signed in to.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

| Driver \ Option | A | **Renderers in a plugin:** JavaScript libraries draw the document | B | **Convert to PDF:** an installed Office or LibreOffice converts, the PDF viewer shows | C | **Office for the web:** the online editor in a frame | D | **Own program:** the program the operating system associates with the file |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| Faithful and editable | 1 | Read only, a plain grid for Excel, no usable one for PowerPoint | 3 | Best look, but only a view | – | not recorded | **★ 5** | The real program |
| Little added | 3 | Nothing to install, but several MB | 1 | Needs that program, takes seconds, needs a cache | 1 | A cloud call, a sign-in, files on OneDrive or SharePoint | **★ 5** | Already installed where such files exist |
| **Total** | 4 | | 4 | | 1 | | **★ 10** | |

The missing score of C cannot lift it above D.

## Decision

Drey does not render Office documents. It opens them in the program that the
operating system associates with them.

The real program edits as well as shows, and it is already installed where such
files exist.

- **Only listed types.** Word, Excel and PowerPoint in their old, new, macro and
  template forms, the OpenDocument formats, RTF, Visio, Project, Publisher,
  OneNote, Loop, and the mail files `.msg` and `.eml`. It is a fixed list and
  not "everything that is not text", because a link in a note may come from a
  synced vault or a model and must never start a program, a script or a
  shortcut.
- **A listed file of a vault opens outside and never as a tab,** however it is
  opened. A plugin that claims the ending is asked first. The main process
  checks the list and the place of the file again before it hands the file over.
- **A note may link a document where it lies,** with a `file:` address. Drey
  opens it only if it is on the list, exists and the address names no other
  computer, so that a note cannot make Drey contact a server. No other
  `file:` link is followed.
- **Two ways to drop** a document onto a note of a vault. A plain drop copies it
  into `attachments/` and links the copy. With the Alt key, nothing is copied
  and the link points to the original. A file of a vault dragged from the file
  list is linked where it is.
- **This lives in the core, not in a plugin.** There is no kind of tab to add,
  the drop, the link click and the hand-over are core work, and a plugin would
  have needed a new way to hand any file to the operating system.

## Consequences

- An Office file in a vault behaves as in the file manager: a click starts its
  program.
- Drey shows nothing of its content and does not search it. The Assistant's tool
  for reading files refuses the common Office types.
- Loop works only where the operating system has a program for it.
- A `file:` link holds on one machine only. It breaks when the file moves, and
  renaming in Drey does not update it
  ([ADR-0059](0059-link-integrity-on-rename.md)). So copying stays the default.
- A document cannot be embedded in a note; it is always a plain link.
- The list is code, not a setting. Other binary files are not covered by this
  decision.
- Showing such documents stays possible later as a plugin that claims their
  endings.
