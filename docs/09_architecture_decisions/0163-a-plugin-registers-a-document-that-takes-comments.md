# 0163. A plugin registers a document that takes comments, and keeps them itself

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-25 |
| **Decided by** | Owner; the shape of the interface was worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

A note takes comments: they lie in a file beside it
([ADR-0113](0113-comments-and-suggestions-as-mrsf-sidecars.md)), stand on cards
beside the text, and four tools let the Assistant and programs on the MCP server
read and write them.

A plugin draws documents that are no notes: a plan, a report, a page put together
from several sources. The owner wants to comment on those at the passage too, with
the same cards, and any program he connects should be able to read and answer there.

Such a document differs from a note in three ways. It may have no file. What the
user writes there may be a draft until he sends it. And what sending means is the
plugin's affair: it may ask somebody for a new version, or confirm something.

Words used here: a *program* is a caller of the comment tools, on the MCP server or
in a conversation. The *read point* is the one place that decides what a program may
read ([ADR-0141](0141-one-read-point.md)).

## Decision drivers

**Must**

- A program never sees what the user has not sent.
- A program cannot confirm, accept or send back anything.
- Private and denied folders stay closed, through the one read point.
- The comments of notes stay as they are, in file and behaviour.

**Weighed**

- A program learns one set of tools.
- The user meets one kind of card.
- A plugin needs little code for it.
- The core learns nothing of what a plugin's document is for.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A registered document:** the plugin keeps the comments, the core shows them and lets programs in | B | **A comment file for each document:** the plugin writes its document as a note | C | **Tools of each plugin** for its own documents | D | **A store in the core** for the comments of all documents |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| One set of tools | **★ 5** | The four tools take a second kind of name | **★ 5** | The same tools | 1 | A set for each plugin | **★ 5** | The four tools |
| One kind of card | **★ 5** | The cards take any list | **★ 5** | The cards of notes | 2 | Each plugin draws its own | **★ 5** | The cards take any list |
| Little code in a plugin | 4 | It keeps a list and answers five calls | 2 | It has to keep a file in step with what it draws | 1 | Tools, rights and cards | **★ 5** | None for keeping |
| The core knows no purpose | **★ 5** | It asks the plugin to keep, nothing more | 2 | A draft in a file is readable for everybody | 4 | The core has no part in it | 2 | It has to know when a comment is sent and what for |
| **Total** | **★ 19** | | 14 | | 8 | | 17 | |

## Decision

A plugin registers the documents that take comments. It keeps the comments; the core
draws the cards and is the only way in for programs.

**In the main process**

1. `ctx.comments.registerDocuments(source)` takes one `CommentDocumentSource` for each
   plugin: list the documents, read one with its texts by headings and its threads,
   and keep a comment, an answer or a resolve. There is no call to send, confirm or
   accept, so no tool can ask for it.
2. A document names the folder it belongs to. The read point judges that folder as it
   judges a note, before the plugin is asked for the document. A document without a folder, or with one outside the open vaults,
   is closed to every program. A closed document and an unknown one get the same
   answer.
3. The core takes out what the user has not sent before a tool sees the document. A
   thread he began and has not sent is left out as a whole.
4. The core writes who a message is from. A program's message carries `by: 'program'`
   and the name of its key, whatever the program says of itself.
5. The four comment tools take the document as `<plugin>://<id>` in place of a path. A
   program resolves only threads it began.
6. Whatever a plugin gives or throws passes one guard. It is checked and copied, it has
   a time limit, and it ends when the caller gives up. The reason goes into the log for
   the user; a program reads a sentence of the core, for the plugin's words may quote
   what is not sent. One plugin that fails does not keep the others from answering.
   While a comment is still being kept after its time, the document takes no other from
   a program, so none is written twice; this ends when the plugin is done or loaded again.

**In the window**

7. `api.ui.createCommentList` shows the threads with the cards of a note, one list for a
   page. A Markdown view, the report of a planned change and one of its pages take part
   with the option `comments`; without it they are drawn as before.
8. The list keeps the open card and the words begun while the plugin draws its page
   anew, and hands the words to the plugin, which may keep them longer.

A note is the first kind of store behind the same tools. Its file and its rules stay as
[ADR-0113](0113-comments-and-suggestions-as-mrsf-sidecars.md) and
[ADR-0124](0124-pia-s-changes-are-tracked-changes.md) have them.

## Consequences

- A program that can comment on a note can comment on such a document without a new
  tool, and learns from `vault_comments` without a path what there is.
- A plugin decides alone what a comment of a program counts for. The core only
  guarantees that it can be told apart.
- A plugin that marks a message as sent too early shows it to programs. The core
  cannot know better.
- A quotation has to stand in the texts the plugin hands over. If they differ from what
  it draws, a program's comment is shown at its heading, as detached.
- Where the same words stand in a part more than once, a thread says which one it is on.
  If that one is gone, the comment is detached and does not move to another. A program
  has to quote enough to name one place, as in a note.
- A program learns that a comment was not taken, but not why.
- A document in a folder that is *Read only* takes comments: they are not written into
  that folder.
- Suggested changes stay with notes. A document of a plugin takes comments only.
- The types are a contract with plugins: a field can be added, one that is removed or
  gets another meaning breaks them.
