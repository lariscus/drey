# The calendar and daily notes

You are in another program and a thought comes up. You press `Ctrl+Alt+N` (you can choose another key), a small slip opens over that program, you type, and the text stands in today's note with the time. Next week you want to see what you wrote that day, and you click the date in the calendar. Where is that note, who creates it, and when?

## The idea

**A daily note is an ordinary note whose place says the day.** It lies at `daily/2026/09/2026-09-05.md`, in the folder set for daily notes. There is no diary database and no date field: the path is all Drey needs.

**Looking at a day creates nothing.** A click on an empty day opens a draft in a tab. The file appears when you save. Browsing through a month leaves no empty files behind.

**An entry from the slip creates the file at once**, because you saved it.

**One template shapes every new day.** It is a note of yours, `daily.md` in the templates folder.

**A notes folder keeps your days together.** Without one, the note lies in the project that is open. With one, every new day lies in the notes folder, whatever project is open, and the notes a project already has stay there and are still found.

## Who takes part

```mermaid
flowchart TB
    CAL["Calendar<br/>panel"] --> CS["CalendarService<br/>month and dots"]
    CS --> VS["VaultService<br/>file tree"]
    CAL -->|click a day| DO["DocOpenService<br/>openDailyNote"]
    HK["CaptureHotkey<br/>system-wide key"] --> QC["QuickCapture<br/>the slip"]
    QC --> DW["DayEntryWriter<br/>adds the entry"]
    DW --> DM["DailyNoteManager<br/>main process"]
    DW -->|a tab with unsaved text| OD["OpenDocsBridge<br/>open tabs"]
    DW -->|otherwise the file| NM["NoteManager<br/>guarded save"]
    DM --> VM["VaultManager<br/>writes the file"]
    DO -->|template text for a draft| DM
    QC -->|open today's note| DN["DailyNoteService<br/>window"]
```

| Component | Decides | Does not decide |
|---|---|---|
| `CalendarService` | which month shows and which days have a dot | what a click opens |
| `DocOpenService` | whether a day opens its file or a draft | how a new note looks |
| `DailyNoteManager` | the template, the placeholders and whether a file must be made | what is in front on screen |
| `CaptureHotkey` | whether the key is registered with the operating system | what the press does |
| `QuickCapture` | what stands on the slip, and when it is given up | how the entry gets into the note |
| `DayEntryWriter` | whether the open tab or the file takes the entry | where the note lies |
| `DailyNoteService` | that a new time entry starts when the slip's link opens the note | |

## The calendar

The *Calendar* panel shows one month, or several side by side when it is wide. Its title picks month and year, and a button goes to today and opens today's note. The grid is one stop for the Tab key: arrow keys and Page Up / Page Down lead through it (`dayForKey`), and a month there is no room for is not drawn, so no key lands in it. A dot marks a day that has a note. The dots are not stored anywhere: they are worked out from the file trees of the notes folder and of the open project (`dailyFolders`), again whenever a tree or the folder setting changes. A day whose note lies in a project that is not open has no dot.

## Opening a day

```mermaid
sequenceDiagram
    participant Y as You
    participant O as DocOpenService
    participant V as Vault layer
    participant M as DailyNoteManager
    Y->>O: click a date
    alt already open
        O-->>Y: show that tab
    else the file exists
        O->>V: read it
        O-->>Y: the note
    else
        O->>M: text a new note would start with
        M-->>O: template, filled in
        O-->>Y: draft tab, no file yet
    end
```

Four places are tried in this order: the notes folder, then the open project, and in each the new place with year and month before the old flat one. The first note found opens. If there is none, the draft belongs to the notes folder. Without a notes folder only the open project is asked. A note in a project is never moved or copied.

A draft is no note yet. One that was opened in the project before you chose the notes folder is saved there (`DayDraftsService`), and an untouched one gives way when you open the day again.

A model names a day by a path, and usually guesses the open project. If the project has no note for that day, `vault_read`, `vault_edit` and `vault_write` work on the day in the notes folder and say so in their answer (`atDayNote`). If the conversation does not reach that folder, nothing is written.

A note from before the notes folder opens as long as the notes folder has none for that day. After that the calendar opens the one in the notes folder, and Files and the search still show the other. A note from an older version that lies directly in the daily folder gets its dot too, and new notes always go into year and month. If you change the folder in Settings, the notes under the old folder are no longer seen as daily notes; Drey moves nothing.

A file that is there but cannot be read gives an error and no draft, so a draft cannot later overwrite it unnoticed.

## The template

`daily.md` knows `{{date}}`, `{{time}}`, `{{datetime}}` and `{{title}}`. Date and title are the day of the note, also when you open a day in the past. The time is the time of now. A workspace with its own templates folder brings its own template.

A note that a plugin or an entry from the slip creates leaves out a line that is only the time heading, so that no empty section opens.

