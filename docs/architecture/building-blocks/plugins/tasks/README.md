# Tasks

The Tasks plugin collects the task lines of all notes into one list, changes a task in its line and reminds the owner at the time a task names and once a day of what is due. A task is a line in a note and nothing else: whether it is done, when it is due, when it reminds and how urgent it is are marks on that line. It is a block of its own because the core can draw and tick a checkbox, but knows no due date and no priority; a list of all tasks needs a grammar and an index over all notes.

This page opens the block *Tasks* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- what counts as a task and how its marks are read and written,
- the index of the task lines of all notes of the open workspace,
- the panel *Tasks*, with its filters and order,
- changing one task: done, due date, priority,
- the helpers for task lines in the editor,
- the daily digest of due tasks and its switch.

**It is not responsible for**

- the head of the panel, a field and a choice of scope: a control of the core, which [Search](../../../capabilities/search/the-search-panel.md) uses too,
- writing a note safely: the [vault layer](../../vault-layer/README.md) and the [saving](../../../capabilities/saving.md) of the Shell,
- deciding which tasks a model may see: the core, with a gate between the plugin and each model ([read point](../../read-point/README.md)).

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| `TaskQueryProvider` | Assistant, vault toolset (also for programs on Drey's MCP server) | List tasks by filter and order; complete one |
| Guide `tasks` | A model of the Assistant, or a program over MCP | [How a task line is written](../assistant/capabilities/tools.md#guides) |
| Panel `tasks` and command `tasks.open` | Owner | See, filter and change the tasks |
| Editor extensions and a menu row | Editor | Tick a line, pick a date, reminder or priority |
| Settings page | Owner | Switch the digest on or off |

**Uses**

| Neighbour | What for |
|---|---|
| [Plugin host](../../plugin-host/README.md) | Registration and the calls between the two parts |
| [Vault layer](../../vault-layer/README.md) | Reading rounds, save and change notices, checked rewrite |
| [Shell](../../shell/README.md) | Dock, head of the panel, open tabs and their unsaved text, date picker, notifications |

## Building block view

![Tasks consists of the panel, the editor extensions, the digest and the reminders in the window, of the TaskQueryProvider and TaskIndex in the main process, and of changeTask and the task line rules that both use](parts.svg)

*The window part draws and handles open tabs; the main process part holds the index and changes closed notes.*

### `TasksPanel`: the panel

`TasksPanel` draws the panel: the head that `ui.createFindHeader` makes, with a filter and a scope that belong to Tasks alone, and the list below it. A search in the Search panel does not touch it. Its choices (`TaskPrefs`) are: the scope, done tasks shown or hidden, which kinds of line, and the order by due date, file or priority. By due date the tasks stand in groups; *Later* and *No date* begin folded if another group stands above them. The words in the filter are not stored, because a list that starts filtered would hide tasks. `TaskList` holds these choices and what the window knows of the tasks. It picks the tasks for the panel (`select`). For one note it reads the text of the tab; for a vault or all vaults it reads the index and replaces the lines of each unsaved tab with those of the tab, except for a note that git ignores. While the first reading round runs, it says that the index is being built. If a vault, a folder or a note in the scope could not be read, it names it.

### `taskToggle`, `taskCompletionExtension` and `taskMarksExtension`: help in the editor

These editor extensions work on the line in the open text. With the first, `Ctrl+Enter` and a row in the Selection menu tick a checkbox or make a line a task, and add or remove the completion date in the same undo step. The second offers dates, reminders and priorities when you type `due`, `remind` or `prio` on a task line. The third shows the marks: as badges in Live Preview and in the reading view, and coloured where the text shows as written. A click on either opens the picker of the list. Nothing is saved by them.

What is due depends on today. So when the day changes (`onDayChange`), the marks are drawn again, and the list is drawn again too.

### `startReminders`: the daily digest

`startReminders` sends at most one notification a day, with the number of tasks due today, overdue, or both. It looks after each fetch of the list and once a minute, so that a change of day is noticed. It waits until the first reading round of every vault is over, because a count from half of the notes would use up the day. It counts the open tasks of all vaults as they stand in the files, without those that remind today at their own time, and stores the day only when it sent something. The digest owns its timer, and the switch and the day in the plugin's configuration. The switch stands on the settings page (`reminderSettings`).

### `startTimedReminders`: a task with a time

`startTimedReminders` sends one notification for each open task whose time (`⏰`) has come. It looks after each fetch of the list, once a minute, and at the very time of the next one. What fell while Drey was closed or the computer slept is therefore sent at the next look, with the time it was due. What was sent is kept in the plugin's configuration with its time, note and text, so that nothing comes twice; a new time is a new reminder. The times that lie in the past when a vault is first seen are not sent, because an old collection of notes would send them all at once. A click opens the note at the line where the task stands by then.

### `TaskQueryProvider`: answers for other readers

This is the one object that Tasks registers with the core for other readers. It filters and orders the tasks (`queryTasks`), so that each reader gets the same answer to the same question. It can wait for the first reading round, name the vaults that could not be read, and list the folders and notes that the index misses. It does not judge who may read: its caller does.

### `TaskIndex`: all task lines

`TaskIndex` holds each task line with its text, line number, heading, marks and the tags of its section (`TaskRecord`), one index per vault of the open workspace. Templates, prompts and files that are no notes are left out, because a checkbox in a template is a pattern, not work to do. So is [what git ignores](../../../capabilities/search.md#what-git-ignores). The index is filled and kept current with the same shared code as the indexes of Search and Backlinks ([The section index](../../../capabilities/search/the-section-index.md)). After each change the main process part tells the window to fetch the list again.

### `changeTask` and `changeTaskIn`: one task changes

They apply one change to one task where its text lives. Each part of the plugin has a way: a note open in a tab is changed in the tab and saved by the window (`change` of `TaskList`); a closed note is rewritten in its file by `changeTask` in the main process, and the index is updated at once. `changeTask` also serves the task provider, and there changes an open note in its tab. Both leave the line to `changeTaskIn`, which finds it in the text of this moment and changes nothing if it cannot tell which line is meant. ([Ticking a task from the list](capabilities/changing-a-task.md))

### `scanTasks` and `resolveTaskLine`: what a task line is

These two functions and the rules for one line in `shared/task-line.ts` say what a task line is. They say what a task is: a checkbox in a list with `-`, `*`, `+` or a number (`1.`, `1)`), or any other line with the tag `#task` (done with `#task/done`), except a heading. Lines in a fenced code block do not count. The marks are a due date `📅`, a reminder `⏰` with day and time, a priority `🔺`, `⏫` or `🔽` and a completion date `✅`, in the form of the Tasks and Reminder plugins for Obsidian; `due:` and `done:` from imported meeting notes are read but never written. Setting or removing a due date in the list also removes the `due:` word, and opening a task again removes `done:`. `scanTasks` finds the tasks of a note, `resolveTaskLine` finds one of them again. A new mark or another rule for finding a line belongs here.

## Runtime view

The change of a task is on its [capability page](capabilities/changing-a-task.md). One further flow crosses the blocks.

### A model lists tasks

```mermaid
sequenceDiagram
    participant T as Vault toolset
    participant G as gatedTasks (core)
    participant P as TaskQueryProvider
    participant I as TaskIndex
    T->>G: list tasks
    par
        G->>P: query with filter and order
        P->>I: all tasks
        I-->>P: task lines of all vaults
        P-->>G: filtered and ordered, private ones included
    and
        G->>G: read the access lists
    end
    G->>G: keep only what this reader may see
    G-->>T: these tasks
```

A task names its note and quotes its line, so it can be private text. The gate (`gatedTasks`) removes tasks of folders and notes that the model may not read. It also passes on what the index could not read, without the places that are closed to this model, so that not even their number gives them away. If the access lists cannot be read, it answers with nothing. The Assistant's task tool and the vault toolset use the same gate; without a provider the toolset says that Tasks is switched off.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Tasks and their marks | The text of the notes | Lost only with the notes |
| Task index | Memory of the main process | Built again from the notes |
| Scope, shown done, kinds, order | Storage of the window | Defaults apply |
| Digest switch and day of the last digest | The plugin's configuration | The switch is on again, and the digest of today may come twice |
| Vaults seen and reminders sent | The plugin's configuration | What lies in the past is not sent again |

### Rules

##### INV-TASKS-01 A task change lands on its line or nowhere

A change to a task (done, due date, reminder, priority) is made on the line of its own note that still has the same text and kind. If no such line can be found, or if several could be meant, nothing is written. Equal tasks are changed only while all of them stand where the list saw them.

The list may say "line 4" although another program has added two lines at the top meanwhile. The text alone is not enough either, because two lines can read the same. [Ticking a task from the list](capabilities/changing-a-task.md) shows how the line is found.


Held by `task-lines.spec.ts` (a moved line is followed, a vanished one is refused, and so is one with several candidates; equal tasks that have moved, changed places or got a further copy are refused), `tasks-main.spec.ts` (nothing is written when the note keeps changing) and `tasks-panel.spec.ts` (the tab of the task's own vault, not one with the same path in another).

| Rule | Why | Held by |
|---|---|---|
| A mark is read and written only by the task line rules (`shared/task-line.ts`). | Index, open tab, editor and provider must agree about a line. | The editor helpers read a line with `marksOf`, write a mark with `markText`, and change one that stands there with `changeTaskLine` (`tasks-editor.spec.ts`); where a new mark goes, at the caret, they decide themselves |
| A due date or priority is not part of the task's text. | A change finds its line by the text, so a changed date must not hide the task. | `task-lines.spec.ts` |
| A section and a tag mean here what they mean in the core. What a code block, the frontmatter and a tag are comes from the core (`fencedLineFlags`, `frontmatterEnd`, `extractTagOccurrences`); where a section ends the plugin says itself. | A task takes over the tags of its section, so a search and the list must agree. | *nothing* compares the sections with the core |
| An empty digest does not use up the day, and no digest goes out before the index is complete. | The owner would miss what is due today, because only one digest is sent a day. | `tasks-panel.spec.ts` |
| Say "being built" or "could not be read", not "no tasks", while something is missing. | An empty list reads as "nothing to do". | `tasks-panel.spec.ts`, `tasks-main.spec.ts` |
| Each reader that serves a model puts the core's task gate around the provider ([INV-SYS-05](../../../README.md#inv-sys-05-the-core-decides-what-may-reach-a-model-connection)). | The provider gives out all tasks. | `tasks-gate.spec.ts` tests the gate; *nothing* stops a new reader from leaving it out |

A new way to complete a task calls the task change. It does not look for the line itself.

## Architecture decisions

**A task is a line in a note, with no second store and no id.** The notes stay complete in any other program, and the index can always be built again. An id mark on each line was built and removed before release, as permanent noise in the text. The price is that a change must find its line by the text, and that one of several equal lines cannot be changed once one of them has moved. ([ADR-0033](../../../../09_architecture_decisions/0033-tasks-panel-and-index.md))

**The marks follow the Tasks plugin for Obsidian.** A vault stays readable and writable by both programs. The completion date is the one mark that Drey writes without being asked, because the date of the note or of the file would be wrong for an old note. ([ADR-0033](../../../../09_architecture_decisions/0033-tasks-panel-and-index.md))

**Filter and order are applied by the plugin, not by each reader.** The list, the Assistant and other programs then agree on what "overdue" means and on the order. The price is that a new kind of question needs a change of the query in the SDK.

**Who may see a task is decided outside the provider.** The core has one gate for each model. The price is that a new reader must remember to put the gate around the provider.

**Tasks has a panel and a filter of its own.** A search never empties the list of tasks. The price is a second field on the screen when both panels are open. ([ADR-0154](../../../../09_architecture_decisions/0154-search-is-part-of-the-core.md), proposed)

**The digest has no process of its own.** While Drey is closed nothing is sent. The next start sends one digest for all that became due in the meantime.

## Risks and technical debt

- The editor helpers and the index differ. The offers and badges skip the frontmatter and code blocks, `Ctrl+Enter` does not. The index reads the frontmatter like the body.
- Completing through the provider passes no gate. Today only the owner's click in a task list of the Assistant does that; the tool a model gets can only list.
