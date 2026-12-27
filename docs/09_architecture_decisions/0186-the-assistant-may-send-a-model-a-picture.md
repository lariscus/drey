# 0186. The Assistant may send a model a picture, drawn anew by a window of its own

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner: the Assistant looks at pictures and scans, as drawn in the approved pictures; where a picture is made was worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

An invoice is often a photo, and a scan is a PDF without text. The Assistant could send only
a picture that the user attached himself, and sent the file as it was: with the place and the
camera a photo names, at its full size, and also to a model that sees nothing. Such a model
answers all the same, and makes it up.

When the model itself may ask for a picture, it decides which file leaves the computer. A
picture also comes from others as often as a PDF does, and a file can be made to attack the
program that opens it.

## Decision drivers

**Must**

- The rules for reading decide before a file is opened
  ([ADR-0141](0141-one-read-point.md)), and a picture from others counts as text from others
  ([ADR-0152](0152-a-change-is-asked-after-text-from-others.md)).
- What went out can be seen, and it is exactly that picture.
- Nothing is sent to a model that does not see.

**Weighed**, most important first

- As little as possible is left to a hostile file.
- One way for every kind of picture, scanned pages too.
- Drey stays small.

## Options considered

Where a picture is decoded and drawn anew. 5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Window:** a hidden, sandboxed window without network, for each file | B | **Main process:** the picture functions of Electron | C | **Program:** a library in a locked-down process, as for the text of a PDF |
|---|:-:|---|:-:|---|:-:|---|
| Little is left | **★ 5** | The sandbox of the browser engine; the window sees one file and reaches no address | 1 | The decoder runs beside files and keys | 4 | Its own folder only; the network stays open |
| One way | **★ 5** | Every format Drey shows, turned pictures, and the pages of a PDF | 2 | No WebP, no pages of a PDF | 3 | A library for each format |
| Small | **★ 5** | The engine is there; a page of a few KB, and for PDFs 3.4 MB of PDF.js with its character tables | **★ 5** | Nothing new | 1 | Native libraries for three systems |
| **Total** | **★ 15** | | 8 | | 8 | |

## Decision

Recommended: A.

1. A model looks with the tool `vault_look`. It is offered only in a call whose caller takes
   pictures, which is the Assistant. Programs on the MCP server and the workers of Crew do not
   get it. The rules are those of `vault_read`, and they decide before anything else.
2. `PictureDesk` opens the window for one file, takes a JPEG of at most 1568 points on the long
   side out of it, and closes it. The file itself never goes out, so neither place nor camera
   does. The pages of a PDF are drawn there too, at most four in one look. What the user
   attached takes the same way, and so does *Recognize text*. A file that would unpack to more
   than 64 million points is not opened. A page that cannot be drawn whole is a failure, never
   a picture with an empty place.
3. Whether a model sees is found out before the first picture: it gets a picture of four digits
   and nothing of the user's, and a second one if it reads the first wrong. Only a model that
   reads them right is sent pictures.
4. The picture goes out with the later rounds of the same answer and with no later question,
   four in a round and 16 in an answer.
   Under the step the window shows it. Drey keeps no copy: when it is not in memory any more, it is made
   again from the file, and shown only if it is the very same.

## Consequences

- An endpoint that refuses the picture is asked again after the next start, and a model that
  read the digits wrong twice after a week, because endpoints change. A model on this computer
  is asked after each start: another one may stand there under its name.
- The window blocks requests, and a proxy that does not exist stops what goes around that
  check, such as WebRTC.
- A large scan is read by *Recognize text* at 1568 points as well; very small print can be lost.
- A step whose file was changed or removed shows no picture any more. The words of the step
  stay.
- What a model reads off a picture can be wrong. The tool tells it to say so.
- A picture costs about 2,500 tokens in each later round of that answer.
- The window is a second place, beside the PDF program, that opens files from others.
