# The calendar and daily notes

You are in another program and a thought comes up. You press `Ctrl+Alt+N` (you can choose another key), Drey comes to the front, today's note is open and a new line with the time waits for you. Next week you want to see what you wrote that day, and you click the date in the calendar. Where is that note, who creates it, and when?

## The idea

**A daily note is an ordinary note whose place says the day.** It lies at `daily/2026/09/2026-09-05.md`, in the folder set for daily notes. There is no diary database and no date field: the path is all Drey needs.

**Looking at a day creates nothing.** A click on an empty day opens a draft in a tab. The file appears when you save. Browsing through a month leaves no empty files behind.

**The hotkey creates the file at once**, because you pressed it in order to write.

**One template shapes every new day.** It is a note of yours, `daily.md` in the templates folder.

**A notes folder keeps your days together.** Without one, the note lies in the project that is open. With one, every new day lies in the notes folder, whatever project is open, and the notes a project already has stay there and are still found.

## Who takes part

```mermaid
flowchart TB
    CAL["Calendar<br/>panel"] --> CS["CalendarService<br/>month and dots"]
    CS --> VS["VaultService<br/>file tree"]
    CAL -->|click a day| DO["DocOpenService<br/>openDailyNote"]
    HK["CaptureHotkey<br/>system-wide key"] --> DM["DailyNoteManager<br/>main process"]
    DM --> VM["VaultManager<br/>writes the file"]
    DO -->|template text for a draft| DM
    HK --> DN["DailyNoteService<br/>window"]
```

| Component | Decides | Does not decide |
|---|---|---|
| `CalendarService` | which month shows and which days have a dot | what a click opens |
| `DocOpenService` | whether a day opens its file or a draft | how a new note looks |
| `DailyNoteManager` | the template, the placeholders and whether a file must be made | what is in front on screen |
| `CaptureHotkey` | whether the key is registered with the operating system | what the press does |
| `DailyNoteService` | that a new time entry starts after the hotkey | |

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

A note from before the notes folder opens as long as the notes folder has none for that day. After that the calendar opens the one in the notes folder, and Files and the search still show the other. A note from an older version that lies directly in the daily folder gets its dot too, and new notes always go into year and month. If you change the folder in Settings, the notes under the old folder are no longer seen as daily notes; Drey moves nothing.

A file that is there but cannot be read gives an error and no draft, so a draft cannot later overwrite it unnoticed.

## The template

`daily.md` knows `{{date}}`, `{{time}}`, `{{datetime}}` and `{{title}}`. Date and title are the day of the note, also when you open a day in the past. The time is the time of now. A workspace with its own templates folder brings its own template.

A note that a plugin creates leaves out a line that is only the time heading, so that no empty section opens.

If the vault has none, the first note that the hotkey or a plugin creates also writes a starter template for you to change. A draft from the calendar uses the same starter without writing it.

The creation is careful in one more way: if Drey cannot tell whether the note exists, or cannot read the template, it creates nothing. Guessing could replace a note that is there.

## The system-wide key

`CaptureHotkey` asks the operating system for the key when Drey has started and again after each change of the settings. If another program holds it, Settings says so, and Drey tries again at the next change. It works while Drey runs, also in the background, but not when it is closed.

```mermaid
sequenceDiagram
    participant Y as You
    participant H as CaptureHotkey
    participant M as DailyNoteManager
    participant N as DailyNoteService
    participant E as Editor
    Y->>H: Ctrl+Alt+N
    H->>H: bring the window to the front
    H->>M: today's note, create if missing
    M-->>N: its path
    N->>E: open it
    E->>E: add a heading with the time
```

The heading is added in the tab and not saved: you type and save as always. If the note already ends with an empty time heading, none is added, so pressing twice does not stack them. If the note could not be opened in front, nothing is added, so the heading cannot land in another note. Without an active vault, or when its folder or the notes folder is missing, only the window comes up. The note is then not made somewhere else.

A new day, whether from the calendar or at the start, opens with the caret on the empty line under its time heading, or at the end of a template without one (`dailyWritingPlace`). A note that exists keeps its place.

## At start

With *Open today's note at startup* switched on, Drey opens the day when nothing else claims the front: no restored tabs, no file handed over by the operating system, and no tab you opened while it was coming up.

## The Entry block

In any note, `/entry` inserts a time heading with a place for topic, text and tags. Its form is the file `entry.md` in the templates folder. Without that file a built-in form is used. `EntryTemplateService` reads the file ahead, when you change vault or folder and when files change, so the menu has it at once.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| Looking at a day writes no file | Browsing must not fill the vault | `daily-note.spec.ts`, `editor.service.spec.ts` |
| When in doubt whether a note exists, nothing is created | An existing note must not be replaced | `daily-note.spec.ts` |
| Paths of daily notes come from `dailyPathFor` and are recognised by `dailyDateFromPath` | Calendar, hotkey and plugins must agree | `daily.spec.ts` |
| A new day goes to the notes folder, and no old note is moved or copied | Your days would be spread over the projects again, or two files would claim one day | `notes-folder.spec.ts`, `daily-folders.spec.ts` |
| Plugins create a day through the same `DailyNoteManager` | One template, one place | *nothing* |

## Where a change goes

- Another layout of paths: `shared/daily.ts`.
- What a new note contains: `DailyNoteManager`.
- The panel: `Calendar` and `CalendarService`.
