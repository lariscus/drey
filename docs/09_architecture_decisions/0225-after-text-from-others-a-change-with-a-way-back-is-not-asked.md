# 0225. After text from others, a change of a note that can be taken back is not asked

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-31 |
| **Decided by** | Owner: a note is changed without a question also after a web page was read, and he accepts that a page may talk Pia into a wrong edit. What stays a question was worked out on that |
| **Supersedes** | none. It narrows [ADR-0152](0152-a-change-is-asked-after-text-from-others.md) and point 4 of [ADR-0174](0174-a-requested-change-is-written-at-once.md) for the change of a note that is there |
| **Superseded by** | none |

## Context

After a chat has read a web page, a mail folder or the answer of a tool server, every change of the vault is asked ([ADR-0152](0152-a-change-is-asked-after-text-from-others.md)). A page can hold orders, and a model cannot tell them from the owner's.

Planning a journey reads pages all the time and writes what they say into one plan. Each of these changes stands in a dialog. Who answers the same dialog twenty times no longer reads it, so the question protects least where it comes most often.

A change the owner asks for is written at once and keeps the text before as a step ([ADR-0174](0174-a-requested-change-is-written-at-once.md)). The chat names the note, the note shows old and new, and Undo gives the text back, whether or not the note was open.

## Decision drivers

**Must**

- What a page writes does not act as an order later, in another chat or another program.
- Nothing is lost that cannot be brought back.
- The rules for *Private* and for *Read only* do not change.

**Weighed**, most important first

- Planning from web pages goes without a row of dialogs.
- A wrong edit is seen.
- Little that is new to explain.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Every change is asked** | B | **A yes for the rest of the chat** | C | **A change with a way back is not asked** |
|---|:-:|---|:-:|---|:-:|---|
| Without a row of dialogs | 1 | One for each change | 4 | One for each chat | **★ 5** | None for a note that is there |
| A wrong edit is seen | **★ 4** | Before it is made, if he still reads the dialog | 3 | After it, in the chat and the note | 3 | After it, in the chat and the note |
| Little that is new | **★ 5** | The rule as it is | 2 | A state of the chat he has to remember | 4 | The table of levels holds, with a short list beside it |
| **Total** | 10 | | 9 | | **★ 12** | |

B also fails the first must: the yes would hold for what a later page asks for.

## Decision

Option C.

1. **A change of a note that is there follows the level for *Notes* alone** when a request in a chat makes it and the text before is kept. A drawing counts too, for its change record keeps the version before.
2. **Asked as before, whatever the level:** a new file, a move, a deletion, and a comment.
3. **Asked too: a file that acts later.** These are `AGENTS.md`, `CLAUDE.md`, `CLAUDE.local.md` and `SKILL.md`, everything in the folders of templates and prompts, and everything under a name that begins with a dot. The place counts, and where a link leads. One list says it, for this rule and for the places a report can be filed at.
4. **Asked too: a write without a way back**, such as a text file that is no note.
5. **A note the same request made gets a step** once text from others was read. He agreed to the text it was made with, and Undo leads back to that.
6. **A report he adds to a note from its card is such a change.** His press names the note.
7. **The question stays** for programs on the MCP server, for tools of plugins that build or change something, and for a page in a tab.

## Consequences

- A page can talk Pia into a wrong edit of any note she may change. It stands there until he sees the line in the chat or the mark in the note, and he takes it back with Undo.
- The steps of a note go after 30 days at most ([ADR-0174](0174-a-requested-change-is-written-at-once.md)). A wrong edit found later comes back only from the versions of the file.
- A note changed this way carries no mark. A later chat reads the words of the page as his own. That was so before, but with his yes.
- A project file that some program reads as an order under another name is not on the list and is changed without a question.
