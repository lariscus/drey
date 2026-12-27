# 0180. The text of a PDF is read by a locked-down program of its own

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner: the Assistant reads PDFs, with PDF.js; where it runs and its limits were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Papers and booking confirmations are PDFs, and a model of Drey needs their text. PDFs come
from others, by mail or from the web, and the format is large: fonts, compressed streams and
scripts have been used for attacks again and again, and a small file can unpack into
gigabytes. The main process holds the files, the keys and the connections, so a file that
takes it over or fills its memory takes everything.

*Hostile* here means a file made to break the program that reads it.

## Decision drivers

**Must**

- A hostile file does not reach the user's files, and does not stop Drey.
- The rules for reading decide before a file is opened
  ([ADR-0141](0141-one-read-point.md)).

**Weighed**, most important first

- As little as possible is left to a hostile file.
- Text is right: umlauts, ligatures, two columns.
- Drey stays small, and every reader uses one way.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Program:** PDF.js in a process of its own, with Node's permission model | B | **Worker:** PDF.js in a thread of the main process | C | **Window:** a hidden, sandboxed window of Chromium with PDF.js |
|---|:-:|---|:-:|---|:-:|---|
| Little is left | 4 | Only its own folder, no other program, no thread, a limit on time and memory; the network stays open | 1 | A thread shares files, keys and memory limits with Drey | **★ 5** | The sandbox of the browser engine |
| Right text | **★ 5** | PDF.js | **★ 5** | PDF.js | **★ 5** | PDF.js |
| Small, one way | **★ 4** | One file of 1.8 MB, half a second for a start | **★ 4** | The same file, quicker | 2 | A window for each file, hard to end and to test |
| **Total** | **★ 13** | | 10 | | 12 | |

## Decision

Recommended: A.

*Little is left* decided against B, *small, one way* against C.

1. PDF.js is bundled into one file when Drey is built. The package is a tool of the build, and
   its optional drawing library is neither used nor shipped.
2. `PdfProcess` starts the program for each file, hands it the bytes and gets lines of text.
   It may read its own folder, and may not write, start programs or threads, or make code from
   text. PDF.js runs on the only thread, because the right to start one would let a thread run
   that is bound by none of this. The program loads no fonts and no pictures and runs no script
   of the file.
3. Drey ends the program after 30 seconds, or when the turn is stopped. V8 ends it when its heap
   reaches 512 MB. What a file unpacks to lies in buffers outside that heap, so the program asks
   for its own size before each large buffer and after every 8 MB of small ones, and ends itself
   at 1 GB. At most two run at once, and a file over 50 MB is not opened.
4. The vault tools, the attached files and `web_fetch` use this one reader. The text is
   treated like the text of a note, and as text from others where the folder or the address
   makes it so.

## Consequences

- The permission model of Node does not close the network in the version Drey uses. The program
  never asks for an address, but a fault in PDF.js that runs foreign code could. It would find
  that one PDF and nothing else to send. It could also ask addresses on the computer and in its
  network, with no key and no name of the user.
- The size is watched by the program itself. Foreign code could switch that off and take memory
  until the 30 seconds are over.
- A scan has no text. Reading it needs a model that sees pictures, and that is another step.
- PDFs in Chinese, Japanese or Korean without their own character tables may come out empty or
  wrong, because the tables of PDF.js are not shipped. The program notices a missing table, and
  the answer says so.
- Drey Service and Crew have no such reader yet.
