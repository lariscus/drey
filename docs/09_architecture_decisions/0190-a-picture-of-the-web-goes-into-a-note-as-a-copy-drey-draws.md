# 0190. A picture of the web goes into a note as a copy Drey draws, by the owner's press

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner: the Assistant may put a picture of a page into a note, as drawn in the approved picture; that the copy is drawn anew was worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

You ask for the photo of a page under a heading of your plan. A model could write the address
of the picture into the note. Then each time you open the note, a foreign server is asked, and
learns when; the address itself could carry words of your notes to it. A copy in the vault has
neither fault, but it is a file from others, chosen by a model that may have read an
instruction on that page. And a picture has an author, whose name a model can make up.

## Decision drivers

**Must**

- Nothing gets into a note without your press, and you see all of it before.
- Opening a note asks no server because of something the Assistant wrote.
- The rules for pages hold for pictures ([ADR-0152](0152-a-change-is-asked-after-text-from-others.md),
  [ADR-0183](0183-the-assistant-reads-the-owners-own-web-tabs.md)).

**Weighed**, most important first

- As little as possible is left to a hostile file.
- The picture is as good as on the page.
- Drey stays small.

## Options considered

What comes into the vault. 5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Drawn anew:** what the window of [ADR-0186](0186-the-assistant-may-send-a-model-a-picture.md) draws from the file | B | **Original:** the file of the site, as when you paste a picture |
|---|:-:|---|:-:|---|
| Little is left to the file | **★ 5** | Only colours come through; what else the file holds stays outside | 2 | The file lies in the vault, and each program that opens it meets it |
| As good as on the page | 4 | At most 2,560 points; a JPEG is packed a second time, a GIF stands still | **★ 5** | The same bytes |
| Small | **★ 5** | The window is there | **★ 5** | Nothing new |
| **Total** | **★ 14** | | 12 | |

## Decision

Recommended: A.

1. `web_picture` lists the pictures of a page or fetches one. The picture must stand on a page
   that this conversation opened with `web_fetch`; which pages those are, Drey keeps in memory.
   Blocked sites, the private network, redirects and the question after one of your own tabs
   was read are those of `web_fetch`. A picture is text from others.
2. `vault_insert_picture` offers a fetched picture for a note. A card shows the very picture
   and all that is written with it, and waits. *Insert* is the only question: it stands also
   for the one after text from others, but not for the one after a *Private* folder.
3. What is stored is drawn by `PictureDesk`, at most 2,560 points long: a PNG where the file
   was a PNG or a GIF of moderate size, else a JPEG. It lies in `attachments` beside the note.
4. Drey writes the page and the date under the picture. An author and a licence are taken
   over only when these very words stand on the page. The caption is words: no address, no
   call of the Assistant and no tag comes out of it.
5. For every text the Assistant writes into a note, a template or a suggestion, Drey asks what
   the note would load before and after, by the grammar and in the pieces Live Preview draws in.
   A picture that is new becomes a plain link, and the same is asked again; what still loads is
   refused. So is a Mermaid diagram that would load something new. What your note loads
   already stays. A suggestion you accept is asked once more, for you may take only a part.

## Consequences

- Drey cannot say whether you may use a picture. It says what the page says.
- That the words stand on the page does not prove that they belong to this picture.
- An SVG or AVIF picture cannot be inserted.
- After a restart the page has to be opened again before a picture of it can be fetched.
- Undo takes the picture out of the note; its file stays in `attachments`.
- Your own notes with images and diagrams of the web still ask their servers when you open them.
- *Export as PDF* loads the images of the web a note has.
- A Mermaid diagram is judged by its source, for it is drawn in the editor's page and loads
  while it is drawn. A label with the tag of a picture of the web is refused although it is meant
  as text.
