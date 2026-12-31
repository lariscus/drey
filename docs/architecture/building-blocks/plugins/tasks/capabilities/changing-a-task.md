# Ticking a task from the list

You tick a task in the list. Its note may be open in a tab with unsaved text, or closed, or changed by another program a minute ago. Which line does Drey change, and where?

## The idea

The list shows "Order new fenders" from line 4 of `boats/Trip.md`. You have since added a paragraph at the top of that note on your phone, and the task now stands in line 6. If Drey simply ticked line 4, it would damage another line.

So the list never sends "tick line 4". It sends "tick the task *Order new fenders*, which was last seen in line 4". Drey then looks at the text as it is now:

1. Was there only one task with this text when the list was read, and is there exactly one now? Then that is the one, whether it has moved or not.
2. Were there several equal ones when the list was read, and do all of them, and no others, still stand in the same lines? Then it is the one in line 4, if its heading, due date, reminder and priority are still the same.
3. Otherwise Drey cannot know which one you mean. Nothing is changed, and you are told.

Two equal lines `- [ ] Buy milk` are no problem as long as nothing moved. If one of them moved or is gone, or a further one was added, the change is refused, because ticking the wrong one would be worse. For this the list remembers the lines of all equal tasks (`twinLines`). One line number would not be enough: the first task may have moved to exactly where the second one was.

There is a second decision: where the text is. If the note is open in a tab, the tab may hold text that is not in the file yet. The change is then made in the tab and saved together with that text. If the note is not open, the file is changed.

## Who takes part

```mermaid
flowchart TB
    L["TasksPanel<br/>the list"] --> CW["TaskList, window<br/>tab or file?"]
    CW -->|"open"| T["Open tab (core)"]
    CW -->|"not open"| CM["changeTask, main-process part"]
    AS["Task list in the Assistant"] --> CM
    CM --> RW["rewriteFile (core)<br/>checked, old text kept"]
    CW --> TC["changeTaskIn<br/>finds and changes the line"]
    CM --> TC
```

*Two ways to the note, but only one part that finds the line.*

| Component | Decides | Does not decide |
|---|---|---|
| `TaskList` in the window (`change`) | whether the change goes through a tab or to the file | which line is meant |
| `changeTask` in the main-process part | whether the note is open: then the change goes into its tab, else into its file. The index is updated at once when something was saved | which line is meant |
| `changeTaskIn` | which line is meant (with `resolveTaskLine`), and how the new line reads | where the text comes from |
| Save and `rewrite` of the core (the function `rewriteFile`) | whether the note may be written at all | what a task is |

## The flow

### The note is not open

```mermaid
sequenceDiagram
    actor Y as You
    participant L as Tasks mode
    participant M as Tasks, main-process part
    participant R as rewrite (core)
    participant I as Task index
    Y->>L: tick "Order new fenders"
    L->>M: change (task, done)
    M->>R: change this file
    R->>R: read the file
    R->>M: here is the text
    M-->>R: the text with line 6 changed
    R->>R: unchanged since the read? write
    R-->>M: written
    M->>I: read this text again
    M-->>L: index-updated
    L->>M: list
    M-->>L: all tasks, this one done
```

*The line is looked up in the text that was just read from the file, never in the index.*

### The note changes at the same moment

```mermaid
sequenceDiagram
    participant L as Tasks mode
    participant M as Tasks, main-process part
    participant R as rewrite (core)
    participant O as Another program
    L->>M: change (task, done)
    M->>R: change this file
    R->>R: read, compute the change
    O->>O: writes the same file
    R->>R: file is newer: read and compute again
    alt no further change
        R-->>M: written
    else it changed again
        R-->>M: conflict, nothing written
        M-->>L: false
        L->>L: say so, fetch the list
    end
```

*One more try from the new text. After that your list shows the note as it is, and you can tick again.*

### Step by step

**1. The window looks for the tab.** It asks for a text tab with this path **in this vault**. Two vaults can both have a `Trip.md`; a tab from the other one is not touched.

