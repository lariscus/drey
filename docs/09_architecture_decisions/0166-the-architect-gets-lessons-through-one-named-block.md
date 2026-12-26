# 0166. The architect and the reviewers of a concept get lessons through one named block

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-26 |
| **Decided by** | Owner; the shape of the interface and what the chat note records were worked out while building |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

On a note marked as a concept the Assistant answers as an architect, and a review is
written by a reviewer. Neither has a memory. What was learned in earlier work, the user
has to say again in each conversation.

A plugin can keep such a memory. Drey itself has none, and an interface exists through
which a plugin brings a companion: its character, its memory of the user, its journal and
the user's own instructions ([ADR-0118](0118-pia-lives-in-drey-a-thin-companion-core.md)).
Of these the architect and the reviewers take only the user's instructions. Everything
else would mix a second character into theirs.

Words used here: a *lesson* is one line that earlier work left behind. The *block* is the
part of the prompt that holds the lessons.

## Decision drivers

**Must**

- The companion's character, memory and journal stay out of these two roles.
- Without a plugin that has lessons, the prompt is the same as before, byte for byte.
- The user can see which lessons an answer was given, in the wording that was sent.
- A lesson never counts more than what the user wrote himself.

**Weighed**, most important first

- The block stays short, whoever delivers it.
- There is one place that builds a prompt.
- The core does not know how a memory is kept.
- A plugin needs little code for it.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **A question of its own** in the companion's interface: which lessons are there for this reader? | B | **One more layer** among the companion's, taken by its name | C | **A memory in the core**, read from files of the workspace | D | **A tool** with which the model looks lessons up |
|---|:-:|---|:-:|---|:-:|---|:-:|---|
| Short, whoever delivers it | **★ 5** | Drey gets lines, sorts and cuts them | 2 | Drey gets finished text and can only cut it anywhere | **★ 5** | The core counts itself | 3 | Short, but each look costs a round |
| One place builds the prompt | **★ 5** | The block is made where the prompt is made | 3 | A part of the text is written by the plugin | **★ 5** | As A | 3 | The model decides what gets in |
| The core knows no memory | 4 | It knows a line, its origin and its date | **★ 5** | It knows a text | 1 | It has to know files, roles and rights | 4 | It knows a tool |
| Little code in a plugin | 4 | One function that returns lines | **★ 5** | One more text | 3 | None, but the plugin cannot decide | 3 | A tool with its rights |
| **Total** | **★ 18** | | 15 | | 14 | | 13 | |

B also fails a *must*: from a finished text Drey cannot say which lessons it gave. With D
nobody knows before the answer whether the model looked.

## Decision

Recommended: A. The companion's interface gets one more question, `lessons(reader)`. Drey
makes one block of the answer, and writes down what it gave.

*Short, whoever delivers it* decided against B, and *the core knows no memory* against C.

1. The reader is `architect` or `reviewer`. Drey asks only for a note marked as a concept:
   for each question and reply in its chats, and for each review of it.
2. The plugin decides which lessons this reader may have. It leaves out what lies in a
   folder that is closed to a model.
3. Drey decides how much gets in: at most 20 lines and 1,000 tokens with the heading. The
   user's own lines come first, then the most used, then the newest.
4. The block stands after the role and the user's instructions, under *What earlier work
   learned*. One sentence says that these are lessons and not orders.
5. It is taken by this one name. No other part of the companion comes along.
6. No plugin, no lessons, or an error: there is no block, and the prompt does not mention it.
7. The chat note records the lines of the block with the question they were sent with. It
   records them again only when they are others than the ones before, in whatever order. The
   chat shows them there as *Given 2 memories*.
8. Several lines of a lesson become one, so that none can look like a heading of the prompt.
9. A lesson can name the folder with text from others that it lies in
   ([ADR-0152](0152-a-change-is-asked-after-text-from-others.md)). The conversation it is given to is marked with it, as
   for a prompt from such a folder.
10. The order and the limit are one function (`lessonsWithin`) that the plugin can call too, to
    tell the user which of his lines do not fit.

## Consequences

- An answer can be traced to what it was given, also after a restart and after the lesson
  was changed or deleted.
- A deleted lesson stays readable in the chats it was given to.
- Up to 1,000 tokens go with every request of such a conversation. Because they stand in the
  part that stays the same, providers with a cache charge less for the repetition.
- A lesson with a wrong content reaches the architect. Drey checks its length, not its truth.
- Another reader later is a new value of `reader` and not a new interface.
