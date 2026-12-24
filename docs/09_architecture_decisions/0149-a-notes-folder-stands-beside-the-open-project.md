# 0149. One notes folder stands beside whichever project is open, and its strictest marks count

| **Status** | Proposed |
|---|---|
| **Date** | 2026-12-24 |
| **Decided by** | Owner |
| **Supersedes** | none |
| **Superseded by** | none |

## Context

Drey opens one *workspace* at a time: a main folder of notes and further folders
([ADR-0116](0116-the-workspace.md)). New notes, daily notes and chats go into
its main folder. The owner's workspaces are his projects. His daily notes and
general notes have nothing to do with them, yet each daily note lands in the
project that happens to be open, and the others are a switch away.

He wants his notes in sight whatever project is open, and he approved pictures of
it on 2026-12-24: the notes on top of Files, the open project below, and an icon
for each workspace on the rail, the strip at the left edge.

Two rules of today stand in the way. The open workspace decides alone what a model
may read ([ADR-0141](0141-one-read-point.md)): the marks *Private* and *Deny* of
the others do not count. For a folder that is always there, a mark would then hold
or not hold with a click on another project. And a switch loads the window again,
which ended the terminals and could give a request that was still running the
folders of the next project.

## Decision drivers

**Must**

- A switch of the project opens nothing to a model that was closed before, also
  not for an answer that is being written.
- No existing note is moved, copied or converted.
- Existing workspace files and settings load unchanged.

**Weighed**

- The notes are there whatever project is open.
- Nothing of a project that is not open is shown or searched.
- The marks of the notes are easy to understand and stand in one place.
- Little that is new: one more kind of thing has to be explained and maintained.

## Options considered

5 meets the driver fully, 1 hardly.

What the notes folder is:

| Driver \ Option | A | **A folder in each workspace:** added to every project by hand | B | **A setting:** a path of its own beside the workspaces | C | **A workspace with a mark:** one of the list stands beside the open one |
|---|:-:|---|:-:|---|:-:|---|
| Notes always there | 2 | Forgotten in the next project | **★ 5** | Always | **★ 5** | Always |
| Other projects stay out | **★ 5** | Yes | **★ 5** | Yes | **★ 5** | Yes |
| Marks in one place | 1 | Each project has its own marks for it | 2 | A second home for marks is needed | **★ 5** | Its own workspace file, as everywhere |
| Little that is new | **★ 4** | Only daily notes change | 2 | A second kind of folder in every rule | **★ 4** | One key, one rule for marks |
| **Total** | 12 | | 14 | | **★ 19** | |

Whose marks count in it. *A switch opens nothing* is a must, so the first option
is out whatever it scores.

| Driver \ Option | A | **The open project's**, as elsewhere | B | **Only its own** | C | **The strictest of all workspaces** |
|---|:-:|---|:-:|---|:-:|---|
| A switch opens nothing | 1 | A Deny goes with its project | 3 | A Deny that a project wrote for the same folder is lost | **★ 5** | The same answer with every project |
| Easy to understand | 2 | Depends on what is open | **★ 5** | One list | 4 | One list, and a stricter one wins |
| **Total** | 3 | | 8 | | **★ 9** | |

What a switch does to running work:

| Driver \ Option | A | **It ends**, after a question, as today | B | **It goes on** and keeps what it began with |
|---|:-:|---|:-:|---|
| Switching is only looking elsewhere | 1 | A build dies because he looks at another project | **★ 5** | Nothing ends |
| Little that is new | **★ 5** | Nothing to do | 2 | Somebody keeps terminals and answers |
| **Total** | 6 | | **★ 7** | |

## Decision

One folder of this computer may be the *notes folder*. It is a workspace of the
list with a mark, and it stands beside whichever project is open.

A second kind of folder would have needed its own marks, settings and rules. As a
workspace it has them already.

1. The device's list names it (`notesWorkspaceId`). One that is nothing but notes
   is no project: it has no icon and is never opened as one. One that is a project
   too stays one.
2. In front are the main folder and the further folders of the open project, and
   the notes folder. Files, search, tags, tasks, links and the tools of a model
   work over these. Folders of other projects are not among them, also not when
   they lie inside the notes folder.
3. New daily notes go to the notes folder. If it cannot be reached, none is made
   somewhere else. The ones a project has stay there and are found while that
   project is open.
4. In the notes folder and below it, the strictest mark of all workspaces counts.
   Outside it the open project decides, as before.
5. A request to a model takes its folders and marks when it begins and keeps them.
   An answer is stored in the project it began in.
6. A switch ends nothing that runs. Terminals are kept with their output until
   their workspace is in front again.
7. A folder that lies in another is handled as before: a note belongs to the
   innermost one, so it is shown and searched once. The notes folder is refused
   only if it does not exist, is held read only by a workspace, is the copy of a
   workspace, or if there is no project it could stand beside.
8. The rail shows every workspace. The base does not know what works in them: a
   plugin reports, for each workspace, that something runs or waits
   (`ui.reportWorkspaceStates`), and without a report nothing is drawn.

**What this changes in earlier records**

- It continues [ADR-0116](0116-the-workspace.md). One project is open at a time,
  as before. No longer valid with a notes folder are: that new daily notes go into
  the main folder of the open workspace, and that only its folders are shown and
  searched.
- It continues [ADR-0141](0141-one-read-point.md). Inside the notes folder the open
  workspace no longer decides alone.
- [ADR-0051](0051-multi-vault-registry.md) keeps links in their own vault unless
  the owner allows more. Between the notes folder and the main folder of the open
  project they cross without that setting.

## Consequences

- His days are in one place, and a project can be closed or removed without them.
- A link from the notes to a project works only while that project is open.
- For the days before the choice there can be a note in each project. The calendar
  shows those of the open one only.
- A mark in a project's file can close a part of the notes, and the settings of the
  notes folder do not say which project did it.
- If the file of any workspace that holds a part of the notes cannot be read, that
  part is closed to models until it can.
- Programs in terminals of projects that are not in front use memory and hold their
  ports. The question at quit counts them.
- A plugin that writes into a daily note must use the vault it is told, not the
  active one. Crew's journal has to follow.