**2. With a tab**, the line is found in the text of the tab and changed there. Then the tab is saved, and `changeInTab` compares afterwards whether the file really has the change. The save may ask you, because the file on disk is newer. This gives three outcomes:

| Outcome | What happened | What you see |
|---|---|---|
| `saved` | the change is in the file | the task is ticked |
| `unsaved` | the change is in the tab, but the save did not happen | "Task changed in the open tab, but ... was not saved." |
| `undone` | the task was not found, or you took the version on disk | "Task not changed: ... has changed in the meantime." |

A task in a tab that belongs to no vault can be ticked in the tab as well. There is no other way for it.

**3. Without a tab**, the main-process part gets the task and the change. `rewrite` reads the file and asks `changeTaskIn` for the new text. It writes only if the file has not changed since it was read. The task provider, which other plugins call, comes to this part for every note: for an open one it changes the text of the tab (`openTab`, `writeOpenTab`) and saves it from there. The tab takes the change only while it still holds the text that was read. If you typed in between, the task is looked up again in the new text, once. The tab does not come to the front, so what you type goes on where it was. When the save ended with the version on disk, or the window did not answer in time, the task is not reported as changed.

**4. The line is changed.** Ticking sets the `x` or adds `#task/done`, and writes the day as `✅`. Opening the task again removes both, and a `done:` word from imported meeting notes with them. If `#task/done` was the only tag that made the line a task, `#task` takes its place. Due date, reminder and priority are replaced, added or removed. A due date also takes the place of a `due:` word: otherwise the line would carry two dates. The rest of the line stays as it is.

**5. The index is updated directly** with the text that was written. The core announces the write as well, and the index would follow by itself, but a moment later. Someone who ticks a task and asks for the list right away must not get the old state.

**6. The window fetches the list** after `index-updated`. If the change was refused, it also fetches it, so that you see what the note says now.

### Ticking in the editor

`Ctrl+Enter` (`taskToggle`) and a click on a checkbox in the text need none of this: you point at the line yourself. The box changes in the tab and nothing is saved. In the same step, and therefore in the same undo, the completion date is added or removed.

## What is written where

| What | When |
|---|---|
| The one line in the note | with each change that is not refused |
| An earlier version of the note | by the core, when it writes over the file |
| The index in memory | right after a change in a closed note; after the save of a tab |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Find the line only through `changeTaskIn`, in the text of this moment** ([INV-TASKS-01](../README.md#inv-tasks-01-a-task-change-lands-on-its-line-or-nowhere)). | A line number from the list can be old. | `task-lines.spec.ts`, `tasks-main.spec.ts` |
| **With several candidates, change nothing.** | A wrong tick is hard to notice, a refused one is not. | `task-lines.spec.ts` |
| **Look for the tab with vault and path.** | The same path exists in several vaults. | `tasks-panel.spec.ts` |
| **An open tab is changed in the tab, never behind its back.** | The file would become newer than the tab, and your unsaved text would run into a question at the next save. | `tasks-panel.spec.ts` for the Tasks list. `tasks-main.spec.ts` for the task provider |
| **A tab takes a change only of the text it holds now.** | What you typed in between would be gone. | `tasks-main.spec.ts`, `open-docs-apply.spec.ts` |
| **Tell "in the tab only" from "not at all".** | In the first case saving is enough, in the second you must look at the note. | `tasks-panel.spec.ts` |
| **Update the index before the answer goes out.** | The next question would still get the old state. | `tasks-main.spec.ts` |

## Where a change goes

- **A new kind of change**, such as moving a task by a week: a case in `TaskChange` and in `changeTaskLine`. Both ways then have it.
- **Another rule for finding the line:** `resolveTaskLine`, and only there.
- **Another part of Drey should tick tasks:** through the task provider of the SDK. It changes an open note in its tab and saves it from there, and any other note in its file.

## Architecture decisions

- [The task list and its index](../../../../../09_architecture_decisions/0033-tasks-panel-and-index.md)
