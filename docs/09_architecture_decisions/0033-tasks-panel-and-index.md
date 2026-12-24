# 0033. A task is a line in a note, and the task list is built from the notes

| **Status** | Accepted |
|---|---|
| **Date** | 2026-09-09 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

The editor drew list items such as `- [ ]` and `- [x]` as checkboxes, but
there was no way to see all tasks of a note, and none to see the tasks of all
notes. The owner asked for a list that shows the tasks of the open note or of
the whole vault, a folder of notes, can hide done tasks, ticks a task and
jumps to its line. What counts as a task was to be selectable: checkbox
items, lines with the tag `#task`, or both.

Drey keeps notes as plain Markdown files. It already kept an index of the tags
in all notes that it updated on each save, without a file watcher
([ADR-0018](0018-manual-refresh-no-file-watcher.md)).

## Decision drivers

**Weighed.** No order of importance was recorded.

- The notes stay readable and writable in other programs, without marks that
  only Drey understands.
- The list is complete and quick without reading every note each time.
- A change in the list reaches the line that was meant.
- A date on a task is exact.

## Options considered

5 meets the driver fully, 1 hardly. The scores were added later from the
recorded arguments.

### Where the list of all tasks comes from

| Driver \ Option | A | **Read on demand:** the window reads all notes at each refresh | B | **Index:** the main process keeps the task lines and updates them note by note |
|---|:-:|---|:-:|---|
| Quick and complete | 1 | Reads every note each time | **★ 5** | Reads only what changed |
| **Total** | 1 | | **★ 5** | |

### How a change finds its task

| Driver \ Option | A | **Id in the line:** a mark such as `#task/id:` written on the first tick | B | **Text and line:** look for the task by its text in the current note |
|---|:-:|---|:-:|---|
| Clean notes | 1 | Permanent noise in every program | **★ 5** | Nothing is added |
| Reaches the line meant | **★ 4** | Exact, but only for tasks that got an id | 3 | Equal tasks that moved cannot be told apart |
| **Total** | 5 | | **★ 8** | |

Option A was built and removed again before release. The case it guards,
equal task texts that have moved, is rare for a single user.

### How a `#task` line says that it is done

| Driver \ Option | A | **`#done`:** a second tag | B | **`#task/done`:** below the reserved tag |
|---|:-:|---|:-:|---|
| Clean notes | 1 | Becomes an ordinary tag one can search | **★ 5** | Stays out of the list of tags |
| **Total** | 1 | | **★ 5** | |

### Where the completion date comes from

| Driver \ Option | A | **Guess it:** from the date of the note or of the file | B | **Write it:** on the line, at the moment of completion |
|---|:-:|---|:-:|---|
| Exact date | 1 | An old note ticked today looks old | **★ 5** | The day of the tick |
| Clean notes | **★ 5** | Nothing is written | 3 | A mark that other task tools read |
| **Total** | 6 | | **★ 8** | |

## Decision

A task is a line in a note, with no second store and no id, and the list of
all tasks is an index that can be built from the notes at any time.

The notes stay the only truth and stay usable in other programs. That counted
more than an exact address for each task. An id remains a choice if several
people ever write into the same notes.

What follows for everybody who builds on it:

- A task is a checkbox list item, or a line with the tag `#task`. Such a tag
  line is done when it also has `#task/done` or a completion date. Lines in
  fenced code blocks do not count.
- Due date, priority and completion date stand on the line in the form of the
  Tasks plugin for Obsidian, another note program: `📅` with a date, `🔺`,
  `⏫` or `🔽`, and `✅` with a date. They are not part of the task's text.
- The words `due:` and `done:` with a date, as imported meeting notes have
  them, are read but never written.
- Drey writes the completion date itself when a task is ticked and removes it
  when the task is opened again. A task that was already done gets no date.
- The index holds the tasks of every vault of the open workspace. It leaves
  out templates, prompts and what git ignores. It follows saves and writes by
  Drey, and changes by other programs after a refresh or through the optional
  file watcher ([ADR-0045](0045-optional-vault-file-watcher.md)).
- For the open note, and for tabs with unsaved text, the list reads the text
  of the tab instead.
- A change finds its task by text and kind in the text as it is now. If it
  cannot tell which line is meant, it changes nothing and says so.
- Ticking in the list changes an open note in its tab and saves it. A closed
  note is rewritten only if it has not changed meanwhile
  ([ADR-0060](0060-save-conflicts-and-local-note-history.md)).
- Tasks are a plugin ([ADR-0044](0044-runtime-plugin-system.md)).

## Consequences

- The notes are complete without Drey, and a lost index costs only the time to
  build it again.
- A list of equal tasks is the weak spot: once one of them has moved, none of
  them can be changed from the list until the list has read the note again.
- With the file watcher off, a change by another program is missing from the
  list of all tasks until a refresh.
- Drey writes one mark into a note that the owner did not type.

**Look at it again when** several people or programs write into the same notes
as a matter of course.
