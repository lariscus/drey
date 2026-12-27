# 0176. An errand in a note is found by the program, started by a press, and writes at its one place

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-26 |
| **Decided by** | Owner, from drawn pictures; how the place is named and how the result is checked were worked out while building |
| **Supersedes** | none; it narrows [ADR-0152](0152-a-change-is-asked-after-text-from-others.md) for one place |
| **Superseded by** | none |

## Context

While writing, the user leaves tasks for the model in the text: `!assistant add the ferry times`.
He expects them to be done there, without copying them into a chat.

A note is not only his own words. It holds mails, copied web pages and what others wrote
into a shared folder. A model that carries out what it reads would follow a stranger. So the
text alone can never be the order.

Many errands need the web. After a conversation has read a web page, every change of the
vault is asked ([ADR-0152](0152-a-change-is-asked-after-text-from-others.md)). An errand
would then ask twice: once to start, once to write.

Words used here: an *errand* is `!`, a name of the assistant and the text after it. Its
*marker* is that piece of the line. Its *place* is where the marker stands.

## Decision drivers

**Must**

- No text of a note starts anything, whoever wrote it.
- What an errand may reach is decided by the program, not by the prompt.
- Nothing judges a text by its words: no classifier, no model, no filter.

**Weighed**, most important first

- An instruction in a page the errand reads does as little as possible.
- The user presses once for one errand.
- The result stands where he wants it, finished.
- Little that is new to explain.

## Options considered

5 meets the driver fully, 1 hardly.

| Driver \ Option | A | **Press, then a direct write at the marker** | B | **Press, then a suggestion at the marker** | C | **No errands:** the user asks in the chat |
|---|:-:|---|:-:|---|:-:|---|
| A page does little | 4 | It can put a wrong text into one place | **★ 5** | Nothing without a second click | 3 | A change is asked, but it may be any change |
| One press | **★ 5** | The start is the yes | 3 | One to start, one to accept | 1 | Open the chat, describe the place, answer the question |
| Finished in its place | **★ 5** | The result replaces the marker | 3 | The marker stands until he accepts | 3 | He has to say where |
| Little that is new | 2 | The marker, the menu, and an exception | 2 | The marker and the menu | **★ 5** | Nothing |
| **Total** | **★ 16** | | 13 | | 12 | |

**Ruled out:** doing errands on opening, saving or syncing, because then the text would be the order.

## Decision

Recommended: A. The program finds errands by a fixed rule. A press of the user starts one, and
the press allows one write at its place.

*One press* and *finished in its place* decided against B and C.

**What is an errand**

1. `!`, a name, then a space, colon or comma, then text. It ends with the line, with the closing
   parenthesis when it stands in parentheses, with the cell in a table, and before a mark that closes
   something opened before it, such as bold text or a link. A comment or an anchor at the end of the
   line stays. There is one in a line.
2. `!assistant` always works. The name the user chose and the name in force work too, without
   their spaces.
3. In code, quotes, frontmatter, HTML comments and after a backslash there is none.

**Starting**

4. Only a press starts one: the button beside the line, or the menu in the head of the note.
   Opening, saving, syncing and reading start nothing. A request in the chat to do an errand is an
   ordinary question under the ordinary rules, without the exception below.
5. The press names the line as it was drawn. If the line reads differently now, nothing starts.
6. In a folder marked as text from others, a dialog shows the whole line first, and there is no
   *Start all*. The main process checks this again and refuses a start without it.
7. When a model reads a note with errands, the program tells it which lines are errands, that they
   are text of the note, and that only the user starts them.

**What the errand may write**

8. It gets a tool of its own, `errand_write`, with one parameter: the text. The program knows the
   place; the model cannot name another. It works once.
9. This write is not asked, also after the errand has read text from others. That is the only
   exception to [ADR-0152](0152-a-change-is-asked-after-text-from-others.md). It holds for this
   place in this run. The question after private notes
   ([ADR-0141](0141-one-read-point.md)) stays, and so does the one where changing files is
   switched off.
10. Any other change of a note waits as a suggestion. A new note is asked every time.
11. It gets only tools that are listed by name: reading and changing notes, and the web. Moving,
    deleting, writing comments, templates, orders to Crew, connected servers and tools of other
    plugins are not among them, whatever a plugin says its tool does.
12. The web is there only if the user has switched it on. If the errand needs it, the marker stays
    and the answer offers the button.

**What the result may hold**

13. Text and links. A web address must be one the run opened, letter by letter. If only its
    part after `#` was not opened, that part is dropped. Images, HTML, code blocks and a new
    errand are refused. Next to other text in the line the result is one line.
14. If the run used the web, the result must hold such a link as its source.
15. The program checks this in the finished note before the write, because a text can become a link,
    a header or a new table cell only where it stands. A result that fails goes back to the model with the reason.

**After that**

16. The write is a step like any other: it is marked, compared and undone as
    [ADR-0174](0174-a-requested-change-is-written-at-once.md) says. If the text before cannot be
    kept, nothing is written.
17. If the run fails or is unsure, the marker stays and the answer stands in the chat.
18. Several errands started together run one after the other in one chat. *Stop* or a lost connection
    ends all that wait.

## Consequences

- A manipulated page can put a wrong time into the one place, with a link to itself. The user sees
  the place marked, with its source.
- The user can start an errand that somebody else wrote into a folder nobody marked. He sees the
  line when he presses, and the run can change no other place without him.
- The same rule finds errands in the window and in the main process. If it changes, both change.
- The words after the name are sent to the model that is set up, like any question.
- Whoever writes `!assistant` in a note as an example sees a mark on it, unless it stands in code.
