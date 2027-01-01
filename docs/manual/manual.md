# Drey: user manual

Drey is a workspace for your knowledge: notes as Markdown files in folders you own,
with links, tags, tasks, search and an editor that shows the finished text while
you write. It works without an account and without a network. If you like, a
language model can read the notes with you, inside Drey or from another program
over MCP; that part is switched off until you connect one.

The pictures show the dark theme on Windows and example notes. The program is in
English; your notes can be in any language.

**Contents**

1. [First steps](#1-first-steps)
2. [The window at a glance](#2-the-window-at-a-glance)
3. [Workspaces and files](#3-workspaces-and-files)
4. [Writing notes](#4-writing-notes)
5. [Daily notes and quick capture](#5-daily-notes-and-quick-capture)
6. [Tasks](#6-tasks)
7. [Tags and search](#7-tags-and-search)
8. [Templates and prompts](#8-templates-and-prompts)
9. [Pia](#9-pia)
10. [AI providers](#10-ai-providers)
11. [Tools and MCP](#11-tools-and-mcp)
12. [Git](#12-git)
13. [Diagrams](#13-diagrams)
14. [Pictures, PDFs, 3D models and Office files](#14-pictures-pdfs-3d-models-and-office-files)
15. [Tabs, columns and views](#15-tabs-columns-and-views)
16. [Terminal and web browser](#16-terminal-and-web-browser)
17. [Earlier versions and save conflicts](#17-earlier-versions-and-save-conflicts)
18. [Settings](#18-settings)
19. [Getting help](#19-getting-help)
20. [The most useful keys](#20-the-most-useful-keys)
21. [Where your data lives](#21-where-your-data-lives)
22. [Troubleshooting](#22-troubleshooting)

---

## 1. First steps

### Installing

**Windows** offers two files:

- `drey-<version>-setup.exe` installs Drey for your user account. You choose
  the folder. It also adds Drey to the *Open with* menu of `.md`, `.markdown`,
  `.mdx` and `.txt` files. Uninstalling it ends a running Drey Service first.
- `drey-<version>-portable.exe` is a single file you start directly. It
  installs and registers nothing, and it does not update itself.

The files are not signed yet, so Windows SmartScreen may show *Windows
protected your PC* at the first start. *More info* → *Run anyway* starts Drey.

**Linux** offers two files as well. They are built and get a short automatic
test, but far fewer people have used them than the Windows version:

- `drey-<version>.AppImage`: make it executable and run it.
- `drey_<version>_<architecture>.deb`: `sudo apt install ./drey_*.deb`.

Git features need [Git](https://git-scm.com) on your computer. Everything else
works without another program.

### Your first workspace

Drey keeps your notes in ordinary folders. A **workspace** is one main folder
for notes, plus any other folders you want beside it.

1. At the first start the middle of the window says *Drey needs a folder for
   your notes.* It has two buttons:
   - **Choose a folder…** takes a folder you have, one with Markdown notes for
     example, an Obsidian vault too. Your files stay as they are.
   - **New folder…** makes a new one.
2. The *New workspace* dialog opens. For a folder you chose, the **Name** is
   filled in. For a new one, enter a name: Drey makes a folder of that name
   under `%USERPROFILE%\Drey` (`~/Drey` on Linux). **Change… → Choose
   location…** puts it elsewhere.
3. Click **Create workspace**. The rest of the dialog can stay empty. If the
   folder you chose already holds a workspace, the button says **Open
   workspace**.

Drey then shows today's [daily note](#5-daily-notes-and-quick-capture) with the
cursor under the time: you can write at once, and `Ctrl+S` saves.

If your Git has access to the plugins of Lariscus, they stand below the two
buttons, each with *Install*. You can also install them later, in
[*All plugins*](#settings-panels-plugins).

As long as there is no workspace, everything that needs one, such as `Ctrl+N`
or a click on a day, opens the same dialog. Later you make more workspaces with
*File → New workspace…*. For a plugin of your own there is
[*New plugin…*](#a-plugin-of-your-own).

The folder may lie on OneDrive or another synchronized drive. There is no
database and no import: every note is a Markdown file that any other editor can
open too.

### Your first note

Press `Ctrl+N` for an empty note and start writing. `Ctrl+S` saves it; the first
time Drey asks for a name and a folder.

A few things worth trying right away:

- Click today's date in the **Calendar** for a daily note.
- Type `/` on an empty line for headings, lists, tables and templates.
- Type `[[` and the name of another note to link to it.
- Type `#` and a word to tag a passage.
- Press `Ctrl+P` to jump to a file by its name, `Ctrl+Shift+F` to search in all
  notes.
- Press `F1` to open this manual inside Drey.

### Folders Drey uses

Drey makes these folders when it first needs them, all but `attachments/` in the
main folder. For the first four you can choose other names and places in
Settings → [Workspace](#settings-workspace):

| Folder | What is in it |
| --- | --- |
| `daily/` | daily notes, in a folder per year and month |
| `templates/` | your templates, `daily.md` for new daily notes, `entry.md` for the entry block |
| `templates/prompts/` | skills and prompts for Pia |
| `chats/` | chats with Pia, one Markdown note each |
| `attachments/` | pictures and files you paste or drop into a note; the folder is beside that note |
| `.drafts/` | hidden: untitled tabs that were unsaved when Drey closed |
| `.drey/` | the workspace's own file and settings, and what Pia [remembers](#memory) |

Everything about the program itself (theme, shortcuts, connections) is kept in
your user data folder, not beside your notes. See
[Where your data lives](#21-where-your-data-lives).

### What is switched off at first

Your notes work without any of these. Switch on what you want in Settings:

- **Pia's model.** No language model is called until you turn one on.
  See [AI providers](#10-ai-providers).
- **The MCP server**, which lets another program read your notes. See
  [Tools and MCP](#11-tools-and-mcp).
- **Web search and web fetch** for Pia.
- **Terminal**, **Blender** and **Voice**, under *All plugins*.
- **The architecture of a project**, under *Architecture*. See
  [The architecture of a project](#architecture).

The only thing Drey does on the network by itself is ask GitHub at the start
whether a newer version exists. You can turn that off under Settings → *About*. If you
added [skills from GitHub](#skills-from-github), it also asks there for a newer version when you open
the settings of Pia.

---

## 2. The window at a glance

![The Drey main window](img/window-overview.png)

- **Title bar.** The menu button at the far left holds the *File*, *Edit*,
  *Selection*, *View* and *Help* menus (`Alt` opens it, `Alt+F` and its
  neighbors open one menu directly). Then come the back and forward arrows, the
  [views](#views) in the middle, and three buttons that show or hide the left,
  bottom and right dock.
- **Rail.** The narrow strip at the left edge. The **+** on top makes something
  new: a note, a diagram or a browser tab. Below it are actions of plugins and your
  [workspaces](#workspaces). *Help* and *Settings* are at the foot. Drag an
  action to reorder it; right-click → *Hide from rail* removes it, and *Reset
  rail* brings everything back.
- **Left dock.** *Calendar* and *Files* are open at first; *Source control*
  waits as an icon.
- **Middle.** Your documents, with a tab for each. The bar above a document
  shows its path, a disk while there is something to save, the reading and
  writing mode, and the `⋯` menu.
- **Right dock.** *Search* and *Tasks* are open and *Outline* is folded;
  *Backlinks* and *Pia* wait as icons.
- **Bottom dock.** Empty until you use it, for the Terminal for example.
- **Status bar.** Words and characters of the note, a download in progress, and
  whatever a plugin reports.

### Panels and docks

The icons at the top of a dock open and close its panels. Each view shows the
icons of its own panels; the others are behind the `⋯` after them. A dot on an
icon or on the `⋯` says that a closed panel has news. A panel opened from the
`⋯` keeps its icon until you close it. Right-click an icon → *Move behind ⋯ in
this view* takes it out of the row, right-click a panel in the `⋯` menu → *Keep
icon in this view* puts it there. On the keyboard, `Shift+F10` opens the same menu.

You can also:

- fold a panel to its header with its chevron,
- drag a panel by its header to another dock, or right-click the header to move
  or close it,
- drag the lines between panels, and the edge of a dock, to resize them.

**Search**, **Tasks** and **Pia** can also stand among your documents:
right-click the header → *Open as a tab*. *Back to the dock* in its header sends the panel
home.

`Ctrl+B` hides and shows the left dock, `Ctrl+Alt+B` the right one. When the
window gets too narrow, docks fold by themselves so that the text keeps its
room, and return when the window grows. What runs in a hidden panel goes on.

The **View** menu lists every panel; a check mark means it is on screen. *Reset
layout* there brings the current view back to the arrangement it opens with.

![The View menu](img/titlebar-view-menu.png)

### Back and forward

The arrows in the title bar walk through the documents you visited, like a
browser. `Alt+Left`, `Alt+Right` and the side buttons of a mouse do the same.
Going back to a closed note opens it again.

### Zoom and text size {#zoom}

`Ctrl +`, `Ctrl -` and `Ctrl 0` zoom the whole window between 50% and 300%.
Drey remembers the level. To make only the text larger, set *Text size* under
Settings → *Appearance*: it changes notes and chats and leaves the panels as
they are.

### Zen mode

`Ctrl+Alt+Z` hides everything but the document. Press it again to bring
everything back as it was. It works together with full screen (`F11`).

---

## 3. Workspaces and files

### Workspaces

A workspace has:

- one **main folder**, where new notes, daily notes, templates and chats go,
- any number of other **folders**: another notes folder, a project, a Git
  repository. They stay where they are on your disk.

One workspace is open at a time. Every workspace has a tile on the
[rail](#2-the-window-at-a-glance): its icon, or its initials in its color. Click
a tile to switch. The same list opens from the name of the open workspace in
Files and from the command *Switch workspace…*.

Each workspace remembers its open tabs and its panels. Switching asks about
unsaved tabs first. Nothing that runs is stopped: terminals keep running, and an
answer Pia is writing is finished in the chat it began in. A plugin
can mark a tile: a ring means something runs there, an orange dot that something
waits for you.

**New workspace…** is in the File menu, in the list of workspaces and in
Settings. Besides the name you can give an icon, a few words *About* it (Pia gets them as context) and more folders:

- **Add folder → Clone from URL…** clones a Git repository. Drey checks the
  address first; Files shows the progress. You can choose the folder name and
  the branch.
- **Add folder → Add folder…** links a folder where it is. The lock switches it
  to *Read only*.

You can add folders later under Settings → Workspace → the workspace →
*Folders*.

Pia prepares one from a chat: *Create a workspace for the training, with this
repository*. Her card shows name, folder and repository, **Create workspace**
makes it, and a click on the row below opens it.

**Read only** means that Drey changes nothing in the folder: not the editor, not
Pia, not a connected program. Use it for an archive or for documents
of somebody else.

**Share or move a workspace.** The workspace describes itself in
`.drey/workspace.md` in its main folder: name, icon, color, folders, access.
Where a folder lies on your computer is not in that file. On another computer,
choose Settings → Workspace → **Add workspace…** and pick the main folder. If
the workspace is described in a Git repository, Drey offers **Clone all** for
the repositories that are missing.

**A folder that is gone.** A folder that is not on this computer, or that you
moved outside Drey, is grey in Files and offers **Locate…**. Choose the new
place and the folder keeps its settings and the earlier versions of its notes.
If Drey is not sure that it is the same folder, it asks.

**Without a workspace.** If you prefer to work without workspaces, Drey also shows
single folders (*File → Add folder…*).
They are listed until you create your first workspace; from then on Drey opens
workspaces. The folders themselves are not changed: add each one you still want
to a workspace.

### Notes beside every project {#notes-folder}

![The notes folder standing above the open project in Files, with three workspaces on the rail](img/notes-folder.png)

Daily notes and general notes often have nothing to do with the project you have
open. Choose a **notes folder** for them, with the book button in the head of
Files or under Settings → Workspace → *Notes folder*. It then stands on top of
Files as **Notes**, whatever workspace is open. The open workspace follows
below; its name is the switcher, and the arrow before it folds it away.

- New daily notes and quick capture go to the notes folder. Daily notes you
  already have are not moved.
- Search, tags, tasks, links and Pia see the notes folder and the open
  workspace, never the other workspaces.
- Its tabs stay open when you switch workspaces.
- **×** in Settings stops using it. The folder and its notes stay as they are.

### Files

![The Files panel](img/panel-files.png)

The main folder's notes are at the top of the tree; each other folder follows
with its own name. A Git repository shows its branch.

- **Open** a file with a click. *Open in new tab* is in the right-click menu.
- **Create, rename, delete**: right-click a file or folder. Right-click the head
  of the panel, or the empty space below the tree, for the top level. You type
  names in place. Deleted files go to the recycle bin.
- **Move**: drag files and folders. Drop them on the empty space below the tree
  for the top level.
- **Copy** (`Ctrl+C`) also puts files on the system clipboard, so you can paste
  them in File Explorer. *Paste* in the menu copies them into the folder you
  clicked. Pasting files from File Explorer into Files does not work; drag them
  into a note instead.
- **Link**: drag a file into a note. A note becomes a `[[link]]`, a picture or
  PDF is embedded, any other file gets a link.
- **Open as a tab**: drag a file onto the tab bar.

The row of a **Git repository** shows its branch, and a right-click on one of its
files compares, shows the history or discards changes: see
[Git in the Files panel](#git-in-the-files-panel).

![A folder's context menu](img/panel-files-context-menu.png)

**Links follow.** When you rename or move a note, Drey offers to update the
links to it, and moves attachments that only this note uses. You can set this to
*Always* or *Never* in Settings → [Workspace](#settings-workspace). In a large
workspace the check takes a moment; the line under the head shows its progress,
and its × cancels the rename.

### Files from outside

- **Office documents** (`.docx`, `.xlsx`, `.pptx` and similar) open in their own
  program, not in Drey. Dropping one into a note copies it to `attachments/` and
  links the copy; hold `Alt` to link the original instead.
- **Text files from anywhere** on your disk can be opened with Drey, for example
  by *Open with* in File Explorer. They open as a pinned tab, are saved where
  they are, and close with Drey.

### Changes by other programs

Drey does not watch your folders by default. After another program changed
files, choose *Refresh* in the menu of the Files head. Or switch on *Watch for
external changes* in Settings → [Workspace](#settings-workspace).

If a file changed on disk while you have it open, Drey never overwrites it
silently: see [Save conflicts](#save-conflicts).

### What a language model may read {#access}

![The access card of a workspace with its Allow, Private and Deny lists](img/access-card.png)

Every workspace has an access card in its settings: Settings → Workspace → the
workspace → *Pia access*. It decides which folders Pia and
connected programs may read:

| List | Meaning |
| --- | --- |
| **Allow** | every model you connected reads it |
| **Private** | only a model connection you trust with private folders reads it |
| **Deny** | no model reads it |

**A folder on no list counts as *Allow*.** Put a folder on *Private* or *Deny*
before you use a hosted model, if it holds something the provider must not see.
*Mark private* in a folder's right-click menu is a shortcut; the folder then
carries a small lock.

- You decide which connection is trusted: *May read private folders* under
  Settings → *AI model*. It is off until you switch it on, and goes off
  again when the provider, the address or the key changes. Models whose name
  ends in `:cloud` or `-cloud` never count as trusted, because a local server
  only passes them on.
- **The lists hold for changes too.** No model writes, moves or deletes anything
  in a *Deny* folder, and only a trusted connection does in a *Private* one. A
  move out of a *Private* folder is always asked. What you do yourself is never
  restricted.
- **A chat that read something private stays private.** It continues only
  on a trusted connection, does not use the web or your MCP servers, and asks
  before it changes anything outside a *Private* folder.
- **Text from others.** Saved web pages or mails can contain instructions that a
  model takes for yours. Mark such a folder with *Mark as text from others* in
  its right-click menu, or on the card *Text from others* of the workspace. Once
  a chat has read from it, from the web or from one of your MCP servers,
  Drey asks before Pia makes, moves or deletes a note or writes a comment, even
  if you allowed that without a question, and says what was read. It also asks
  before a change of a file that is read as an instruction later: `AGENTS.md`,
  `CLAUDE.md`, `SKILL.md`, templates and prompts, and folders whose name begins
  with a dot. Any other note is changed at once. A page can talk Pia into a
  wrong edit, so look at the line under the answer: it names the note, and *Undo*
  takes the change back. Drey also asks before it changes a property in Blender.
  A new chat starts without this.
  A single note that you move out of the folder loses the mark. Pictures that
  Blender renders are saved without the question, and what stands in the open
  Blender scene is not counted.
- **Programs connected to Drey's MCP server** never read *Private* or *Deny*
  folders.
- **Keys and credentials** (`.env` files, key files and the like) are never read
  by a model, whatever the lists say. Add patterns of your own under *Repository
  tools → Never read*, one per line, for example `*.sql`.
- A mark follows its folder when you rename or move it in Drey. If you rename it
  outside Drey, the card says *Folder not found*: add the folder again under its
  new name.
- If Drey cannot read the workspace file, no model reads that workspace until
  the file is repaired. The settings page says what is wrong.

---

## 4. Writing notes

### Three modes

The mode button at the right end of the bar above a note switches between:

- **Live Preview** (the default). You write in the finished-looking document.
  Markdown marks show only where the cursor is; tables, pictures and diagrams
  are drawn and show their source when you click into them.
- **View**. For reading; a click changes nothing.
- **Source**. The plain Markdown text, with every mark visible.

In Live Preview a link opens with `Ctrl`+click, in View with a plain click.

![The mode menu](img/editor-mode-menu.png)
![Source mode](img/editor-source.png)

### Formatting

You can type Markdown, or use one of these:

- **The slash menu.** Type `/` on an empty line, then a few letters: headings,
  lists, table, code block, callout, footnote, math, link, emoji, a diagram.
  *Entry* inserts a heading with the time, *Template…* one of your
  [templates](#8-templates-and-prompts).
- **The `⋯` menu** in the bar above the note, under *Formatting*.
- **The formatting toolbar.** It is hidden at first; `Ctrl+F1` pins it into the
  bar and hides it again.

![The slash menu](img/slash-menu.png)
![The … menu](img/editor-more-menu.png)

`Ctrl+\` clears the formatting of the selection.

**Callouts** are boxes with an icon and a color. Write `> [!note]` and the text
below it, each line starting with `>`. Other kinds are `tip`, `info`,
`warning`, `danger`, `success`, `question`, `example` and `quote`. `> [!note]-`
starts folded; a click on the title folds and unfolds it.

**Colored text** is written `[text]{.red}`. The colors are red, orange, yellow,
green, blue, purple and muted. *Text color* in the toolbar or the `⋯` menu
writes it for you. Other programs show the brackets as plain text.

**Math** is written `$…$` in a line, or between two lines with `$$`.
**Diagrams** as text: a code block with the language `mermaid` or
[`plantuml`](#plantuml) is drawn in the note, and one with the language
[`map`](#map) shows places on a map.

**Code** in a code block with a language (` ```python `) is colored by meaning,
and so are code files you open in a tab. Settings → *Appearance* → *Code colors*
offers a vivid and a muted set.

### Tables

Click a cell in Live Preview to edit it. `Tab` and `Shift+Tab` go to the next
and the previous cell, `Enter` to the cell below; `Tab` in the last cell adds a
row. `Escape` drops the change.

A table wider than the text scrolls sideways. **Show wider**, among the buttons
that appear over the table, lets it reach into the free room on both sides, as
far as it needs; the same button puts it back to the text width. The note itself
does not change. The button is grey when the table already fits or there is no
room beside the text.

- Right-click a table to insert or delete rows and columns, or to copy the
  table.
- Drag over cells to select them; `Ctrl+C` copies them so that Word or Excel
  paste a real table.
- A cell that starts with `=` is a formula. `=SUM(Effort)` adds up a column,
  `=Hours*Rate` calculates in the row. `AVG`, `MIN`, `MAX` and `COUNT` work too.
  Name a column by its header (`[Due date]` in brackets when it has spaces) or
  by its letter. The note keeps the formula, the preview shows the value.
- A column headed `ID`, `#`, `No` or `Nr` with whole numbers numbers new rows by
  itself.

### Links between notes {#links}

- `[[Note name]]` links to a note. Drey suggests names while you type. A link to
  a note that does not exist is pale and dotted; following it creates the note.
- `[[Note#Heading]]` jumps to a heading, `[[Note|other words]]` shows other
  words.
- `[[paper.pdf]]` opens a file; `![[paper.pdf#page=3]]` shows the PDF in the
  note, at page 3.
- Ordinary Markdown links work as well: `[costs](Plan.md#Costs)`.

A link is looked for in the folder of the workspace it stands in. To search the
other folders of the workspace too, switch on *Links* for that folder in
Settings → [Workspace](#settings-workspace). A link that finds nothing in the
notes folder is looked for in the open workspace, and the other way round.

The **Backlinks** panel in the right dock lists every note that links to the
open one. The **Outline** panel shows its headings; click one to jump there.

![The Backlinks panel](img/panel-backlinks.png)
![The Outline panel](img/panel-outline.png)

### Small helpers

- **The right-click menu** acts on what you clicked: text, table, link or
  picture.
- **Find in the note**: `Ctrl+F`.
- **Fold a section** with the arrow that appears beside its heading.
- **Line numbers**: `Ctrl+G`. Notes and code files remember the choice
  separately.
- **Move lines** with `Alt+Up` and `Alt+Down`; `Ctrl+L` selects the line.
- **Spelling** is checked while you type, in English and German out of the box.
  A new installation starts in German on a German system, in English otherwise.
  A heading or another short line is checked in the language of the note around
  it. Click a marked word for suggestions. More languages: Settings →
  *Spelling*.
- **Export as PDF…** is in the `⋯` menu.

### Comments {#comments}

Comment on a passage without changing the note: select it and choose **Comment**
in the right-click menu, or press `Ctrl+Alt+M`. `Enter` saves the comment,
`Shift+Enter` starts a new line, `Esc` in an empty field drops it.

Comments stand as cards beside the text, or below the paragraph when the window
is narrow. Click a card to open it and to jump to its passage. In a card you can
**Reply**, **Resolve** (the card leaves; *Show resolved* brings it back) or
delete it under `⋯`.

The comments button in the bar above the note counts the open cards. Its menu
sets how much you see (*Simple markup*, *All markup*, *Hidden*), opens all cards
and shows resolved ones.

What Pia proposes stands in the text; see
[Changes Pia proposes](#suggestions). Comments you wrote are not sent
to it by themselves: the send button beside the comments button sends all new
ones at once, and Pia answers in each card.

Comments are saved beside the note in `<note>.md.review.yaml`, an open format
(MRSF) that some other editors read too. The file moves and is copied with the
note, and Files does not list it. If a commented passage is deleted, its card
stays, marked *Detached*.

### Saving {#saving}

`Ctrl+S` saves the note, `Ctrl+Alt+S` all of them, `Ctrl+Shift+S` saves under
another name. Drey writes only what you typed: it does not add a header
(frontmatter) to your notes. If a note already has an `updated:` field, saving
renews it.

The text before each save is kept for a while on your computer; see
[Earlier versions](#17-earlier-versions-and-save-conflicts).

---

## 5. Daily notes and quick capture

![The calendar and today's daily note](img/panel-calendar.png)

- Click a day in the **Calendar** to open its note. A dot marks days that have
  one. *Today* appears when the pointer is on the calendar's head; the arrows
  and the month name move through the year.
- With the keyboard, `Tab` reaches the calendar once. The arrow keys move by day
  and week, `Page Up` and `Page Down` by month, and `Enter` opens the note.
- When no tabs from last time come back, Drey opens today's note at the start.
  Nothing is saved until you type. Switch it off in Settings → *Daily notes*.
- The notes are saved as `daily/<year>/<month>/<date>.md`, for example
  `daily/2026/12/2026-12-24.md`.
- With a [notes folder](#notes-folder), new daily notes go there. A click on a
  day opens the note in the notes folder; if there is none, the one of the open
  workspace.

**Your own layout.** New daily notes are made from `templates/daily.md`. Drey
writes a simple one the first time; change it like any other note. The
placeholders `{{date}}`, `{{time}}`, `{{datetime}}` and `{{title}}` are filled
in.

**Quick capture** is the slip of paper beside the keyboard. Press `Ctrl+Alt+N`
in any program while Drey is running: a small window opens over it. Type what
came to your mind and press `Ctrl+Enter`. The text stands at the end of today's
note, under the time of saving, and you are back in the program you were in. A `#` and
letters suggest your tags: `Enter` or `Tab` takes the marked one, and `Esc` closes
the list.

- `Esc` closes the slip and keeps the text. It is there again the next time, also
  after a restart, until you save it.
- On Windows, *Clipping* starts the Windows function for a part of the screen.
  The picture then stands on the slip and is saved with the entry, in
  `attachments` beside the note. It also stays on the clipboard, in place of what
  was there. `Esc` cancels the clipping and changes nothing.
- If the note is open in Drey with unsaved changes, the entry joins them, and you
  save both with `Ctrl+S`.
- If the entry cannot be saved, the slip stays open and says why.
- *Open today's note* brings Drey to the front with a new section for the time.
  What stands on the slip stays there.

You can change the keys in Settings → *Keyboard shortcuts*.

**From the phone.** On a phone paired with Crew, tell Pia *Note: clear up the licence question, by Friday*. The entry
stands at the end of today's note, as a task with its date if it is something to do. What is not in your own words, such
as the opening hours from a web page, waits there for your click.

**The entry block** is the form of such a section: a heading with the time, and
the text under it. `/` → *Entry* inserts it anywhere. To change its shape, open it in Settings → *Daily notes* →
*Entry block*; it may also use `{{tags}}` and `{{content}}`. With a
[notes folder](#notes-folder), the file lies there and counts for every project.

---

## 6. Tasks

Every line `- [ ] …` is a task, and so is a line with the tag `#task`. A task can
carry a due date, a reminder and a priority, in the form Obsidian uses:

```markdown
- [ ] Clarify image rights with the editor 📅 2026-10-14 ⏫
- [ ] Call the garage ⏰ 2026-10-14 17:00
```

🔺 is the highest priority, ⏫ high and 🔽 low. You need not type them: write
`due`, `remind` or `prio` on a task line and choose from the list. In the note they show as
small badges; click one to change it. `Ctrl+Enter` marks the task under the
cursor as done.

![The Tasks panel](img/panel-tasks.png)

**All tasks in one list.** The **Tasks** panel stands in the right dock, below
*Search*.

- The field at the top filters by words and `#tags` while you type.
- *Note*, *Folder* and *Workspace* choose where the tasks come from. *Folder* is
  the main folder, with the notes folder if you have one.
- The icons beside them show tasks that are done, and sort by due date, file or
  priority. By due date the tasks stand in groups: *Overdue*, *Today*, *Later*
  and *No date*. Click a group to fold it.
- `⋯` chooses which lines count: checkboxes, lines with `#task`, or both.
- Click the box to mark a task as done, right in its note. Click the text to go
  there.

**Reminder at a time.** A task with ⏰ sends a notification at that time; click it
to open the note at the line. Drey must be running: what falls while it is closed
or the computer sleeps comes afterwards, with the time it was due. Change the time
in the note, or mark the task as done to end it. You can also ask Pia: *Remind me
at 17:00 to call the garage*. She writes the line into today's daily note, or into
the note you name.

**Once a day** a notification counts the other tasks that are due or overdue.
Switch it off in Settings → *Tasks*.

---

## 7. Tags and search

### Tags

Write `#tag` anywhere in a note. A tag belongs to the section it stands in, so
one note can hold several topics. Slashes group tags: `#project/relaunch`. Drey
suggests tags you already use. Pia sets tags too, in what she
[writes for you](#changes).

### The page of a topic

![The page of a topic](img/topic-page.png)

`Ctrl`+click a tag to open its page: everything you wrote on it in one tab. In
reading view a plain click is enough.

- At the top stand the open tasks. Click the box to mark one as done, right in
  its note. It stays there, struck through, until you open the page again.
- Below stands every section with the tag, the newest first. Click the date to
  open the note there. Notes that are no daily notes stand in the same list: the
  date is the one in the heading, else the note's `updated:`, else the last
  change of the file. Hold the pointer over it to see which.
- At the foot you write on. `Ctrl+Enter` adds the text to today's note, with the
  time and the tag. If you close the tab before, the text is still there when you
  open the page again.

A long section is cut; the line below it opens the rest. With more than 30
sections the page is grouped by month, and older months are folded. If the notes
change while the page is open, a button to refresh appears at the top right.

The magnifier leads to the same tag in the [search](#search). A right-click on a
tag offers both.

### Manage tags

Settings → **Tags** renames and merges tags in all notes, after a preview, and
gives colors to groups of tags. Three groups have a fixed meaning you can use if
you like: meetings (`#m/…`), people (`#p/…`) and topics (`#t/…`). You can change
these letters there and add a description to each group.

### Search

![The Search panel](img/panel-search.png)

`Ctrl+Shift+F` opens the **Search** panel. Type words, tags, or both. Matches
appear while you type, from two letters on; `Enter` searches at once. They are
grouped by note, with the heading and two lines of text. A click opens the note
at the matching line.

In the row below the field you choose:

- **Where to look**: *Note*, *Folder* (the main folder, with the notes folder if
  you have one) or *Workspace*,
- `Aa` *Match case*, `ab` *Whole word* and `.*` *Regular expression*,
- **Replace**, the last icon.

Accents make no difference: `cafe` also finds *Café*. Only a regular expression
tells them apart. The quick switcher, the filter fields, the lists that open
while you type and the search in a terminal compare the same way. Search, the quick switcher, the lists of
notes that open while you type and Pia's search also read umlauts and `ß` written
out: `Ueberweisung` finds *Überweisung*, `Straße` finds *Strasse*.

Search and Pia's search in your notes also find other forms of a German or
English word: `Rechnungen` finds *Rechnung*, `Häuser` finds *Haus*, `companies`
finds *company*. They stand after the notes that hold the word as you typed it.
Drey goes by the ending, so it misses irregular forms such as *mice* for `mouse`.
*Match case*, *Whole word*, a regular expression and words in quotation marks
look only for what you typed, and so does the list while **Replace** is open.

`⋯` in the header has *Include chats*, to find chats with Pia
too, and *Export results to a note*.

With the keyboard, `Down` goes from the field into the list and `Enter` opens
the match. `Left` and `Right` fold and unfold a note. `Esc` leads back.

In a Git repository, files that Git ignores are not searched. If a folder could
not be read, the panel names it.

### Replace

Click the **Replace** icon and type the new text. Each match shows the old words
crossed out and the new ones beside them. What is marked is what changes. The
button beside a note replaces only there, *Replace all* everywhere in the list.

In the scope *Note* the text changes at once, `Ctrl+Z` takes it back, and saving
is left to you. In a folder or the workspace, you first see which notes change;
click one to see its lines:

![The replace-all confirmation](img/dialog-confirm-replace.png)

Replace works in notes (`.md`), not in code files. Only what you saw changes: a
note that got another text meanwhile is left alone and named, and so is one that
could not be read. While the index is still being built, *Replace all* is greyed.

---

## 8. Templates and prompts

**Templates** are Markdown files in the `templates/` folder; use subfolders as
you like. `Ctrl+T` opens the picker with a preview, and `Enter` inserts the
template at the cursor. `/` followed by the name of a template works too.
`{{date}}`, `{{time}}`, `{{datetime}}` and `{{title}}` are filled in.

**Prompts** are texts you send to Pia again and again. They are
Markdown files in `templates/prompts/`: a title, a description and the prompt.

```markdown
# Meeting summary
> Decisions and open points of the attached note

Summarize the attached note. List the decisions first, then the open points
with the person who takes care of them.
```

Type `/` at the start of Pia's message field to choose one. Drey puts
the text into the field; you can change it before you send it.

**Skills** are texts Pia may also use by itself; see
[Your skills](#your-skills).

If a workspace has no prompts folder when Drey starts, Drey writes two files
into its main folder: `templates/prompts/structure-note.md` and
`templates/prompts/autotag.md`. *Structure note (lossless)* brings order into a
raw note without adding or dropping anything, and *Autotag* suggests tags. They
are yours to edit or delete; deleted, they do not come back.

### Your skills {#your-skills}

A *skill* is a text that says once how you want a kind of request answered: a
report with a list of sources, the plan for a trip. When a request fits, Pia reads the skill by itself and answers that way.

**Making one.** Say so in a chat, for example *Create a skill for reports, with a
list of sources*, or press **New skill** in Settings → Pia → *Skills*. A
first draft opens beside the chat. Go on talking for as long as you like, or type
into it. The draft has no effect yet. Make a skill in a chat without the web:
after [text from others](#access) Drey asks before each change of the draft.

**Putting it into use.** The line above the text has two buttons:

- **Try in a new chat** opens a chat that uses the draft, and only that chat.
- **Use this version** puts the text you see into use, and it stays in use,
  whatever happens to the file, until you press again. The line then says
  *changed since*, and the bar compares with the version in use. If the view
  hides a part of the text, such as a comment or where a link goes, the tab shows
  the source first; look at it and press again.

**Files beside it.** A table, a template or a small program can lie in the folder of the
skill, beside `SKILL.md`. The line names them, a click opens one, and they go into
use with the text. Agents read them; Pia reads the text alone. Text files up to 1 MB
count, no links and no hidden files. A picture, a file that is too large or one
that no model may read stands in the line in grey, and its tooltip says why it
does not go along.

No model and no program can press this button. If text from others went into the
draft, the line says so before you press. On another computer that gets the file
by sync, press once more. A skill has 20,000 characters at most, which is what a
model reads of one.

**Which skill is taken.** With each message Pia sees the name and the
line *Used for* of each skill in use, 200 characters at most. That line decides:
say in your own words for which requests the skill is meant, and what it is not
for. Pia helps to sharpen it. Often one skill fits, sometimes two, never
more than three. The folded line above the answer names those she was given, and
the details of the answer open them. If none fits, she answers as always.

**Choosing one yourself.** Type `/` and the name. The skill becomes a chip on the
message, and its text goes along for certain, also with a model without tools. The
text of a prompt goes into the field instead.

**All your skills** are in Settings → Pia → *Skills*, together with your
prompts. Switch a skill off in the column *Pia*, and she uses it
only with `/`. The column *Agents* names the profiles of Crew that have the
skill; you give it to one in the profile. A skill that is off for Pia can be on
for an agent. With Pia switched off, your skills stay here for the agents.

About 2,400 characters of such lines go along in all. Of the
skills behind that Pia sees the name alone, and the list says so; a name that
tells what the skill is for is then enough for her to take it.

A skill is a file `templates/prompts/reports/SKILL.md` in the notes folder, or in
the workspace's main folder. Drey reads both; of two with one name the workspace's
is used. If you delete the file, the skill is out of use. One in a
[private](#access) folder is shown only to models that may read private notes, and
a chat that reads it becomes private. Agents never get it, whatever the profile says.

#### Skills from GitHub {#skills-from-github}

Press **Add from GitHub** above the list and type the address of a public repository, for example
`github.com/acme/skills`. It can also name a folder in it, a branch or a version:
`github.com/acme/skills/tree/v1.4/testing`. **Show skills** fetches all skills there, and Drey shows
you each text with its folder and each file beside it. Read them: such a text tells Pia and your agents what to do. Nothing of it
counts until you press **Agree and add**. What Drey leaves out, such as pictures, links and files over
1 MB, stands at the end with the reason.

The list then names the source and its version. When a newer one is out, it says so, and **Show changes**
shows what is different. The version you agreed to stays in use until you agree to the new one, also when GitHub cannot be
reached or the repository is gone. **Open** shows the text again, and **Remove** there takes away all
skills of the source.

#### Skills of a plugin

A plugin can bring skills of its own; the list names the plugin. Its agents have them at once. Before Pia
uses one, Drey shows you the text, and **Agree and switch on** gives it to her. A skill of more than 20,000 characters is too
long for her, and its switch stays grey.

A skill gives no permission: the web, what is asked first and which folders are
open stay as you set them.

---

## 9. Pia

![A chat in Pia's panel](img/assistant-chat.png)

Pia is the assistant in Drey: a chat with a language model beside your notes. She can read
them, answer questions about them and change them. To use her, connect a model first (see
[AI providers](#10-ai-providers)), then open the **Pia** panel with its
icon in the right dock.

You can give her another **name** in Settings → Pia → *Name*. It stands in chats, comments and
buttons, and she answers to it. Comments she signed with another name
remain her own. In a note, `!` and this name mark an [errand](#errands).

**Switching her off.** The switch *Pia* on the same page turns her off completely, at once: the panel,
her shortcuts and buttons, reading aloud and dictating in the chat, errands, schedules and what she says by herself. No model
is asked for her any more. A running answer ends. Your notes, search, git, web tabs, drawings and the
[MCP server](#mcp-server) stay as they are. Your chats and her memory stay as files; the page says where,
and the same switch brings her back. *Speaks by herself* turns off only what she says
[without being asked](#plugin-abilities); the answers to what you asked for still come.

### Asking

Type into the field at the bottom and press `Enter`; `Shift+Enter` starts a new
line.

- **The open note goes along.** A chip above the field shows it; its × leaves it
  out of the next message. A short note is sent whole. Of a long one Pia is
  told the name and size, and she reads what she needs, unsaved changes included;
  you see each read in the answer. Attached notes work the same way.
- **A selection goes along too.** Select text in the note, and the chip
  *Selection · n lines* appears. Pia then knows which passage you
  mean.
- **Attach more** with `@` and the name of a note, with the paperclip, or by
  pasting or dropping a picture. Files from your computer are copied into the
  workspace.
- **Skills and prompts** are listed when you type `/`; see [Your skills](#your-skills).
- **The model** can be changed in the menu under the field, for this chat. **Effort** in the same
  menu says how much the model thinks and writes: *Low*, *Medium* or *High*. *Default* is
  the level of the [profile](#profiles). At *Medium*, reviews and concepts still get
  *High*. A level you pick holds for that chat. Models without such a setting show no levels; for
  a local or OpenAI-compatible server a level is sent only once you pick one.
  A plugin can add models to this menu, such as *Sonnet 5.5 · Claude Code*. A
  greyed one cannot be used now; the line below it says why, or what a model
  cannot do.
- **The microphone** starts Windows voice typing (`Win+H`). Your Windows
  settings decide where the speech is recognized. The button exists on Windows
  only. With the plugin Voice, Drey can [listen itself](#dictating).

While the answer is written, the send button becomes **Stop**; `Esc` in the
field does the same. What you type and send meanwhile waits for its turn.

A code block in an answer has its own copy button. Characters you could not see,
such as marks that turn the reading direction, are shown there as codes
(`\u202e`) and copied like that.

Under an answer you find *Copy*, *Retry*, *Insert into note*,
[*Save as note*](#reports) and *Details* (the three dots), which opens the time, the
model, the duration and the token counts. **Replay from
here** under a question of yours removes that question and everything after it
from the chat and puts the question back into the field, so that you can change
it.

The small ring before the model's name shows how full the model's context window
was at the last answer; a click shows what filled it. The ring changes its
colour when older messages no longer fit and were left out. A new chat then
gives you the whole window again.

Above an answer, folded lines show what the model thought, if it reports that,
and what it did: which notes it read, what it searched for. Open a line for the
details.

### Chats

The head of the panel names the chat. **Chat history** lists all chats, newest
first; **+** starts a new one. The panel keeps the chat while you move through
your notes. If the open document has chats of its own, a line at the top offers
to open the latest.

Chats are ordinary notes in the `chats/` folder. Pia gives each a
short title; a title you wrote is kept. Moving a chat out of the folder takes it
off the list.

![The chat picker](img/assistant-chat-picker.png)

A long chat does not fit into the model's memory forever: when it gets too long,
the oldest messages are no longer sent. They stay in the note. A line in the chat
shows from where on she still reads.

Pia can look things up in your earlier chats, and in the beginning of a long one.
Just ask: *What did we say about the ferry to Crete?* She names the chat and the
day. A chat that read a [private folder](#access) stays closed to a model that may not
read private notes; she then says how many chats she did not search. She looks into the chats
of the open workspace: for a chat you had elsewhere, open that workspace first.

### What she remembers {#memory}

Say something that will still hold next week, about yourself or about the project: *I never work on
Fridays*, *the acceptance is on 15 January*. Pia keeps it for later chats, also when you do not
ask for it. A row under the answer shows your sentence word for word, and **Undo** takes it back.

- **Corrections.** Say what holds now: *the acceptance is on 29 January now*. The new line is kept, and
  a card shows **Old** and **New**: press **Replace** or **Keep both**. After *Replace*, **Undo** brings the old
  line back.
- **Forgetting.** Say *forget that about the test device*. A card shows the line, and it goes when you press
  **Forget**, again with **Undo**.
- **When you are asked.** If you did not type the words yourself, for example a mail you pasted or a prompt from the `/` menu, or the chat read a web page or another
  [text from others](#access), nothing is kept until you press **Keep** on the card.
- **Private.** What you say in a chat that read a private folder is marked *Private*. Only a model that may
  read private folders gets it.

What is about you goes along in every chat, in every workspace. Of the project Pia sees the
titles and looks up the rest when she needs it. Lines do not run out: an old one stays until you
correct or delete it. Only when a project holds more than 50, the ones that were used least may make room, and
never one in your own words.

Settings → Pia → **Memory** lists everything, about you and about the open project. There you
change a line, delete it, and bring back what was deleted or replaced. What waits for your word stands above it under
**Save to memory?**, for example when an agent says that a line about the project is wrong: **Keep** puts the new
line in the old one's place, **Drop** lets it go.

### Profiles {#profiles}

![A profile](img/settings-assistant-profile.png)

A profile is one way Pia works for you: a proofreader that is quick and changes
nothing but spelling, a researcher that may use the web. Settings → Pia → **Profiles**
lists them. **New profile** makes one, and a click on a row opens it:

- **Name** stands in the menu of the chat and above its answers.
- **Model** is the one connected in Settings → *AI model*, or one of its own from
  the same provider or a plugin.
- **Effort** and **Instructions** say how she works. The instructions are added to what
  every profile is told.
- **Rights** say how she may change [notes](#11-tools-and-mcp), whether she may use the web, and which
  plugins and plugin folders she may use. A new profile may use none of them until you
  switch them on.

In the chat, the menu under the field picks the profile, once there is more than one. The
next message goes to it, in the same chat. Model and effort can be changed there for the
chat, rights only in Settings. An answer that is being written ends with the profile it
began with; if you take a right away meanwhile, what needs it stops, and the answer goes on.

One profile is the **default**: it answers in new chats, comments, reviews and errands. It cannot
be deleted; make another one the default first. A chat keeps its profile, also when you make another
one the default. If you delete the profile of a chat, nothing answers there until you pick another
one. All profiles share the [memory](#memory), and what a chat has read
of private folders or from others still counts after a change of profile.

If the model of a profile cannot be reached, for example because another provider is
connected, the profile says so and answers nothing until you choose another model. A model you picked
in a chat belongs to its provider in the same way.

### Having answers read aloud {#voice}

The **Voice** plugin reads an answer aloud while it is written, in German or
English. It is off at first: switch it on in Settings → *All plugins* and
restart Drey.

Then [install](#settings-voice) German, English or both, or one voice for both.

- The loudspeaker in the message field switches reading on and off; crossed out,
  it is off. Switched on in the middle of an answer, it reads that one from its
  start. While it reads, it shows a small square: a click silences this
  answer, not the next one. The command *Read answers
  aloud, or stop reading* does the same; you can give it a key.
- Point at a grey loudspeaker to see what is missing; a click opens the settings.
- A new message, *Stop*, another chat or closing the chat ends the voice at once.
- Code is announced, not read. Of a table you hear the columns and the number
  of rows, of an address only the site.
- In a German answer, common English words such as *Merge* are put so that
  a German voice says them right.

The program runs only while it speaks, and without access to the network. Nothing
that is spoken leaves your computer.

### What Pia can read

She looks for what she needs in the open workspace and the notes folder: she lists
files, searches for words and reads notes, and in a Git repository also code and
the commit history. Which folders are open to her is decided by the workspace's
[access card](#access). She can also look up how Drey works: this manual, the form
of a task, and your [tags](#manage-tags) with the letters you chose. So you can
ask *How do I link a note?*, or *Tag this note*. A model that cannot use tools gets the open note
and what you attach, and sees nothing else.

Ask *What did I write last week?*, and she looks for the notes changed since that day. She goes by
the time of the files, which a sync or a git checkout can set anew.

She also reads **PDFs**, **Word** and **Excel** files and looks at **pictures** and scans:
[what she reads in them](#assistant-files). She can [make Word and Excel files](#make-office) too.

### Changes you ask for {#changes}

Ask for a change, and Pia writes it into your note. You go on with the
finished text. If the tab had unsaved text, it stays unsaved; otherwise the
change is saved.

A grey bar in the margin marks each changed paragraph and table row, and the bar
above the note says how many places changed:

- **Result** shows the finished text. **Changes** shows old and new in place: old
  words struck out with the new ones after them, or the old passage above the new
  one where little of it stayed. In a table each row stands for itself; a table
  that was rebuilt or sorted stands as a whole, old above new.
- The button beside a place undoes that place alone.
- The arrows go from place to place. In a very narrow window they are left out.
- **Undo** above the note puts the text before back. What you typed since stays.
  If you wrote in the same place, Drey shows both texts and asks which one to
  keep.
- **Done** ends the comparison and leaves the text as it is.

When Pia writes a text or reworks one of yours, she also looks for tags
that help you find the subject again: first one you already use, then a level
below it, and a new one only when nothing fits. She keeps the tags that are there.
Her tags are part of the change, so *Changes* shows them and *Undo* takes them
back. For a corrected word she sets none.

If several requests changed the note, click the count to look at the last one or
at all of them. In the chat a line names each changed note: click it to open the
note, or undo the change there.

Drey keeps the text before on this computer until you click *Done*, or until an
*Undo* is saved, for 30 days at most, also when you close it. For one note it
tells the last 19 requests apart. Older ones count as one, so *All since* still
goes back to the first text.

### Reports become notes {#reports}

Ask for a report, an overview, a comparison or research, and Pia puts it
into a note of its own. In the chat stands a short summary, and below it a small card asks where the
note goes:

- **Folder** holds Pia's suggestion. Click it for the other folders of
  your workspace; the field at the top of the list filters them. *new folder* marks one that is
  made with the note.
- **Name** is yours to change. If a note of that name exists, the card says so, and the button becomes
  **Add to that note**: the report then stands as a section at its end. It never
  replaces a note.
- **Create note** writes it, and a line in the chat opens it. **Keep in the chat**
  puts the text into the answer instead.

The card asks each time, also when Pia may create notes freely. You can answer later:
the report waits in the chat, also after you closed Drey. If text from the web or a
private folder went into it, the card says so.

**Save as note** under any other answer opens the same card for that answer. A long
answer with headings shows the button below its text.

No report goes where a file would act as an instruction later: into the folders of your
templates and prompts, into a folder whose name begins with a dot, or into a file named `AGENTS.md`,
`CLAUDE.md` or `SKILL.md`. The folder list leaves those folders out. If the note you add to has text you
have not saved, save it first.

Whether a request is one for a report is the model's judgment. If a report
stands in the chat after all, use *Save as note*, or say *put it into a note*.

### Dates for your calendar {#calendar-file}

Ask Pia for the dates of a trip as calendar entries, and she makes a calendar file (`.ics`) beside
the note. A line under her answer opens it in your calendar program, which asks whether to take
the entries in. On a phone paired with Crew, tap the file under the same answer. Nothing goes to a
calendar by itself.

Each time is kept in the time zone of its place, so a flight ends when the clock there says so. When the
plan changes, ask again: Pia changes the same file, and its entries keep their identity, so that a calendar
can update them when you open the file again. An entry that is no longer in the file you delete in the calendar
yourself.

### What is asked first {#asked-first}

Some changes are asked first: when *Notes* is set to *Read only*, when the
chat has read a private folder and the note lies outside it, and, for a new note or
an instruction file, after [text from others](#access). The result of an [errand](#errands) you started is not asked again.

### What a plugin adds {#plugin-abilities}

A plugin can let Pia do more, for example start work or change something outside
Drey. When that changes or deletes something, a card stands under the answer. Its
title and the lines below it say everything that goes to the plugin, and nothing happens until you
click its button. If something leaves your computer or goes to another AI model that the title does
not name, the card says so. **Discard** drops it.
You can click later, also after you closed Drey.

A call runs once. While it runs, **Stop** ends it. If you stop it, or Drey closes meanwhile, the card
says that it may have been done, because nobody knows for sure. If something is different by
now, the card shows the new state and asks for another click.

Before a plugin reaches the internet, you are asked, and only while the **Web** button is on.
If you chose *Always allow*, Settings → Pia → **Web** lists it under *Always allowed*, with **Ask again**.
After the chat has read a private folder, nothing goes out this way.

What you look at in a plugin can stand as a mark above the message field, like an open
note. A page of a plugin over one of your files counts as that thing, not as a note. Pia then knows how it stands with every message you send. **×** leaves it out. A chat
you begin there belongs to it: the chat list shows it under that title while you look at it, and the
chat stays as it is when you open something else. If the plugin is off or the thing is gone, the
chat says so; you can still read it and go on without it.

Pia speaks without being asked only when something in a plugin waits for you or is
broken. She says so in the chat about it, or in the chat of the day, and never while you are writing
there. No AI model is used for that, and nothing is started. While the panel is closed, its icon
gets a dot; in the chat list, a chat with something you have not seen says **1 open**.

If your message made Pia send out agents or start other work, she answers you by herself once all of it
is back: done, failed, stopped or waiting for you. You get one answer from all the reports together. Each
report is a line above the answer that you can unfold. This happens once for each message, also when Drey was closed
meanwhile, and it waits while you write in that chat. **Stop** ends it like any answer. In this answer
Pia changes no notes and does not use the web. If she sends out more agents herself, only
a line tells you when they are back; ask her for the rest.

### Errands in a note {#errands}

You can leave a task for Pia right where you need the result. Write `!pia`
and what she should do, at the start of a line or in the middle of it:

```markdown
- Ferry: !pia add the departures after noon on 3 July
- We leave at the start of the holidays (!pia add the dates), by train.
```

Another name you gave her works as well, without its spaces, and so does `!assistant`. Drey tints the
name, puts a start button beside the line, and counts the errands above the note.

**Nothing starts by itself.** Click the button beside the line, or click the count: the
menu shows each errand in full, and **Start all** does them one after the other. **Stop**
in the chat also ends those that still wait. The
result then takes the place of the errand, the words before and after it stay, and the
change is marked with *Undo* like [any other](#changes). What came from the web carries a
link to its page. The chat shows how it went.

If Pia is not sure, or cannot look something up, the errand stays and the chat
says what is missing. If only the web was switched off, the chat has the button **Turn on
Web and ask again**.

An errand writes only at its own place. If it asks for a change elsewhere, that change
waits as a [proposal](#suggestions), and you are asked before a new note is made. It never
moves or deletes anything. It uses [your skills](#your-skills) like any question.

- In code, in a quote and in the note's header, `!pia` is plain text. Elsewhere write
  `\!pia` for that.
- If the line changed since you looked at it, nothing starts, and Drey shows you the line.
- In a folder marked as [text from others](#access), Drey shows the whole line and asks
  before it starts, and there is no *Start all*.
- With *Notes* set to [Read only](#11-tools-and-mcp), Drey asks before it writes the result.
- An errand starts only in a saved note. A model that cannot use tools cannot do errands.

### Changes Pia proposes {#suggestions}

![A proposed change shown in the text, with its reason and the buttons below](img/assistant-proposal.png)

What you did not ask for, Pia only proposes, for example in a
[review](#review). The proposal stands in the text: the old words struck out
with the new ones after them, or *Now in the note* above *Proposed*. The reason
is below. Your note stays as it is until you accept.

- **Accept** writes this one place into the note. The bar above the note takes
  it back with *Undo*, as any change of hers.
- **Reject** leaves your text as it is.
- Each place is decided on its own.
- The bar above the note counts what is open. The arrows go from place to place,
  *Accept all* and *Reject all* decide everything that is left.

Where only you can decide, a question stands under the passage. If its answers
are wordings, **Take this** writes one of them into the note.

If you edit a passage a proposal belongs to, it says that it can no longer be
put in. Reject it and ask again. If the note has the proposed text already, the
proposal says so, and *Accept* does not put it in a second time.

Remarks without a new wording are comments beside the text. The menu of the
comments button sets how much you see: *Hidden* shows neither comments nor
proposals.

New notes are written directly or after a question, depending on the
[tool settings](#11-tools-and-mcp). Diagrams are changed directly, but a row
above the diagram lets you see the version **before**, *Keep the change* or
*Restore the previous version*.

### Having a note reviewed {#review}

Ask Pia to review the open note, and each finding becomes a proposed
change you accept or reject.

For plans and designs there is more. Add the line `kind: concept` to the note's
header:

```markdown
---
kind: concept
---
```

The bar above the note then has a **Review** button. Choose one or more points
of view: architecture, product, UX or implementation. Each reviews the note on
its own and leaves its findings as proposed changes. In the chat of such a note
Pia answers as a software architect, who weighs alternatives and says
what a decision costs.

A plugin can keep what earlier work taught, and hand it to the architect and the
reviewers of a concept. Under your message the chat then says, for example,
**Given 2 memories**. Click it to read them exactly as the model got them. The
line comes again only when they have changed.

### Let Pia open something

Say *open the concept*, *show me the note about the harbour at Costs* or *open the settings for
models*, and it opens at once. A grey line in the chat says what she opened. She can open:

- a file of the workspace, a note also at a heading,
- an earlier chat, a panel, a [view](#views) or a page of the Settings,
- what a plugin adds.

She opens only what you ask for in a message of your own, and in the window you wrote it in. What
you have not saved stays open. If there is no such thing, she says so.

### Question cards and proposed views

If Pia needs a decision from you, she may ask with a card. It says what it is
about, what happens if you do nothing, and why you would pick each answer; the
one she recommends stands first. Pick one, add a comment if you like, or write an
answer of your own, then *Send answers*. If something is missing on a card, it
says so, and you can answer it all the same. The cards close with your next
message.

Answers can have a picture, such as three renders of a room, holiday photos or
drafts of a screen. Ask for it: *show me the three variants to choose from*. A
click on a picture shows it large.

Ask for a
[view](#views), for example *a view with the plan beside the open tasks*, and she
shows a sketch of the arrangement with *Keep as view* and *Discard*.

### How Pia writes {#writing-rules}

Drey gives the model a few rules, such as plain words and no filler. To add your
own, write a file `.drey/prompts/owner-writing.md` in the workspace's main
folder, for that workspace, or in the folder where Drey makes new workspaces,
for all of them. Settings → Pia → **Default prompts** lists the texts
Drey uses and opens these files for you.

---

## 10. AI providers

![The model settings](img/settings-llm.png)

Settings → **AI model** connects one model.

1. Switch on **Use language models**.
2. Choose a **Provider**.
3. For a server, check the **Base URL**. For a hosted service, enter your **API
   key**.
4. Click **Load models** and choose one, or type its name.
5. Click **Test connection**.

| Provider | Where it runs |
| --- | --- |
| LM Studio (the default) | on your computer, at `http://localhost:1234/v1` |
| OpenAI-compatible server | wherever the server is: Ollama, llama.cpp, vLLM and others |
| OpenRouter, Anthropic API, Z.ai GLM | at the provider; your question and the notes it reads are sent there |
| Claude Code (CLI, no tools) | through the Claude Code program on your computer, with its own sign-in, at Anthropic |

With **Claude Code** Pia has no tools: she sees the attached notes and
pictures and nothing else of your workspace, and proposes changes to the
attached note.

A plugin can bring models too. You pick them in the menu under the field of the
chat or in a [profile](#profiles), and the provider you set here stays as it is. **Models of plugins** lists
them; each plugin's has its own switch *May read private folders*, which is off
at first.

The other settings:

- **May read private folders** marks the connection as trusted; see
  [What a language model may read](#access).
- **Monthly budget (USD)**, for hosted providers, shows what you spent as a ring
  in the status bar.
- **Chat output limit** is the longest reply, thinking included. If an answer
  says *Cut off at the model’s output limit*, raise it. If the provider refuses
  the value, lower it.
- **Context window** is how much text the model can take in at once. For a local
  model enter what your server loaded it with.
- **Request log** shows what was sent in this session and what came back.

Drey has no time limit for an answer, because a local model may think for
minutes. Press *Stop* when you have waited enough.

**Your API keys** are kept in Drey's settings file, encrypted with your operating
system account. On a Linux system without a keyring Drey can only store them as
plain text. A key belongs to the provider and address you entered it for and is
sent nowhere else.

---

## 11. Tools and MCP

### What Pia may do

![The tool settings](img/settings-assistant-tools.png)

Settings → Pia → **Tools** sets what the model may do on its own.

How far it may change notes is a right of its [profile](#profiles). **Notes** there has three levels:

| Level | A change to a note | A new note, a move |
| --- | --- | --- |
| Read only | only in the attached note, asked first or as a proposal | not possible |
| Change notes, ask before new notes and moves (default) | written, with *Undo* | asked first |
| Change notes, create and move freely | written, with *Undo* | done at once |

A deletion is always asked, and the file goes to the recycle bin.

**Tasks** lets Pia answer questions about your tasks. She changes a template
like any other note. **Tool rounds per question** limits how often
she may look something up or change something before she must answer: 50 times, or up to 200.
When they are used up, she answers with what she has, and **Continue** stands under the
answer. She goes on from there with as many rounds again. The same button stands there
when the context window you entered for the model is nearly full, and when the model
fails after it has already used tools; then the error stands beside it.

### Web search

Settings → Pia → **Web** lets Pia search the web and read pages.
Both are off at first.

- **DuckDuckGo** needs no account but may stop working at any time.
- **Brave Search** and **Tavily** need an API key.
- **SearXNG** is a search server you run yourself.

A **globe** appears under the message field as soon as there is something it can
open: web search, web fetch, one of your [MCP servers](#mcp-servers-for-pia), or a
tool of a plugin that uses the internet, such as Git's look at a
[build pipeline](#pipeline). It decides
for each question: off, and nothing leaves your computer through a tool; on, and
Pia may search, read pages and use your MCP servers. With *Ask every
time* you see each search before it is sent. When an answer needs the web and the
globe is off, Pia says so instead of giving dates or prices from memory,
and a button stands under the answer: **Turn on Web and ask again** switches the
globe on and sends the same question once more. The new answer takes the place of
the old one, unless the old one already changed something: then it stays, and the
new one follows below. If no search is set up, the button is **Set up web search**
and opens this page. A chat that has read private notes has no such button.

**Pages that need a browser.** Some pages show their text only in a browser, or
ask first whether you are a person. If the *Web browser* plugin is on, Pia opens such a page in a tab beside the chat. The toolbar there says what
it does: *Pia is reading*, *This page needs you* or *Read by
Pia*. The square stops it.

If the page wants a person, a card in the chat says so. Do in the tab what the
page asks, then press **Continue**. **Go on without it** leaves the page out. If
you click or type in the page while Pia reads, she stops and waits for
you. Under the answer stands which page was read, and when.

**Forms.** Pia can fill in a form and press a button, for example to
reserve a place. Before she types the first letter, a card shows every field, what
would stand in it, and the button. *Also sent* names what the form sends unseen,
*Goes to* another site it is sent to. **Allow once** does exactly that, **Deny** does
nothing. If the page changes meanwhile, you are asked again. Passwords, codes and
payment details you type yourself.

With Settings → Pia → **Search forms without asking** she uses a search form
on her own, three times for each message of yours: dates, numbers, choices and
search words you wrote. Everything else is still asked, and so is a search on a site where you may be signed in.

These tabs know none of your sign-ins from other browser tabs, and pages in them
do not reach your computer or the network it is in. A sign-in you do there stays
until you press **Clear**, in Settings under *Web fetch*, which closes the tabs
and forgets what sites stored there. Before another chat uses a site where you
typed or pressed something, it asks you once. A site that wants the sign-in in
a window of the browser itself cannot be opened there.

Behind a company proxy Drey takes the one Windows names, and logs in with your
Windows account where it asks for that. A proxy that wants another password
stays closed, and the tab says so.

**Your own web tabs.** While the globe is on, Pia can also read web
pages you have open in Drey, when your question is about one: *I have our booking
open, when do we have to be there?* She lists your tabs and reads the one she needs;
the chat shows both. The text goes to the provider of your model. Reading changes
nothing in your tab, and shows it neither what you typed there nor passwords.

**Let her use your tab.** If she has to do something there, a card asks for a
release, for this chat and this tab. On a web site she then opens links on her own
and shows a card before it fills in or presses anything. In an app of your own on
this computer (`localhost`) she does everything without asking, also delete, in
every tab at that address. For a number in your network such as `192.168.1.20`,
tick *This is my own app* on the card if you want the same in that tab; a name such
as `intranet` she can only read. If the chat read a tab of another site, she asks there
too before she fills in or presses anything. She never enters passwords, keys or
payment details. Of other fields the provider gets choices, dates, short numbers and
what you or Pia filled in since your release; of an app on this computer all
texts, but nothing that looks like a key or a card number. An app that signs you in at
another address, or uses two ports, asks for a new release each time.

The toolbar shows *Pia may use this tab* while the release holds. If you
click, type or scroll in the page, she stops until you press **Continue** or write
the next message. The square ends the release, and so does **Stop** in the chat or a
page of another site. For a number in your network it also ends when the computer
wakes up or is in another network. After you click or type in a page yourself, she can
send what was typed there, also what Pia typed.

After that, this chat opens only addresses that a search found or you wrote. She asks
before she opens a linked page, calls an MCP tool or changes a note. Links in her
answers show the whole address.

**Blocked sites.** Enter here what Pia must never read, such as your bank:
Settings → Pia → **Blocked sites** → **Open file** opens a text file with one
site per line. `harborbank.example` closes `online.harborbank.example` too. Save the
file, and it holds at once. The list is the only lock: a site that is not in it
can be read. It holds for *Point at an element* and for Pia's own pages
as well. If a line is not a site, or the file is gone or empty, Pia reads
no page and no tab until you correct it; Settings names the line.

### MCP servers for Pia

MCP is a common way to give a language model more tools. Under Settings →
Pia → **MCP servers** you add a server, either a command on your computer
or a web address. Its tools are used only while the globe is on, and by default
each call is asked.

### Plugin folders {#plugin-folders}

Some AI programs use plugins in the open Agent Plugins format: a folder with a `plugin.json`,
texts for the model (`skills/<name>/SKILL.md`) and servers that offer tools (`mcp.json`). Pia can use such a folder too. Under Settings → Pia → **Plugin folders**, press
**Add folder…** and choose it.

Drey first shows you all of it: each skill with its text and the files beside it, and for each server the program it
starts or the address it reaches. Nothing starts and no model reads any of it until you press
**Agree and add**. What Drey does not use stands under *Not used*, with the reason. Programs in
`hooks.json` are never started.

- The skills work like [your own](#your-skills), for Pia and for agents. They stand behind them in the `/` menu.
- The servers work only while the globe is on. Each call is asked until you set that server to
  *Allow*.
- When the folder changes, the version you agreed to stays in use. **Show changes** shows what
  is different. After you agree, a server with a changed entry is asked again.
- When the folder is gone, what you agreed to stays in use too.
- The switch turns the whole folder off. **Remove** takes it out of Drey and moves what its
  servers stored to the recycle bin. Your folder stays.

A server's program runs from your folder. Drey keeps a copy of the skills and of the entries,
not of the program, so it does not notice when the program itself changes. Add only folders you
trust.

### Drey as an MCP server {#mcp-server}

![The MCP server settings](img/settings-mcp.png)

Other programs such as Claude Desktop, Claude Code or Cursor can work with your
notes through Drey:

1. Open Settings → **MCP server** and switch on *Enable the workspace MCP
   server* and *Open the localhost HTTP endpoint*.
2. Copy the *Client configuration* into the other program's settings.
3. Keep Drey running while you use it. The configuration shown starts a small
   bridge with `node`, so [Node.js](https://nodejs.org) must be installed. A
   program that speaks MCP over HTTP can use the address under *HTTP port*
   directly.

The program can then list, search, read, write, move and delete notes, read your
tasks, and read and answer comments in the open workspace and the notes folder.
It can look up how you write tags and tasks, and it sees which plugins are on.

- The server listens only on your own computer (`127.0.0.1`).
- You see every change before it is made and accept or decline it. **YOLO mode**
  skips that question; a deletion is asked even then, and so is every change
  after a program has read a folder with [text from others](#access), until you
  quit Drey. Tools that a plugin adds to the server follow their own rules and
  are not asked for this reason.
- *Private*, *Deny* and *Read only* folders and *Never read* files stay closed,
  as described under [What a language model may read](#access).
- Any program on your computer can use the server while it is on, unless you
  switch on **Ask for a key**: then only a program that sends a key gets in.
  Under **Keys** you add one for each program, by name. *Copy configuration*
  gives you the block for that program, with its key. *New key* and *Remove* end
  the access of that program alone. When it wants to change something, the
  question names it.
- A key keeps out programs of other users, but not one that runs under your own
  account and reads the key from a configuration.

---

## 12. Git

![The Source control panel](img/panel-git.png)

If a folder of your workspace is a Git repository, the **Source control** panel
in the left dock shows its state. Drey uses the Git installed on your computer.
The panel follows the document you are in.

- **Head**: *Pull*, *Push* and, under *More Git actions*, fetch, commit and
  push, merge a branch, stash, amend, and the history of the open file. The three
  buttons are always there; one that cannot be used is grey, and its tooltip says
  why.
- **Branch**: click it to switch, create or check out a branch. At the right end
  you see how many commits wait to be pushed (↑) and pulled (↓).
- **Message**: write what you changed and press `Ctrl+Enter` to commit the
  staged files. `Ctrl+Shift+Enter` commits and pushes.
- **Staged changes** and **Changes**: click a file to compare it with the last
  commit. The buttons on a row open, discard, stage or unstage it.
- **History**: the latest commits; those not yet pushed are marked.

Drey asks before it commits while tabs have unsaved text, and does not pull or
switch branches until they are saved.

![The diff dialog](img/dialog-diff.png)

**Conflicts.** When a merge or a rebase stops, a banner says so. For each file in
conflict choose *Keep mine* or *Keep theirs*, or edit it and choose *Mark as
resolved*. Then commit to finish, or abort with the button in the banner.

### Git in the Files panel

Changed files carry a letter and a color: `M` for changed, `U` for new.

![Git decorations in the Files panel](img/git-files-badges.png)

The row of a repository in Files shows the **branch** and beside it how
many commits wait: `↑2 ↓1` means two to push and one to pull, as of the last
fetch. Drey asks no server for this by itself; the tooltip names the
time of the last fetch.

**Click the branch** for the list of branches: choose one to switch, type to
filter, or type a new name to create a branch. A branch that is checked out in another folder is grey, because
Git keeps a branch in one folder at a time. *Switch branch…* in the
right-click menu of the row opens the same list. If Git refuses a switch because
uncommitted changes would be overwritten, Drey names the file and
nothing changes. Files Git ignores are safe as well: no switch, pull, merge or
stash replaces one, Drey names it and stops.

**Right-click a file** of a repository for:

- **Compare with the last commit**: the file as you see it, unsaved text
  included, beside its last commit.
- **Git history…**: its commits.
- **Discard changes…**: asks first, then takes the file back to its staged version if it
  has one, else to its last commit. What it held before is kept: a note in its
  [earlier versions](#17-earlier-versions-and-save-conflicts), any other file
  in the recycle bin. If it cannot be kept, nothing is discarded. A file that is not in
  the repository yet moves to the recycle bin, or stays if there is none.

What cannot be used right now is grey, and its tooltip says why. Committing,
conflicts and stashes stay in the Source control panel. With the git plugin
switched off, Files shows only the name of the branch.

![The diff dialog](img/dialog-diff.png)

### The build pipeline {#pipeline}

Pia can look at the build pipeline of a repository on GitHub. Ask her *Why is the pipeline red?* and she
names the failed step and what its log says, or *Is the version out yet?* and she looks at the
releases. She only reads: starting, stopping or repeating a run is up to you, on its page.

- **What it needs**: the program [GitHub CLI](https://cli.github.com), signed in once with `gh auth login` in a
  terminal, and the **Web** button. Drey uses that login and never sees its key. Before the first look you
  are asked; *Always allow* settles it.
- **Which repository**: one in the open workspace. If there are several, name the one you mean.
- **Tell me when it is through**: Drey looks at that one run every minute, without an AI model. When it is over, a
  notification comes and Pia tells you the outcome in the same chat. Drey has to be open for that; after a restart it
  goes on. *Stop watching* ends it. Click the run under her answer to open its page.

What stands in a log counts as [text from others](#access). For a repository in a *Private* folder, start a new chat for
each question: after the answer the chat is private, and nothing goes out from it.

### A new or empty repository

A repository without a commit says *No commit yet* in Files and offers **Make
first commit**. One without a remote offers **Add remote…** in Settings →
Workspace → the workspace → *Folders*. The first push publishes the branch.

### Repositories inside a folder

If a folder of your workspace is not a repository but contains some, Drey finds
them up to three levels down, 25 at most, and shows them in the panel. They are
read only there: you can look at changes and history. To work with one, add it
to the workspace as a folder of its own.

### The architecture of a project {#architecture}

Drey can show what a program does and how its parts work together, read from its
code. Tick
*Show the architecture of a project* under Settings → *Architecture*. A view *Architecture* then stands in the title bar and in the
left rail. It needs a Git repository with TypeScript, JavaScript, C# or Go in the open
workspace.

At the left, under *What it does*, stand the functions of the program, such as
*Save a note*. Choose one: the picture shows the components that take part, each
in the lane where it runs, and at the right you read *The way, step by step*.
The numbers in the picture are those of the steps.

- **Click a step** to see where in the picture it happens. *Side ways* below are
  what happens only sometimes.
- **Click a component or a label** to read what it decides, its methods, who
  calls it and where, what goes over and what comes back. *The way, step by step*
  above it leads back. *Open in the document* opens the page where it speaks of it.
- **System**, **Building block** and **Component** above the picture change how
  close you look. *System* shows the large parts of the whole project: a click on
  one says which functions lead there. *Component* shows the inside of the
  component you clicked: its methods, who calls them and whom they call.
- **Click a line number** to open the code at that line.
- **Side ways** draws them in the picture, paler. If there are too many lines,
  they are off at first. **All connections** draws also what no step uses, and
  **Step numbers** hides or shows the numbers.
- **All calls, as they stand in the code**, below the steps, lists every call
  from the first step on, in the order of the source text.
- **Document** opens the page that describes the function.
- **"Not found in the code"** at a step means: the text says so, but the code
  does not, or not any more.

Somebody has to write down which functions there are. The form is described in
`specs/architecture-pictures.md` of the Drey source code. If a project has none,
Drey lists its architecture pages there instead: click one to open it. You can
still look at each component.

**For any component** type its name into *Find a component*, below the list. The
picture shows the component in the middle, at the left who uses it, at the right
what it uses. On each arrow stands the method that is called; *+3 more* means
that there are further ones.

- **Click** a component or an arrow to see all of it at the right. *Show its own
  picture* puts a component in the middle, *Back* above the picture goes back.
- **"12 more"** below a folder are components there was no room for. A click
  lists them.
- **A planned change** is a Markdown file whose name ends in `.change.md`.
  Right-click it in *Files* → *Show in Architecture*, or take the same row in
  the `⋯` menu above its text. This works with the setting off as well. If the file does not keep the form of a planned change, Drey
  says which line is wrong.
- **At the top right** stands the commit the picture was read from. Only what is
  committed is in it. If files in your folder differ from that commit, it says
  how many, and a pencil marks them in the picture of a function: a line number
  can be wrong there. The button beside it reads the code again.
- **"Not read in full"** at the top means that something may be missing in this
  picture. All files with such a gap are listed below the functions at the left.
  In C# and Go, Drey does not follow what an event or a function that is handed
  over calls; hold the mouse over the commit to read which languages that concerns.

**A planned change** is drawn into the picture of the function it touches. What
is not built yet is hatched and dashed, what changes has a coloured frame, what
goes is struck through. If no function has these components, you see them with
their neighbours instead.

- **The report** above the picture says why, what is new, changed and gone, who
  else is affected and which decisions it rests on. What does not fit the code
  stands on top in red; *line 12* opens that line of the plan. *May use* means that
  the code does not say which of several is called there. The arrow beside
  the title folds the report, the cross at the right closes the change.
- **Click a name** in the report or in the picture: at the right opens the page of
  `docs/architecture` that the change alters, at the place that speaks of it. If
  several pages do, their title opens a list. If the new text does not fit into the
  page, you read the reason instead.
- ***Changes*** marks the words that change, ***Final*** shows the page as it will
  read, and the two arrows go from one change to the next.
- ***Details*** beside *Page* shows the steps, or what you clicked.

Drey reads the code when you open the view and the commit is a new one. For a
large project this takes about ten seconds and a gigabyte of memory, for a large
one in C# up to a minute; the button at the top right stops it. The project itself is not changed.

#### Say what your parts and components are

The view needs nothing from you for this. A check that compares what was built
with what was planned does, such as the command `architecture-check`, which is
built from Drey's source code with `npm run build:architecture-check`. It asks
your project for two things, both below `docs/architecture/`:

- **The parts of the code**, in `parts-of-code.yaml`: each part with its folders.
  An interface that one part defines and another uses is then an agreement
  between parts, and picture and check call each part by its name here. Without the file each top folder is one part, and `plugins/`,
  `packages/`, `libs/`, `apps/`, `services/` and `modules/` count one part per
  folder inside.
- **The names of the components**, on a page with a section *Building block
  view*: write each name in backticks, or draw it in a Mermaid diagram of that
  section. A new class that is named there is a component. Any other new class
  is a helper.

For a plugin with the folders `plugin/renderer`, `plugin/main` and
`plugin/shared`, `docs/architecture/parts-of-code.yaml` reads:

```yaml
parts:
  window side: [plugin/renderer]
  main side: [plugin/main]
  links: [plugin/shared]
```

and `docs/architecture/README.md`:

```markdown
# Web links: architecture

## Building block view

| Block | Decides |
|---|---|
| `LinkPanel` | how the web links of the open note are shown |
| `LinkIndex` | which links the notes hold |
```

With these two files the check stops for a new class `LinkIndex`, and for a new
interface with methods in `plugin/shared` that the window side uses, until a
confirmed change names it. A new class that no page names, and a type that only
holds values, are only listed.

---

## 13. Diagrams

### draw.io

![A diagram embedded in a note](img/editor-drawio-embed.png)

The draw.io editor is part of Drey and works without a network.

- `/diagram` in a note, or *Insert* in the `⋯` menu, makes a diagram and puts it
  into the note. **+** → *Diagram* on the rail makes one on its own.
- A diagram is a picture file (`.drawio.svg` or `.drawio.png`) that carries the
  drawing inside, so other programs show it like any picture. Settings →
  *Diagrams* sets which of the two new diagrams get.
- Opening a diagram file, or right-click → *Edit diagram* on its picture, opens
  the editor in a tab. It saves by itself, and notes that show the diagram
  follow.
- A picture that a diagram shows by its web address is not loaded, because the
  editor reaches no server: insert it as a file instead. Drey warns when you open
  such a diagram, since the picture saved after a change is without it.

**From Mermaid to draw.io.** Point at a [Mermaid](#mermaid) drawing in a note
and press *Edit as draw.io drawing*. Drey makes a draw.io file from it in the
folder `attachments`, puts it in the same place and opens it, so that you can
move each box and arrow. *Undo* in the note brings the Mermaid text back. What
you changed in draw.io cannot be turned into Mermaid again. The button is grey
when the text has a mistake or the note cannot be changed; its tooltip says why.

**Pia and drawings.** Ask for a drawing "as draw.io" and Pia
makes the file at once. The drawing in front goes with your message, as a note
does (one in a `.png` does not: name it). In it she can rename, add,
connect and remove boxes and arrows. Everything else stays where you put it. It
cannot move boxes or change colors and shapes. The change is shown above the
drawing: new and changed parts are green, removed ones pale red. *Before* shows
the drawing as it was, the tick keeps the change, the cross brings the old
drawing back.

![The draw.io editor tab](img/tab-drawio.png)

### Mermaid {#mermaid}

A code block with the language `mermaid` is drawn in the note. Nothing needs to
be installed.

### PlantUML {#plantuml}

A code block with the language `plantuml` and files ending in `.puml` or
`.plantuml` are drawn by PlantUML on your own computer. For that you need Java
and the file `plantuml.jar`. Drey looks in the usual places; otherwise enter the
paths in Settings → *Appearance* → *Maps and PlantUML*. Diagrams cannot load files or web
addresses.

### Map {#map}

A code block with the language `map` shows places, one per line: the name, the
latitude and longitude, and a group if you like.

````
```map
Senso-ji | 35.7148, 139.7967 | Day 1
Ueno Park | 35.7156, 139.7745 | Day 1
Meiji Jingu | 35.6764, 139.6993 | Day 2
```
````

Drey draws a numbered list with a color for each group. **Show map** puts the map
above it, for all maps of the note until you close Drey. Ask Pia for a map of the
places you talk about; with the web switched on she looks the positions up.

- Drag to move the map. The buttons, `Ctrl` with the wheel, or `+` and `-` zoom.
  The third button or `0` shows all places again.
- A click on a place opens it in Google Maps.
- The map comes from OpenStreetMap, which sees the area you look at. That is why
  it waits for your click. **Always show maps**, also in Settings → *Appearance* →
  *Maps and PlantUML*, loads the maps of your notes without it. In chats and in private
  notes you still click.
- *Export as PDF* prints the map as it stands, or the list if it is not shown.

---

## 14. Pictures, PDFs, 3D models and Office files

- **Pictures**: paste or drop them into a note. The magnifier on a picture opens
  it large. A picture pasted from a web page is downloaded and gets a link to
  its source.
- **Text in pictures**: right-click a picture → *Recognize text*. This needs a
  connected model that can see pictures. The picture goes to that model made smaller and
  without the place and the camera a photo names, so very small print in a large scan can be lost.
- **PDFs** open in a tab. Pia can [read their text](#assistant-files).
- **Office files** open in their own program; see
  [Files from outside](#files-from-outside). Pia can [read](#assistant-files) and
  [make](#make-office) Word and Excel files.

### What Pia reads in them {#assistant-files}

**PDFs.** Pia reads the text of a PDF that lies in an open folder, one you attach
with the paperclip or `@`, and one behind a web address when the globe is on. A long PDF is
read part by part, and the line of the step says which pages were read, for example
*paper.pdf · pages 1 to 6*. What was filled into a form is read with it. Three things it cannot do:

- open a PDF with a password, or one larger than 50 MB (25 MB from the web);
- search inside PDFs. It finds one by its name, or you name it;
- change a PDF.

A PDF that is only open in a tab does not go along by itself: attach it. A model that cannot
use tools cannot read a PDF; Drey then says that it left the file out.

**Word and Excel.** Pia reads a `.docx` or `.xlsx` file that lies in an open folder or that you
attach: *What is still open in this lease?*

- In a Word document she sees comments and tracked changes, and who made them.
- In a workbook she sees each sheet with its values and formulas. A large sheet is read
  part by part; the step says how many rows.
- Pictures and charts in these files she does not see. Files in the old formats `.doc` and `.xls`, with
  a password or over 50 MB she cannot open, and she cannot search inside them.

**Scans.** A scan has no text, only pictures of its pages. The step then says *lease.pdf has no
text*, and Pia looks at the pages instead, four at once at most: *Looked at lease.pdf,
pages 1 to 4 of 19*. It says which pages it has not seen, and you can let it go on. It looks in
the same way at a page with a drawing, and at a PDF in Japanese, Chinese or Korean whose
text cannot be read. A page that cannot be drawn whole is not sent, and the chat says so. A model that cannot use tools gets the first four pages of a
scan you attach. A scan behind a web address has to be saved first.

**Pictures.** When the answer is in a picture, Pia looks at it: *What did the harbour
cost? The invoice is harbour-invoice.png.* The picture goes to the model of the chat, made
smaller and without the place and the camera a photo names. For a page of a scan the same holds. The step *Looked at
harbour-invoice.png* shows the very picture that was sent, as long as the file is unchanged. A
picture you attach goes the same way. For one answer it looks at 16 pictures at most. A picture
larger than 50 MB or 64 million points is not opened.

- The folders decide as for notes: a picture in a *Private* folder goes only to a connection
  you trust, one in a *Deny* folder to nobody.
- Before the first picture Drey shows a model four digits to find out whether it can
  see: once, and a model on this computer after each start. If it cannot, nothing is sent, and the chat says so. For a picture it wanted to look at,
  *Choose another model* stands beside it.
- It looks again when a later question needs the picture.
- Compare numbers and names with the picture: a model can misread them.

**A picture of a web page.** With the globe on, Pia can put a picture of a page she
opened into a note: *Put the evening photo from that page under Monday.* A card shows the
picture, its page, its author and its licence as far as the page names them, the day and the place.
*Insert* writes it; *Cancel* leaves the note as it is.

- The picture is saved in `attachments` beside the note, at most 2,560 points long. Under it
  stand the caption, the author, the page, the license and the day.
- Whether you may use a picture, Drey cannot say. *License: Not stated on the page* means that
  the page names none, or that Pia found none.
- PNG, JPEG, GIF (its first picture) and WebP can be inserted, SVG and AVIF cannot.
- Undo in the note takes the picture out; its file stays in `attachments`.
- An image that lies in the web and that Pia writes into a note becomes a link, so
  that no site hears of it when you open the note. A Mermaid diagram that
  would load something from the web is not written.

### Word and Excel files from Pia {#make-office}

Ask for it: *Make a Word document from this note*, or *Put that table into Excel*. The new file lies
beside the note, and a line under the answer opens it. Pia asks before it as before a [new note](#what-pia-may-do).

- **Word**: headings, lists, tables, links, footnotes and the PNG, JPEG and GIF pictures of the note. Links to other
  notes become plain text; diagrams and formulas stay as their source text. Pia says what is missing.
- **Excel**: numbers and dates you can calculate with, formulas, and a header row that stays in view. Excel
  calculates the formulas when it opens the file.

A file that is there is never replaced: the new one gets a number. Pia does not change an existing
Word or Excel file, because it could lose its formatting; she makes a new one instead.

### 3D models

`.glb`, `.gltf`, `.obj`, `.stl` and `.fbx` files open in a 3D view: drag to turn,
scroll to zoom, right-drag to move, double-click to fit. The bar offers fixed
views, a grid, the outer dimensions and a pane with details. The unit is set in
Settings → *3D models*.

Drey does not draw `.blend`, `.dwg`, `.dxf`, `.3ds`, `.max` and `.skp` files. It
shows a card with their details and opens them in the program you choose.

### Blender

The **Blender** plugin connects Drey to a running Blender. It is off at first:
switch it on in Settings → *All plugins* and restart Drey. In Blender you
need the add-on *MCP for Blender*. While that add-on listens, any program on
your computer can run code in Blender.

- The *Blender* panel shows the scene and a current picture, and *Proof render*
  renders through the project's camera. Below them, *Properties* changes the
  switches of the scene.
- In every chat, Pia can work in the open scene: look at it, change it, render
  and run scripts. You see all code before it runs and allow or deny it. She
  sees the pictures she takes if your model can read pictures.
- *Always allow* holds until Blender or Drey restarts. It is not offered once
  the chat has read something private, a web page or other text from others:
  then you are asked each time.
- The speech bubble in the panel opens a chat that belongs to the scene.
- In Files, right-click a script → *Run in Blender*, a model → *Import into
  Blender*, or a `.blend` file → *Open in Blender*.
- Settings → *Blender* → *Create from the open scene* writes a project file,
  `.drey/blender.md`, with the scene, its scripts and the camera for proof
  renders.

---

## 15. Tabs, columns and views

### Documents side by side

![Two documents side by side](img/panes-split.png)

Open documents stand in one row, like pages on a long table. The window shows as
many beside each other as fit at a comfortable reading width; the tab bar above
shows them all.

To put a second note beside the one you are reading, press `Ctrl+Enter` on it in
the quick switcher, or `Ctrl`-click it there. Drey then adds a column even if the columns get narrower, as
long as each one keeps room enough to work in. A 1600 pixel window with both side
panels open shows two notes this way. If there is no room, the note opens as a
tab. The added column stays until you close the note in one of the columns or
move the slider back. In a window that is too narrow you see one column, and the
pair returns when there is room again.

- Click a tab to go to its document. `Ctrl+Alt+Left` and `Ctrl+Alt+Right` move
  along the row.
- The slider at the right end of the bar sets how many columns you see. It is
  there when the window has room for two comfortable columns, or while two or
  more are shown. At the number that stands there by itself, Drey goes on fitting
  the columns to the width of the window. Further to the right you get more and
  narrower columns: the wider the window, the more. Nothing is closed when you
  show fewer.
- Drag the line between two columns to make one wider and the other narrower.
  Each keeps at least 420 pixels. Double-click the line to make the two equal.
  With the keyboard, run *Resize* from the command palette, move the line with
  the left and right arrow keys and press `Enter`. Drey remembers the widths for
  each number of columns and in each [view](#views).
- Drag a tab to reorder it in its row, or [to another area](#dividing-the-area).
  To keep it beside your panels, right-click it and choose *Move to left dock*,
  *right dock* or *bottom dock*.
- A file you open replaces the current tab, unless that tab is pinned or has
  unsaved changes. A file opened beside replaces nothing.
  To always get a new tab, choose Settings → *Appearance* → *Open documents in*
  → *A new tab*.
- Right-click a tab to pin it or to close others.
- `F6` moves the keyboard to the next open area and `Shift+F6` back: the panels
  of the left dock from top to bottom, the columns you see from left to right and
  areas above each other from the top, the panels of the bottom dock, the panels
  of the right dock, and round again. Closed and folded areas are left out. In Files you land on the selected row, in Search
  in its field, in the terminal at its prompt and in a note at the caret. It works
  from the terminal and from a chat's input too.

### Dividing the area

![Two areas, each with its own tabs](img/areas.png)

When two groups of notes belong apart, give each a tab row of its own: press
`Alt+Shift++` for *Divide right* or `Alt+Shift+-` for *Divide down*. Both are
also in the tab's menu, in the *View* menu and in the command palette. The tab
moves into a new area on the right, or below. To the right of an area below
another, the new area takes the full height. A command is grey when the area has
only one tab or the window has no room for one more area; it says which.

Move a tab to another area by dragging it. Drey marks where it lands, and nothing
moves before you let go:

- onto the tab row of another area: to the place of the line between the tabs;
- onto the middle of another area: into its row;
- to an edge of an area: into a new area of its own there. An edge without room for
  one more area shows no mark.

`Esc` ends the drag and everything stays as it was. With the keyboard,
`Ctrl+Alt+Shift` and an arrow key moves the tab you write in to the area on that
side, or to a new one if none is there. The tab's menu and the command palette have
the same as *Move to left area* and so on. An area goes when its last tab leaves it.
The tab takes its unsaved text, its undo steps and its place in the text along.

- A file you open lands in the area you used last. One that is open already is
  shown where it stands, never twice.
- The outlined tab shows where you are writing. The status bar, the outline and
  the assistant follow it.
- Drag the line between two areas to change their sizes, or double-click it to
  make them equal. Each area keeps at least 420 by 240 pixels.
- With the keyboard, choose *Resize* in the command palette. `←` and `→` move the
  line beside your document, `↑` and `↓` the one under or over it, `Enter` ends.
- With an area to its right, `Ctrl+Enter` in the quick switcher opens the note
  there.
- When you close the last tab of an area, the area closes too and its neighbour
  takes the room.
- In a small window areas share one tab row. A small mark on a tab shows where
  the joined area begins. They stand apart again when there is room.
- *View → Reset layout* puts all tabs back into one row.

Your tabs, the areas, the cursor positions and unsaved text come back at the next
start.

### Quick switcher and command palette

![The quick switcher](img/palette-files.png)

`Ctrl+P` finds a file by parts of its name, recently visited ones first. If
nothing fits, it offers to create the note.

![The command palette](img/palette-commands.png)

`Ctrl+Shift+P` finds every command by its name and shows its shortcut.

### Views {#views}

A view is an arrangement you can return to: its panels, columns and tabs. The
views stand in the middle of the title bar. At first there is one, *Notes*.

- **New view from this layout**, in the menu behind the arrow, saves the current
  arrangement under a name.
- Click a view to switch, or press `Ctrl+1` to `Ctrl+9`.
- What you change in a view stays, also over a restart. *Save changes to …*
  makes it the arrangement you return to, *Reset … to saved* drops it.
- A tab belongs to the view it was opened in. *Show this tab in* in its menu
  adds it to others.

---

## 16. Terminal and web browser

### Terminal

The terminal runs real shells in the bottom dock, with your own rights, like any
other terminal. Switch on the *Terminal* plugin in Settings → *All plugins* and
restart Drey.

- `` Ctrl+Shift+` `` opens a new terminal in the project folder: the first Git
  repository of the workspace, or the main folder.
- The arrow beside it lists the shells found on your computer: PowerShell,
  Command Prompt, Git Bash, WSL and those of Windows Terminal; on Linux your
  login shell. The hosts of your `~/.ssh/config` follow them: each one starts
  `ssh` to that host.
- `Alt+Shift+=` and `Alt+Shift+-` split a tab, `Alt` with an arrow key moves
  between the parts, `Ctrl+Shift+W` closes one.
- `Ctrl+C` copies when text is selected, otherwise it interrupts the program.
  `Ctrl+V` pastes.
- `Ctrl+F` finds text in a terminal. `Enter` and `Shift+Enter` go to the next
  and the previous match, `Escape` closes the bar.
- `Ctrl` and a click open a web address, or a link a program made. Hold the
  pointer over such a link to see where it leads.
- `Ctrl` and a click on a file with its line, such as `src/app.ts:12`, open it
  in Drey at that line. The file has to lie in the workspace. A relative path is
  read from the folder the terminal started in.
- *Open in terminal* in the menu of a folder or file in Files opens a terminal in
  that folder. *Open in system terminal* starts the one of your system.
- *Maximize panel* gives the terminal the whole middle of the window.

Some shells, such as the Command Prompt, take every line break of a pasted text
as `Enter`. Drey then shows the lines and asks before it pastes them. It does not
ask when the program in front has said that it takes a paste as one block. A text
with hidden characters is not pasted there. The first time a program in a
terminal wants to put something on the clipboard, Drey shows the text and asks;
the answer holds until the shell ends. Programs can never read the clipboard.

Hiding the panel or switching the workspace ends nothing. Closing a tab ends all that
was started from it, and asks first if a program still runs. On Linux that includes what
you started with `nohup` or `&`; what you start with `setsid` goes on.

Your terminals go on when Drey crashes or is updated, with everything that runs in
them. The next start shows them again in their tabs, with what they printed last.
They run in Drey Service: its window lists them while Drey is closed, and the menu
of its icon next to the clock has *End terminals*.

If a program runs in a terminal when you close Drey, Drey asks whether Drey Service
should keep running. *No* ends the terminals, *Yes, keep running* leaves them for the
next start. Terminals that have ended come back at the next start in their folders
with new shells, without their old output. So do all of them after a restart of the
computer.

Settings → *Terminal* holds your own profiles, the font, the cursor, and these
questions.

### Web browser

**+** → *Browser tab* on the rail, or `Ctrl+Shift+B`, opens a web page as a tab
beside your notes. Type an address or words to search for. `Ctrl+F` searches in
the page. Links in notes open in your normal browser.

If a site asks for a certificate of yours, Drey asks which one to send, or none. Your
answer holds for that site until you close Drey.

**Point at an element** in the toolbar is for the app or page you are building.
The element under the mouse gets an outline, and a click picks it without
pressing anything in the page. Use the mouse or the keys for it: a finger on a
touch screen still presses what it touches. `↑` goes to the element around it, `↓` to the one
inside, `←` and `→` to the one beside it, and `Enter` picks it. `Esc` ends
pointing. Then write what should change and send it. *Send to* names the chat
that is open, or a new one; the chat gets your words, a picture of the element
and its description, and from then on counts as one that read
[text from others](#access). If the page is a development build that says so,
the file and line are in the description too.

Drey leaves out what stands in form fields and paints over them in the picture. If
it cannot tell where they are, the note goes without a picture. Text that a page
shows outside of a field is taken, even if you typed it, so look at what you point
at. Of addresses, the values behind the question mark are left out.

---

## 17. Earlier versions and save conflicts

### Earlier versions

Before a save replaces the text of a note, Drey keeps the old text on your
computer, outside the workspace. `⋯` → **History…** lists these versions and
shows what differs. **Restore** puts a version into the editor; saving makes it
permanent. The text you discard with Git is kept here too, as *Before its changes
were discarded*.

If an agent of Crew changes, moves or deletes notes in the folders of its
workspace, the text from before is here as soon as its session is over, as
*Before a write by* and its name. For a note that is gone, create one with the
same name in the same folder and open its **History…**.

![The history dialog](img/dialog-history.png)

Drey keeps versions for 30 days and at most 50 per note; you can change both in
Settings → [Workspace](#settings-workspace). It keeps none of chats, of files
that are not notes, and of notes over 2 MB.

This is a safety net, not a backup. Back up your folders as you do with other
files.

### Save conflicts {#save-conflicts}

If another program changed a file while you were editing it, `Ctrl+S` does not
overwrite it. You see the text on disk, yours, and the result in between, and
choose for each difference which one to keep.

![The conflict view](img/dialog-conflict.png)

### If something goes wrong

- **Unsaved text** is copied every few seconds. It comes back after a crash or a
  restart, even if the file is gone meanwhile.
- **Untitled tabs** are kept in the hidden `.drafts/` folder when you close Drey
  and open again at the next start.
- **A drive that does not answer** can hold up saving. If you quit or change the
  workspace meanwhile, Drey says after a while what it is still writing and offers
  to go on without it. It never does so by itself.
- **Files in another encoding** than UTF-8 open for reading only, because saving
  would lose letters. *Save as…* makes a new file from the text as shown.
- **A damaged settings file** is set aside with `.corrupt-` and the time in its
  name. Drey tells you and starts with the default settings.

---

## 18. Settings

Open the settings with `Ctrl+,` or the gear at the foot of the rail. Every change
applies at once; there is no Save button. The search field at the top finds
settings, plugins and skills: a plugin of [*From Lariscus*](#settings-panels-plugins) also
before it is installed. `Esc` closes the settings.

| Page | What you set there |
| --- | --- |
| [Appearance](#settings-appearance) | theme, colors, font, text size, tabs, maps, PlantUML |
| Pia | [her switch and her name](#9-pia), [profiles](#profiles), [tools, web and MCP servers](#11-tools-and-mcp), [memory](#memory), [skills](#your-skills), [default prompts](#writing-rules) |
| AI model | the [provider and the model](#10-ai-providers) |
| Daily notes | whether today's note opens at the start, the entry block |
| [Keyboard shortcuts](#settings-keyboard-shortcuts) | the keys of every command |
| MCP server | [access for other programs](#mcp-server) |
| Spelling | dictionaries and your own words |
| [Workspace](#settings-workspace) | workspaces, notes folder, links, history |
| [All plugins](#settings-panels-plugins) | which plugins are switched on |
| Architecture, Diagrams, Git, Tags, Tasks, 3D models, Blender, Terminal, Voice | pages of plugins that are switched on |
| [About](#settings-about) | version, updates, licenses |

### Appearance {#settings-appearance}

![Appearance settings](img/settings-appearance.png)

- **Theme**: *System* follows your operating system; *Dark*, *Light*, and
  *Washi*, a light theme in the colors of handmade paper.
- **Highlight color**: the theme's own, one of a few, or your own.
- **Editor font**, **Text size**, and **Code colors**.
- **Readable line length** limits a note's text to a comfortable width.
- **Open documents in** the current tab or a new one.

### Keyboard shortcuts {#settings-keyboard-shortcuts}

![Keyboard shortcuts settings](img/settings-keyboard-shortcuts.png)

*Change* waits for the new keys, *Remove* takes them away, *Reset* brings back
the original. If another command has the keys, Drey asks whether to replace it.
Keys the editor itself needs, such as copy and undo, cannot be changed.

### Workspace {#settings-workspace}

![Workspace settings](img/settings-vault.png)

**General** holds for all workspaces on this computer:

- **New workspaces in**: where new workspaces are made.
- **Notes folder**: see [Notes beside every project](#notes-folder). *Options…*
  opens its access card and its folders for daily notes and templates.
- **Watch for external changes**: off at first. While it is on, other programs
  cannot rename a folder that contains a watched one.
- **When a note is renamed or moved**: ask before updating links, always, or
  never.
- **Keep a local history of notes**, and for how many days.

**Workspaces** lists yours. Click one for its page:

- **Name, icon, color** and **About**, a few sentences Pia gets as
  context.
- **Project language**: the language in which documents and notes are written for
  this workspace.
- **Folders**: add, remove or locate folders, switch them to *Read only*, choose
  the branch of a repository.
- **Pia access** and **Repository tools**: see
  [What a language model may read](#access).
- **Notes in the main folder**: other folders for templates, prompts, chats and
  daily notes. Existing files are not moved.
- **Links**: whether links also look in the other folders.
- **Workspace file**: where it is stored, and what is wrong with it if Drey
  cannot read it.

The × at a workspace removes it from the list. Its folders and files stay where
they are; **Add workspace…** brings it back.

### All plugins {#settings-panels-plugins}

![All plugins settings](img/settings-panels-plugins.png)

One switch for every plugin. A plugin that is off has no panel, no command and no
settings page. After a change, Drey asks you to restart. If a plugin could not be
loaded, its row says why.

**From Lariscus** lists the plugins of the maker of Drey. *Install* fetches one and
installs it, *Cancel* stops. It runs after a restart. When there is a newer version, the
row has *Update*; the settings and data of the plugin stay. The card is there if
[Git](https://git-scm.com) is installed and signed in at GitHub with an account that has
access to these plugins. Drey does not ask you to sign in. Without a connection it shows
only the ones you have installed.

Pia knows which of them you do not have yet. If you ask her for something one of them
does, she says so and puts a card under her answer, with what the plugin does, its version
and its size. **Install** on the card fetches and installs it.

*From file…* adds a plugin from a file. A plugin is a program that runs with your
rights: install only what you trust.

A plugin can hand Drey another plugin to install. Drey then asks you, names the
plugin, its version and the one it replaces, and installs it only on *Install*.
The settings and data of the plugin stay. It runs after a restart.

### A plugin of your own

*File → New plugin…* makes a workspace with the project of a new plugin. Enter a
name and choose **Create plugin**. The line above the buttons says what is
missing and how large it is: the build tools are downloaded once, about 270 MB.
**Cancel** stops, and nothing of the project stays.

You can also talk the plugin through with Pia first: *Build me a plugin that …*.
Her card shows name, folder and what was agreed. **Create plugin** makes the
project, and what was agreed becomes the *About* of its workspace, which every
agent that builds there reads.

The project lies in the workspace under its short name, in a Git repository with
a first commit. The plugin loads and does nothing yet. Its `README.md` has the
three commands for a [terminal](#16-terminal-and-web-browser) in that folder:

| Command | What it does |
| --- | --- |
| `npm run try` | opens a Drey of its own with the plugin; yours is not touched |
| `npm run check` | checks the code, builds the plugin and runs its tests |
| `npm run package` | writes the file for *From file…* |

Git has to be installed. Node comes with the build tools if the computer has none.

### Voice {#settings-voice}

The page is there while the plugin *Voice* is on.

**Reading aloud.** Press *Install* beside German, English or both, one after the
other. Drey fetches the speech program Pocket TTS and the voice
from github.com and huggingface.co, checks every file and speaks a sentence. The
line of the language says how much is fetched and how far it is. You can close
the page meanwhile.

- *Cancel*, a lost connection or closing Drey keeps what is loaded. Nothing goes
  on by itself: press *Continue* or *Retry*, or *Discard* to delete it.
- *Remove* deletes a language, and the program with the last one. Uninstalling
  Drey deletes both.
- The language of an answer decides which voice reads it. With one language
  installed, that one reads everything.
- *Speed* makes the voice faster than the model speaks, without raising it, and
  *Try it* lets you hear a sentence.
- *Install* works on Windows with an ordinary (x64) processor. On other systems
  you can use own files.

**German and English in one voice.** This voice reads German, English and sentences
with both. It needs an NVIDIA or AMD graphics card with 6 GB of memory of its own;
its line says when yours does not fit. The processor needs AVX2, as most
since 2015 have; Drey sees that only after the download. *Install* fetches 2.4 GB and tests the card with a
sentence, which can take a minute.

- After that it reads both languages. Under *Reading aloud* you can choose another
  voice for each language.
- While it reads, and for five minutes after, it takes 3 GB of graphics memory.
  When another program needs that memory, the voices for German and English read.
- If it fails, Drey says so, and the voices for German and English read on. *Try
  it* gives it another try.
- If it cannot say a sentence, they read the rest of that answer. If it becomes too
  slow while it reads, they read the next answers, and Drey tries it again after five
  minutes. Drey says both once.
- A `.spk` file in the model folder under *Own files* is one more voice for both
  languages.
- *Cancel*, *Continue*, *Discard* and *Remove* work as for a language.

**Own files.** Under *Own files* you can choose a speech program and a voice of
your own: the program (`pocket-tts`; on Windows an `.exe`) and a model folder with
the model, its tokenizer, its `.yaml` description (in the folder or beside it) and
at least one voice, a `.safetensors` file. *Use own files for* says which answers
they read. Drey changes nothing in these folders. If something is missing or does
not fit, the page says what.

**Speech recognition.** Press *Install* under *Listening*. Drey fetches 485 MB from
registry.npmjs.org and github.com, checks and unpacks them, and starts the
recognition once. It takes 707 MB on the disk. *Cancel*, *Continue*, *Discard* and
*Remove* work as for a voice. *Spoken language* is *Automatic*; if words come out
in the wrong language, choose German or English. *Send in a conversation after a
pause of* belongs to [talking](#talking).

### Dictating {#dictating}

The **Voice** plugin can also write down what you say, in German or English, on
your computer. Once the speech recognition is [installed](#settings-voice), the microphone
in the message field is Drey's:

- Press it and wait for *Listening…*. The first time that takes a few seconds.
  A blue edge, a blue microphone and moving bars say that the microphone is on.
- Your words appear where the caret stood while you speak. Nothing is sent by
  itself.
- Press the microphone again, press `Esc`, or type: the microphone goes off and
  the last words still arrive. `Enter` sends the message with the last word.
- The microphone also goes off after 60 seconds without a word, when you open
  another chat or close the chat, minimize the window or lock the computer.
- A grey microphone says why it cannot listen: point at it. A press tries again.
- While you dictate, no answer is read aloud.
- The command *Dictate into the chat, or stop dictating* does the same from
  anywhere in the window; you can give it a key.

The sound stays on your computer and is not saved. The words are like typed ones:
until you send them they are kept as a draft, and with a model on the web they go
there when you send them. While it listens, and for five minutes after, the
recognition takes about 1 GB of memory.

### Talking with Pia {#talking}

With a voice and the speech recognition installed, you can talk with the chat. Press the
button with the sound waves in the message field, between the loudspeaker and the
microphone:

1. Speak. Your words appear in the field.
2. Pause. After one second a ring closes around *Send*, after two the message
   goes. Speak on, and the ring is gone.
3. While the answer is written and read aloud, the microphone is off. Then it goes on
   again by itself.

- **Interrupt:** press the microphone. The voice is silent and you speak. While the
  model still works, your message waits until it is done.
- **Correct:** type, click into the text or select some of it. Nothing is sent by itself and the
  microphone goes off. `Enter` sends, and the conversation goes on.
- **Cards and dialogs** are never answered by voice. While one waits for you, the
  microphone is off, and the voice says once that it needs your decision. It is off as
  well while you attach a file or choose a model.
- After more than two minutes of work the answer is read, but the microphone stays off
  until you press it.
- **End it** with `Esc`, the button or a press on the blue microphone. What was
  recognized stays in the field. It also ends where [dictating](#dictating) ends by itself,
  and when you talk or dictate in another window.
- **The pause** is set under *Listening*: 1.5 to 5 seconds, or *Only when I press
  Send*.
- A grey button says what is missing: point at it.
- The command *Talk, or end the conversation* does the same from anywhere
  in the window; you can give it a key.

The loudspeaker is on during a conversation and is afterwards as it was. A message goes
to the model you chose, as if you had typed it.

### About and updates {#settings-about}

- **Check for updates on start** asks GitHub for the newest version, and with your
  Git for the plugins [*From Lariscus*](#settings-panels-plugins). Nothing about your
  notes is sent. Downloading and installing always wait for
  your click.
- **Versions** says what Drey looks for. *Stable* gets finished releases.
  *Development* gets the newest state of Drey, which is tested less. With *Stable*
  chosen on a development state, Drey stays on it until a newer stable version is
  out: it never goes back to an older one.
- *My versions*, on Windows, is for versions of Drey that you build yourself. Drey offers
  those from the **Folder** you choose and asks GitHub nothing. Before each installation it
  keeps the running version and your settings. **Mark as working** makes the running version
  the one that **Go back…** leads to. While you talk about Drey or your plugin, Pia can offer a
  waiting version on a card; **Install…** brings the usual question. Going back returns the settings to what they were then
  and says which ones you had changed; notes, tickets, chats and unsaved text stay. If a new
  version does not start, a box asks after three minutes whether to go back. The entry
  *Drey, last version that worked* in the Start menu asks the same at any time. If Drey
  cannot finish a change when it starts, it names the cause and lets you try again or start
  as it is.
- If a plugin you installed would not run with the new version, the update message
  names it before you download.
- On Windows, what runs in Drey Service, such as agents and terminals, goes on during the installation when the
  new version does not change the service. Otherwise agents pause and go on after it. If that is not
  possible at the moment, Drey says why and you choose: *Wait*, *Install anyway* or *Cancel*.
  On Linux it always goes on.
- **Skip this version** in the update message keeps it quiet until the next one.
- The **portable** Windows file and the Linux **.deb** package do not update
  themselves; Drey opens the download page instead, and *Versions* is greyed. The installer version and
  the AppImage do.

---

## 19. Getting help

The **Help** menu, also behind the **?** at the foot of the rail, offers:

- **User manual** (`F1`): this document.
- The manuals of the plugins you installed, such as **Crew manual**.
- **Keyboard shortcuts**: every command with its keys, as they are set now.
- **Check for updates**.
- **About Drey**: version and open-source licenses, those of your plugins included.

Questions and reports are welcome at
[github.com/lariscus/drey](https://github.com/lariscus/drey/issues).

---

## 20. The most useful keys

`Ctrl` is `Cmd` on a Mac keyboard. *Help → Keyboard shortcuts* has the full list,
and Settings → *Keyboard shortcuts* changes them.

| Keys | What they do |
| --- | --- |
| `Ctrl+N` | new note |
| `Ctrl+S` | save |
| `Ctrl+P` | go to a file |
| `Ctrl+Shift+P` | run a command |
| `Ctrl+F` | find in the note |
| `Ctrl+Shift+F` | search in all notes |
| `Ctrl+T` | insert a template |
| `Ctrl+Enter` | mark a task as done |
| `Ctrl+Alt+M` | comment on the selection |
| `Ctrl+B`, `Ctrl+Alt+B` | show or hide the left or right dock |
| `Alt+Left`, `Alt+Right` | back and forward |
| `Alt+Shift++` | divide the document area: new area on the right |
| `Alt+Shift+-` | divide the document area: new area below |
| `Ctrl+Alt+Shift+arrow` | move the tab to the area on that side |
| `Ctrl+Alt+Z` | zen mode |
| `Ctrl+Alt+N` | quick capture, from any program |
| `Ctrl+,` | settings |
| `F1` | this manual |

---

## 21. Where your data lives

| What | Where |
| --- | --- |
| Notes, templates, chats, attachments | in your workspace's folders, as ordinary files |
| Comments on a note | beside it, `<note>.md.review.yaml` |
| The description of a workspace | `.drey/workspace.md` in its main folder |
| What Pia remembers about you | `.drey/pia/` in the folder for new workspaces |
| What she remembers about a project | `.drey/memory/` in its main folder; in a git repository each change is a commit |
| Program settings and encrypted API keys | `app-config.json` in the user data folder |
| The list of your workspaces and folders | `workspace-config.json` and `vault-config.json` in the user data folder |
| Earlier versions of notes | `history/` in the user data folder |
| Plugins you installed | `plugins/` in the user data folder |
| A Node that *New plugin…* downloaded | `%LOCALAPPDATA%\Drey\plugin-tools`, on Linux `~/.local/share/drey/plugin-tools` |

The user data folder is `%APPDATA%\drey` on Windows and `~/.config/drey` on
Linux.

To move to another computer, copy the workspace folders and choose *Add
workspace…* there. API keys have to be entered again.

---

## 22. Troubleshooting

- **Pia does not answer.** Check in Settings → AI model that *Use
  language models* is on and a model is chosen, then *Test connection*. The *Request
  log* on that page shows the exact error. 401 or 403 means the API key is wrong.
- **Pia says she cannot read or change a note.** Look at *Notes* in
  Settings → Pia → *Profiles*, in the profile of the chat, and at the workspace's [access card](#access).
- **A program connected over MCP changes nothing.** Its change waits for your
  answer in Drey's window.
- **New files from another program do not appear.** Choose *Refresh* in the menu
  of the Files head, or switch on *Watch for external changes*.
- **A panel is missing.** Look behind the `⋯` at the top of the dock or in the
  *View* menu, then in Settings → *All plugins*.
- **Source control is empty.** The folder is not in a Git repository, or Drey
  does not find Git: set its path in Settings → *Git*.
- **Quick capture does nothing.** Another program uses the same keys; choose
  others in Settings → *Keyboard shortcuts*.
- **A search misses a note.** Check where it looks: *Note*, *Folder* or
  *Workspace*, below the field. Files that
  Git ignores are not searched.

---

*Manual for Drey {{MANUAL_VERSION}}, last changed {{MANUAL_GENERATED}}.*