If the vault has none, the first note that quick capture or a plugin creates also writes a starter template for you to change. A draft from the calendar uses the same starter without writing it.

The creation is careful in one more way: if Drey cannot tell whether the note exists, or cannot read the template, it creates nothing. Guessing could replace a note that is there.

## Quick capture

`CaptureHotkey` asks the operating system for the key when Drey has started and again after each change of the settings. If another program holds it, Settings says so, and Drey tries again at the next change. It works while Drey runs, also in the background, but not when it is closed.

The key opens the slip: a window of its own (`SlipWindow`), on the screen where the pointer is. The main window stays where it is, and closing the slip gives the keyboard back to the program you were in. The slip is made at the first press and then only hidden, so that later presses find it ready. It ends with the main window.

```mermaid
sequenceDiagram
    participant Y as You
    participant Q as QuickCapture
    participant W as DayEntryWriter
    participant T as Open tab
    participant F as File
    Y->>Q: key, text, Ctrl+Enter
    Q->>W: add the entry
    W->>T: is the note open with unsaved text?
    alt yes
        W->>T: the entry as one more unsaved change
    else no
        W->>F: create if missing, guarded save
        F-->>T: a tab without changes reads it again
    end
    W-->>Q: done, or the reason why not
    Q-->>Y: closed and empty, or open with text and reason
```

**The entry goes to whoever holds the newest text.** Written past a tab with unsaved changes, it would end in a conflict at your next save. So the tab takes it, and nothing is saved in your name. If the note changes between looking and writing, nothing is written and `DayEntryWriter` looks again.

**The [page of a topic](topic-page.md#writing-on) uses the same writer** for what you type at its foot, with the topic in the heading. So does Pia when you have something noted from the phone (`DayEntryDesk`).

**The moment of saving counts**, for the day and for the time. A slip opened before midnight and saved after it belongs to the new day. Two entries in one minute are two sections.

**The text is kept outside the vault until it is saved** (`KeptSlip`): `quick-capture/text.txt` and `clipping.png` in the user data folder, plain like the copies of unsaved tabs. So closing the slip loses nothing, and neither does a restart.

**The picture comes from the system.** On Windows, the button starts the system's own function for a part of the screen, while the slip is out of sight, and `Clipping` waits for a new picture on the clipboard. It only reads there: the function puts the picture on the clipboard, as always, and a cancelled one leaves it alone. Other systems have no such function to call, and the slip has no button there.

Without a workspace, or when its folder or the notes folder is missing, nothing is written, and the slip says why. The note is not made somewhere else.

The link on the slip opens the note in the main window and adds a heading with the time, not saved. If the note already ends with an empty time heading, none is added. If the note could not be opened in front, nothing is added, so the heading cannot land in another note.

A new day, whether from the calendar or at the start, opens with the caret on the empty line under its time heading, or at the end of a template without one (`dailyWritingPlace`). A note that exists keeps its place.

## At start

With *Open today's note at startup* switched on, Drey opens the day when nothing else claims the front: no restored tabs, no file handed over by the operating system, and no tab you opened while it was coming up.

## The Entry block

In any note, `/entry` inserts a time heading with a place for topic, text and tags. Its form is the file `entry.md` in the templates folder: that of the notes folder if you have one, else that of the open workspace. Without such a file a built-in form is used. Quick capture reads it in the same order, and Settings opens the first of them. `EntryTemplateService` reads the file ahead, when you change vault or folder and when files change, so the menu has it at once.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| Looking at a day writes no file | Browsing must not fill the vault | `daily-note.spec.ts`, `editor.service.spec.ts` |
| When in doubt whether a note exists, nothing is created | An existing note must not be replaced | `daily-note.spec.ts` |
| Paths of daily notes come from `dailyPathFor` and are recognised by `dailyDateFromPath` | Calendar, quick capture and plugins must agree | `daily.spec.ts` |
| A new day goes to the notes folder, and no old note is moved or copied | Your days would be spread over the projects again, or two files would claim one day | `notes-folder.spec.ts`, `daily-folders.spec.ts`, `day-notes.spec.ts`, `daily-notes-folder.spec.ts` |
| The slip gives its text up only once the note or its tab has it | A thought that is gone is the one thing the slip must prevent | `day-entry.spec.ts`, `kept-slip.spec.ts`, `quick-capture.spec.ts` |
| An entry never replaces text, neither that of the file nor that of an open tab | You may be writing in the same note | `day-entry.spec.ts`, `quick-capture.spec.ts` |
| Plugins create a day through the same `DailyNoteManager` | One template, one place | *nothing* |

## Where a change goes

- Another layout of paths: `shared/daily.ts`.
- What a new note contains: `DailyNoteManager`.
- The slip: its page in `apps/quick-capture/`, its window and what it holds in `electron/quick-capture/`.
- The panel: `Calendar` and `CalendarService`.
