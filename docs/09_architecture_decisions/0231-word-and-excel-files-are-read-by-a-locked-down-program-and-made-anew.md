# 0231. Word and Excel files are read by a locked-down program and made anew by Drey's own code

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-31 |
| **Decided by** | Owner: Pia reads and makes Word and Excel files, and changes none in place; how it is built was worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Contracts, offers and cost tables are Word and Excel files, and the owner wants to ask Pia
about them and get new ones from her, without going to another chat tool. To him such a file
still opens in its own program ([ADR-0066](0066-office-documents-open-in-their-own-program.md));
this decision is about what a model reads and writes.

Both formats are a ZIP archive of XML files. Files come from others: an archive can unpack into
gigabytes, XML can name other files to load, and a formula can fetch an address when Excel
calculates it.

## Decision drivers

**Must**

- A hostile file does not reach the user's files, and does not stop Drey.
- The rules for reading and writing decide first ([ADR-0141](0141-one-read-point.md)).
- No file of the owner's loses its formatting or is replaced.

**Weighed**, most important first

- Comments, changes that are not accepted, and formulas are told as what they are.
- Little is added that has to be shipped and kept up to date.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Own code:** a small reader and writer on the zlib of Node | B | **Libraries:** one package for Word, one for Excel, one for writing | C | **The installed Office:** started without a window |
|---|:-:|---|:-:|---|:-:|---|
| Told as what it is | **★ 5** | Written for a model to read | 3 | Made for web pages or raw data; comments and changes are mostly dropped | 4 | All of it is there, behind an interface for scripts |
| Little added | **★ 3** | About 3,000 lines of our own, no package to update | 2 | Three packages with their own dependencies | 1 | Needs Office, starts it and runs what is in the file |
| **Total** | **★ 8** | | 5 | | 5 | |

## Decision

Recommended: A.

1. A program of its own reads each file, under the same limits as the one for PDFs
   ([ADR-0180](0180-a-pdf-is-read-by-a-locked-down-program.md)): its own folder, no other
   program, no thread, 30 seconds, 1 GB, 50 MB for the file. In addition, all parts of one file
   together unpack to 200 MB at most.
2. A document type in the XML is refused, so no entity is ever resolved. A name in the archive
   only looks up another part of it and is never used as a path. Macros are not read.
3. Word becomes Markdown. A comment, an insertion and a deletion stand where they belong, in
   brackets that name what it is and of whom; text of the document that looks like such a
   bracket gets a sign in front. Excel becomes rows with each value as shown and its formula,
   and an answer that is cut says where it goes on.
4. A new file is written by the main process, from Markdown or from rows. It has no source file
   of the same format, so nothing hostile is read for it. It goes through the write path of the
   vault tools and never takes the place of a file.
5. A formula that fetches an address, starts a program or names another file is refused, because
   text from others could make the model write one that sends a cell away.
6. An existing Word or Excel file is not changed.

## Consequences

- What Drey has no word for is not told: fonts, colours, the place of a picture, charts,
  pivot tables, macros. An answer names charts, pictures and comments of a sheet as not shown.
- Values are shown with a decimal point and without separators between thousands, whatever the
  file's country is.
- The results of formulas in a new file are missing until Excel opens and saves it.
- Functions that fill several cells, such as `FILTER`, cannot be written.
- `.doc`, `.xls` and `.xlsb` are not read. The answer says to save them anew.
- Drey Service and Crew have neither the reader nor the writer.
