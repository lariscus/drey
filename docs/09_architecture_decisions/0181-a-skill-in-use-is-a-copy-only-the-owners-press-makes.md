# 0181. A skill in use is a copy that only the owner's press makes

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-27 |
| **Decided by** | Owner, on six pictures and the ten decisions beside them; the limits and the kept data were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

A *skill* is a text of the user's that says once how he wants a kind of request answered. The
model may take one by itself when a request fits. So what stands in a skill steers later
answers, also in chats where the user does not think of it.

The text is an ordinary Markdown file in the prompts folder, made and improved in a chat. The
model writes it, and so can the user, a program over MCP and a sync service. A chat that wrote
it may have read a web page, and a page can hold orders for a model
([ADR-0152](0152-a-change-is-asked-after-text-from-others.md)). A file like that must not
steer answers only because it is there.

## Decision drivers

**Must**

- Nothing steers later answers unless the user looked at it and said so.
- The text stays a note: Markdown in his folder, with comments and Undo.
- Name, line and text of a skill in a closed folder reach no model that may not read there
  ([ADR-0141](0141-one-read-point.md)).

**Weighed**, most important first

- What counts stays the same until he decides otherwise, whoever changes the file.
- He can improve a skill for as long as he likes while the old one goes on working.
- Little to understand and little to keep.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A copy:** his press copies the text into Drey's own data, and the model gets the copy | B | **A mark in the file:** `in-use: true` in the frontmatter | C | **A checksum:** Drey keeps the checksum of the text he pressed on, and the file counts while it matches |
|---|:-:|---|:-:|---|:-:|---|
| What counts stays the same | **★ 5** | Nobody but the press changes the copy | 1 | Whoever writes the file writes the mark | 4 | A changed file does not count any more |
| Old one works while the new is made | **★ 5** | The copy is not the file | 2 | The half-finished text is in use | 1 | The first change switches the skill off |
| Little to keep | 3 | A copy of each text, per computer | **★ 5** | Nothing | 4 | A checksum per file, per computer |
| **Total** | **★ 13** | | 8 | | 9 | |

## Decision

Recommended: A. The file is always the draft. In use is a copy of its text that the button
*Use this version* makes.

*What counts stays the same* decided against B, the second driver against C.

1. A skill is `<prompts folder>/<name>/SKILL.md` with `name:` and `description:` in its
   frontmatter. A prompt file of the older form is in the same list and can be put into use too.
2. The copies stand in Drey's own data on this computer, in no vault. So a skill that comes by
   sync needs one press on each further computer.
3. The press is a call of the window alone. No tool, no program over MCP and no member of the
   plugin interface makes, changes or removes a copy.
4. The press hands over the text he looked at when he pressed. If the file says something else,
   nothing is put into use and he sees the new text. A view that hides a part of the text, such
   as a comment or where a link goes, changes to the source first, and he presses there. Signs no
   view shows are not given to a model.
5. A copy counts only while its file is there and its folder can be reached. A file that comes
   back counts again with the same text only.
6. Whether a reader may have a skill is judged at each reading by the one read point, for the
   place of the file. Reading a *Private* one makes the chat private. The skills of the earlier
   answers are judged again for each message: once one lies in a *Private* folder, a model that
   may not read there gets no message of that chat, and of a closed one neither text nor name is
   sent again.
7. With a message go the name and one line of each skill in use: 200 characters a line, 2,400
   in all. The model reads a text with one tool, three texts at most for one answer. Behind `/`
   the user puts a skill on the message, and its text goes along for certain. A text longer than
   one tool result holds, 20,000 characters, is not put into use.
8. A skill gives no right. The code that runs the tools never reads one; `allowed-tools` and
   scripts beside the file have no effect.
9. The line above the text says when text from others went into a draft, before he presses.
   A version keeps those sources, also through later presses, and reading it counts as reading
   text from others.

## Consequences

- Whether the model takes the right skill rests on its line. It can miss one or take a wrong
  one; `/` is the certain way.
- A program that runs under the user's account can change Drey's data, and with it a copy, as
  it can everything else of his.
- What comes into the file from outside past Drey is not recognised as text from others. The
  comparison with the version in use shows it.
- With many skills some do not go along any more. The list in Settings names them.
- The plugin interface grows by `ctx.skills` and `api.skills.list` (SDK 1.250). They read, and
  put nothing into use.
