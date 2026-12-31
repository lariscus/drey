# Search

**Decision:** Drey searches for the words themselves, not for their meaning. The owner's search across notes asks an **index** that lives in memory only and is built again after each start. A model's word search uses no index: it opens the notes each time. No index is stored on disk.

## Introduction and goals

**Problem it solves:** a vault is a folder with plain files. The owner remembers that a sentence exists, but not where. A model that answers a question about the notes has the same problem. Both need a place to go to: a file, a section, a line.

Say you once wrote down that your boat needs new fenders. The note is called `boats/Trip.md`:

```markdown
Spring checklist for #sailing.

## Rigging #todo
- [ ] Order new fenders 📅 2027-03-01
Sizes are in [[Harbour list#Berths|the berth list]].
```

There are several ways back to it. You can type `fenders` into the Search panel, or for `#todo`. You can type `trip` to open the file by its name. You can look at your open tasks, or at the notes that link to *Harbour list*. Or you ask the Assistant, and it searches for you. This page explains what happens in each case, and which part of Drey does the work.

Search has to meet these goals:

- **A search across all notes answers at once,** even with thousands of notes.
- **A hit is what the notes say now.** Text that is not saved yet counts, and a note changed in Drey is found by its new text. For changes by other programs, see [below](#when-an-index-is-built-kept-current-and-dropped).
- **An incomplete answer says so.** "Nothing found" must not mean "not read yet" or "could not be read".
- **A model sees only what it may see.** The owner sees everything.

### The ways to search

| Search | Who asks, and how | Looks at | A hit is |
|---|---|---|---|
| **Search panel** | Owner, `Ctrl+Shift+F` | Text and tags of all notes, or of one | A section |
| **[Page of a topic](topic-page.md)** | Owner, by a click on a tag | Tags of all notes | A section, whole and by date |
| **Tasks panel** | Owner | Task lines | A task |
| **Find in note** | Owner, `Ctrl+F` | The text of the open document | A place in the text |
| **Go to file** | Owner, `Ctrl+P` | Names and paths of all files | A file |
| **Link completion** | Owner, by typing `[[` | Names and paths of notes | A note |
| **Backlinks** | Owner, by opening a note | Links in all notes | A line that links here |
| **`vault_search`** | Model | Text of the notes, or tags | Lines; with tags, a section |
| **`tasks_list`** | Model | Task lines | A task |
| **`repo_grep`** | Model | Files of a code repository, through git | A line |

A **section** is a heading with the text up to the next heading. The text before the first heading is a section too. The [glossary](#glossary) lists all terms.

## Context and scope

This page covers how a question finds its answer, and the indexes behind it. Two neighbours have pages of their own: what a model gets is on [A model searches](search/a-model-searches.md), and replacing text in many notes is on [Changing many notes at once](search/changing-many-notes.md). Searching the web is not covered. Neither are the lists of Crew. The notes view on a paired phone has a search of its own (`NotesService`), with the word rules of `vault_search`; only what it leaves out is told [below](#what-git-ignores).

| Neighbour | What passes between it and search |
|---|---|
| Owner | Asks, opens a hit, can refresh by hand. |
| Vault folders | Deliver the notes. Only `.md` files are notes. |
| Plugins *Tasks* and *Backlinks* | Own one index each, answer from it and draw their own panel. |
| Plugin *Tags* | Gives the colors and roles of tags, and renames a tag in all notes. It takes the tags from the section index. |
| Models: Assistant, Pia, workers of Crew, programs on the MCP server | Search through tools. |
| Editor and open tabs | Give text that is not saved yet, and show the hit. |

### What plugins can do

| Plugin calls | Result |
|---|---|
| `ctx.search.queryProvider` | It gets the `SectionSearchProvider` of the core: hits and tag names from the section index. |
| `ctx.tasks.registerTaskQuery` | It answers all questions about tasks, as a `TaskQueryProvider`. Again only one; today it is Tasks. |
| `api.ui.createFindHeader` | It gets the head of the Search panel, a field with chips and a choice of scope, for a panel of its own. |
| `api.search.searchSectionsPage` | It gets hits from the section index, page by page. |
| `ctx.vault.sweepNotes` | It takes part in the shared reading of a vault, for an index of its own. |

## Solution strategy

- **Words, not meaning.** Someone who knows today's AI tools expects a search that finds "boat" for the question "ship". Drey had one, built on embeddings, and removed it: its hits did not fit the question, it missed words that stood in a note, and it needed a model to download ([ADR-0072](../../09_architecture_decisions/0072-vault-context-by-text-search.md)). A model can search again with another word.
- **The owner's search asks an index, a model's search opens the files.** The owner expects the answer at once and searches everything. A model needs exact lines, and often looks only into one folder or one note. For that, reading is fast enough, and the answer is never old.
- **Names need no index.** The window holds the file tree anyway. *Go to file* and link completion look there.
- **An index is a copy that can be thrown away.** The notes are the truth ([INV-SYS-01](../README.md#inv-sys-01-notes-are-plain-files-everything-derived-is-rebuildable)). While Drey is closed, other programs can change them, and a stored index would then start with old entries. An index in memory starts with the notes as they are. The price is one reading of all notes at each start.
- **Read once, for everybody.** Three indexes need the text of all notes. Each note is read once and shown to all three.
- **The owner sees hits while he types.** Going over all sections takes milliseconds, so a search costs less than a key press. A regular expression has no such limit and runs on a thread that can be ended ([ADR-0154](../../09_architecture_decisions/0154-search-is-part-of-the-core.md), proposed).
- **The window does not wait.** It opens first, the indexes fill behind it, and whoever asks too early is told.

## Building block view

### Level 1: who holds what

![Above, the owner and a model. In the window: Find in note, Go to file, link completion, the Search panel and the panels of plugins stand over the file tree and the open tabs. In the main process: the three indexes stand over the shared reading of a vault, beside the vault toolset with the read point. Below, the vault folders](search-parts.svg)

*Only the three indexes are prepared before somebody asks. Everything else looks at what is there anyway: an open text, the file tree, the files.*

### Level 2: from the question to the answer

```mermaid
classDiagram
    direction TB
    class FindPanel {
        widget
        focus()
    }
    class TasksPanel {
        widget
        open()
    }
    class SearchSession {
        state
        typed()
        run()
        loadMore()
        allHitsWithText()
    }
    class PaletteService {
        items
        show(mode)
    }
    class LinkLocator {
        noteNames(vault, note)
        locate(target)
    }
    class VaultService {
        trees
        refresh()
    }
    class PluginHost {
        getSectionSearchProvider()
    }
    class SectionSearchProvider {
        <<interface>>
        search(query, scope)
        searchPage(query, scope, page)
        whenIndexed(scope)
        unread(scope)
        vocabulary()
    }
    class TaskQueryProvider {
        <<interface>>
        query(options)
        whenIndexed(vault)
        unread(vault)
    }
    class SectionSearch {
        page(query, scope, page)
        all(query, scope)
    }
    class SectionIndex {
        filesInScope(scope)
        state(vault)
    }
    class TaskIndex {
        all()
        state(vault)
    }
    class VaultTools {
        list()
        call(name, args)
    }
    FindPanel --> SearchSession : runs a search
    SearchSession --> PluginHost : one page of hits
    PluginHost --> SectionSearchProvider : passes the query on
    SectionSearchProvider --> SectionSearch : compares sections
    SectionSearch --> SectionIndex : reads sections
    VaultTools --> SectionSearchProvider : tag filter only
    VaultTools --> TaskQueryProvider : task list
    TaskQueryProvider --> TaskIndex : reads tasks
    TasksPanel --> TaskIndex : its list
    PaletteService --> VaultService : names and paths
    LinkLocator --> VaultService : names and paths
```

*An arrow means "calls". Only the most important methods and calls are shown. The Backlinks panel is missing here. Like the Tasks panel it asks the main part of its own plugin directly.*

#### `FindPanel`: the field and the list

`FindPanel` draws the search field, the row with the scope and the switches, the list of hits and Replace. It is a part of the core and stands in the dock under the id `find`.

The panel does not know what matches. [The Search panel](search/the-search-panel.md) describes its inside.

#### `TasksPanel`: the list of tasks

The Tasks plugin draws its own panel, with a field and a scope of its own. A search does not touch it. [Tasks](../building-blocks/plugins/tasks/README.md) has the details.

#### `SearchSession`: one search of the owner

`SearchSession` holds the query, the options and the hits. It decides **where** to look: in the tab, for notes that are not saved; in the index, for all others. It asks for the hits in pages of 100, puts both sources into one order and drops an answer that arrives after a newer search has started.

Because the state lies here and not in the panel, a panel that is closed and opened again shows the same hits. The session knows no DOM.

#### `PaletteService`: Go to file

`PaletteService` makes the list for `Ctrl+P`. It takes all files from `VaultService` and lets `fuzzyScore` compare each name with what you typed. The same overlay lists the commands, when the text starts with `>`.

It never opens a file to look into it. So it cannot find a word in a note.

#### `LinkLocator`: names for links

`LinkLocator` turns the file trees into a table from names to notes, a `NoteIndex` for each vault. Link completion reads the names from it, and a click on a link looks up its target. A rename of a note asks the same function, `resolveLinkTarget`, so all three agree about where a link leads. Angular computes the table again when a tree changes, so nobody has to keep it current. [Links between notes](links.md) tells more.

#### `VaultService`: the file tree

`VaultService` holds the tree of each vault in the window: folders, names and paths, but no text. It loads a tree again after a file operation, and when the main process reports a change. If a vault cannot be read at that moment, the tree from before stays, and the Files panel says "Could not be read".

#### `PluginHost`: the way between window and plugin

A search from the window reaches the main process here. `PluginHost` checks the shape of the query, drops options it does not know and hands the query to the registered provider.

It also carries the news in the other direction: it tells the plugins that a note was saved or a file has changed.

#### `SectionSearchProvider`: the contract for sections

This interface is what the vault toolset, the tag completion in the editor and the plugins use to ask about sections. The Search part of the core fulfils it (`createSearchPart`), from the section index. The colors and roles of tags come from the Tags plugin and are added by the core.

`whenIndexed` is the important method for models. It waits until the first reading is through, and names the vaults that could not be read. `unread` adds the single folders and notes that the index misses.

#### `TaskQueryProvider`: the contract for tasks

The same for questions about tasks. The Tasks plugin fulfils it, and `tasks_list` asks it. `whenIndexed` and `unread` work as above, for one vault or for all.

#### `VaultTools`: search for models

`VaultTools` offers search to a model as a tool, together with reading and writing. The same class serves the Assistant, the MCP server, Pia and the workers. It applies the rules about what the caller may see. [A model searches](search/a-model-searches.md) follows such a call.

### Level 2: how an index stays current

```mermaid
classDiagram
    direction TB
    class NoteManager {
        saveNote(note)
    }
    class VaultWatcher {
        syncFromConfig()
    }
    class VaultChangeAnnouncer {
        announceExternal(changes)
        announceFullRefresh(vault, force)
    }
    class PluginHost {
        emitNoteSaved(event)
        emitVaultChange(event)
    }
    class ShownIndexes {
        show(vaults)
        requestRebuild(vault)
        state(vault)
        unread(vault)
    }
    class SectionIndex {
        reindexFile(vault, path, text)
        removeFile(vault, path)
    }
    class TaskIndex
    class BacklinkIndex
    class SweptNoteIndex {
        state
        ready()
        requestRebuild(force)
        records()
    }
    class NoteSweeper {
        sweep(request)
    }
    class VaultManager {
        listVaults()
        searchableStats(vault)
        readNoteText(path, vault)
    }
    class GitIgnoredPaths {
        enter(folder, names)
        ignores(path)
    }
    NoteManager --> PluginHost : saved, with the text
    VaultWatcher --> VaultChangeAnnouncer : another program wrote
    VaultChangeAnnouncer --> PluginHost : which files changed
    PluginHost --> SectionIndex
    PluginHost --> TaskIndex
    PluginHost --> BacklinkIndex
    ShownIndexes <|-- SectionIndex
    ShownIndexes <|-- TaskIndex
    ShownIndexes <|-- BacklinkIndex
    ShownIndexes --> SweptNoteIndex : one for each vault
    SweptNoteIndex --> NoteSweeper : asks for a round
    NoteSweeper --> VaultManager : lists and reads
    VaultManager --> GitIgnoredPaths : what does git ignore?
```

*An arrow means "calls", one with a hollow head "is a". `TaskIndex` and `BacklinkIndex` have the same methods as `SectionIndex` for staying current. Between `PluginHost` and each index stands the main part of Search, Tasks or Backlinks, which is left out here.*

#### `SectionIndex`, `TaskIndex`, `BacklinkIndex`: what is remembered

Search, Tasks and Backlinks each have their own index and decide what one entry looks like: a section, a task or a link. They do not know which vaults have an index, nor when a note must be read again. Both are the same for all three, and `ShownIndexes` and `SweptNoteIndex` do it for them.

#### `ShownIndexes`: which vaults have an index

`ShownIndexes` is the base class of the three. It holds one table for each vault of the open workspace and none for any other. When the workspace is switched, it learns the new vaults first and drops the tables of all others at once, before it reads a single note. It also refuses a saved note whose vault has been left in the meantime. The function `shownVaultRounds` beside it leads such a reading of all vaults.

#### `SweptNoteIndex`: what is known and what is old

This class keeps the entries of one vault, and for each note the size and the time of the file at the moment of reading. Comparing these two values shows which notes have changed, without opening them. It also knows whether the first reading is through (`state`) and what the last one could not read (`unread`), and settles which text wins when a note is saved during a reading.

#### `NoteSweeper`: the shared reading

`NoteSweeper` goes over all notes of a vault once and serves every index that asked. Such a pass is called a **round**. It lists the notes, asks each index which ones it wants, opens those and hands out their text. It does not know what they do with it.

#### `VaultManager`: the notes on disk

`VaultManager` lists the notes of a vault with size and time, and reads one of them. What it lists decides what an index can hold: it leaves out folders that start with a dot, top folders that start with `_`, and a vault that lies inside another one. For a search (`searchableNotes`) it also leaves out what git ignores. The walk over the folders is `listSearchableNotes`. A folder that it cannot open does not end the walk: it goes on with the others and reports this one.

#### `GitIgnoredPaths`: what git ignores

`GitIgnoredPaths` answers for each path whether git ignores it. It reads the ignore files itself while the folders are walked, and never starts git. [What git ignores](#what-git-ignores) has the rules.

#### `VaultChangeAnnouncer`: news about files

A tool of a model, a plugin that wants its change to be seen, and the watcher report here. The announcer first tells the plugins, so that their indexes follow, and then the window, so that the file tree follows. A change in the Files panel, a new note too, does not pass through here, unless something moves to another vault: it goes to `PluginHost` directly, because the window loads the tree again itself.

#### `NoteManager`: news about a saved note

`NoteManager` saves the note of an open tab and passes the saved text along, so no index has to read the file.

#### `VaultWatcher`: news from outside Drey

`VaultWatcher` notices changes by other programs, if the owner has switched it on, in every folder of the open workspace. By default it is off. It leaves out the folders that git ignores.

## Runtime view

### From the key press to the hit: the Search panel

You press `Ctrl+Shift+F`, type `fenders #todo`.

```mermaid
sequenceDiagram
    actor O as Owner
    participant F as FindPanel
    participant S as SearchSession
    participant H as PluginHost
    participant T as SectionIndex
    O->>F: "fenders" and the tag
    F->>S: the field changed
    S->>S: wait 150 ms for the next key
    S->>S: check the query
    S->>S: which tabs have unsaved text?
    S->>H: is the index complete?
    H-->>S: yes
    S->>S: search the unsaved texts
    S->>H: first page, without these notes
    H->>T: compare each section
    T-->>H: 100 hits, and the number of all
    H-->>S: the page
    S->>S: merge both lists
    S-->>F: show
    O->>F: click on a hit
    F->>O: the note opens at the line
```

*For the search, `PluginHost` stands for the whole way into the main process and to the `SectionSearchProvider`.*

1. **The field.** A `#word` followed by a space becomes a chip, the rest stays text. The search starts 150 ms after the last key, from two letters on, and at once with `Enter`, a chip, a switch or another scope.
2. **The check.** `patternError` looks at a regular expression. A broken one ends here, with a message instead of an empty list.
3. **Two sources.** A note with unsaved text would be found by its old text in the index. The session therefore leaves such notes out of its question and searches the text in the tab itself, with the same functions. The list marks these hits as unsaved.
4. **The comparison.** `SectionSearch` goes through all sections of the chosen vaults, one after another. All words and all tags have to be in the same section. It counts every hit, but builds an excerpt only for those on the page. A regular expression is compared on [a thread of its own](search/the-search-panel.md#a-pattern-that-does-not-end).
5. **The next pages** are fetched while you scroll. They come from the index as it is at that moment. Hits that are already shown stay as they are, even if a note changes. A new search shows the new state.
6. **The click** opens the note in its own vault, at the line with the first found word.

If the scope is **Note**, steps 3 and 4 become one: the session searches the text of the tab and asks no index at all.

To change **what matches**, change `compileSectionMatcher`. To change **what an entry holds**, change `sectionRecordsFor`; index and unsaved tabs both use it. To change **the order**, change `orderedFiles` with `pageOf`, and `inHitOrder`, together, because the first two order the pages and the last merges the unsaved hits into them.

### Showing the open tasks

In the mode *Tasks* the field is the same, but the Tasks plugin fills the list. Its window part holds a copy of all tasks and fetches it again whenever the task index reports a change. So this list follows while you type and while notes change. For a note with unsaved text it reads the tasks from the tab.

The words are compared with the task and its heading, not with the rest of the section. The owner can sort by file, due date or priority.

### Opening a file by its name

1. `Ctrl+P` opens the palette. Before you type, it shows the files you visited last. The one on the screen is not at the top, so `Ctrl+P` and Enter lead back to the previous file.
2. On each key, `fuzzyFilter` compares the text with all names. The letters must occur in the right order, but there may be gaps: `hbl` finds `Harbour list.md`. Letters in a row and at the start of a word count more, and a match in the name counts more than one in the path.
3. The best 60 are shown. Enter opens a file with `EditorService.openFile`, `Ctrl+Enter` opens it beside the current one.
4. If nothing matches, the palette offers to create a note of that name.

The palette sees what the file tree sees: all files, not only notes, in all vaults of the workspace.

### Finding a word in the open note

This is the search of the editor component CodeMirror, and Drey uses it as it is. It works on the text on the screen, saved or not. It knows neither sections nor tags. A replacement is an ordinary edit, so it can be undone.

### A model searches

A model decides for itself whether it searches and for what. Drey never adds hits to a question on its own. For a word search, `vaultSearch` lists the notes without what git ignores, leaves out what the caller may not see, opens the others and returns lines with their numbers. Only a filter by tag asks the section index. The page [A model searches](search/a-model-searches.md) has the flow, the limits and the differences from the Search panel.

### Starting Drey: the first round

```mermaid
sequenceDiagram
    participant W as Window
    participant C as Core
    participant P as Search, Tasks, Backlinks
    participant N as NoteSweeper
    participant V as Vault folder
    C->>P: activate
    Note over P: register themselves, read nothing
    W->>C: VaultService: refresh all vaults
    C->>C: wait until all plugins are active
    C->>P: refresh, no vault named
    P->>P: drop the indexes of vaults that are gone
    par for each vault of the workspace
        P->>N: each of the three asks for a round
        N->>V: list the notes, with size and time
        loop each note, one after another
            N->>V: read
            N->>P: the text, for all three
        end
        N-->>P: done
        P->>P: put the new entries in place
    end
    P-->>W: something is new, ask again
```

The window sets this off. It asks for a refresh as soon as it loads, and the core holds the request back until every plugin is active. A plugin that is not active yet would miss it.

`NoteSweeper` waits for one turn of the program before it begins. In this short time the requests of all three plugins arrive, and one round serves them all.

### Switching the workspace

The same refresh reaches the plugins when you open another workspace. `shownVaultRounds` asks which vaults are open now, hands them to `ShownIndexes`, and tells the window that something is new. From then on no search finds a note of the workspace you left. Only after that are the new vaults read, and until this is done the lists say that they are incomplete.

You may switch again before that is over. Then two such readings overlap, and only the last one counts: an older one may still know the vaults you have just left. A round that still runs for a dropped index opens no more notes for it.

### A note changes

```mermaid
sequenceDiagram
    participant X as Editor, or another writer
    participant C as Core
    participant P as Plugin with an index
    participant I as SweptNoteIndex
    participant W as Window
    alt saved in the editor
        X->>C: save
        C->>P: note saved, with its text
        P->>I: reindexFile(path, text)
    else written by a tool or a plugin
        X->>C: this file has changed
        C->>P: file written, path only
        P->>P: read the note
        P->>I: reindexFile(path, text)
    else it is not known which notes changed
        C->>P: refresh this vault
        P->>I: requestRebuild
        I->>I: a round, reads only what is new
    end
    P-->>W: something is new
```

The index never sends its content on its own. It only reports that something is new, and whoever shows it asks again: the tag completion, the task list, the Backlinks panel. The hits of a search in the Search panel are not asked for again.

## Crosscutting concepts

### The indexes in memory

An **index** is a table in the main process. For each note of a vault it holds what was found there. From the example above, the three indexes keep this:

| Index | Entries for `boats/Trip.md` |
|---|---|
| **Section index** (Search, `SectionIndex`) | Line 1, no heading, tag `sailing`, the sentence. Line 3, heading *Rigging #todo*, tag `todo`, the two lines below it. |
| **Task index** (Tasks, `TaskIndex`) | Line 4, "Order new fenders", open, due 2027-03-01, below *Rigging #todo*, tag `todo`. |
| **Link index** (Backlinks, `BacklinkIndex`) | Line 5, a link to `Harbour list` at `Berths`, with the text of the line. |

The section index holds the full text of all notes, and a second copy in lower case without accents, so it needs the most memory. The thread for regular expressions holds a further copy while patterns are in use. The link index keeps a link as it was written. Which note `Harbour list` stands for is worked out when the Backlinks panel asks. So the answer is right after a rename, without reading a link again.

Besides these, there are some smaller copies. They are not built from the text of all notes, or are taken from an index:

| What | Where | Built | Current through |
|---|---|---|---|
| File tree of each vault, `VaultService` | Window | When the window loads | Loaded again after each reported change of the vault |
| Names for links, `NoteIndex` in `LinkLocator` | Window | When first needed | Computed again when a file tree changes |
| Tag names and colors, `TagVocabularyService` | Window | When first needed, and when the section index is ready | Fetched again after each change of the section index |
| All tasks, in the window part of Tasks | Window | When the plugin starts, and when the task index is ready | Fetched again after each change of the task index |

**Nothing of all this is stored on disk.** Only the options the owner chose in the Search panel and the Tasks panel are kept, in the storage of the window. This means today:

- Each start reads every note of the workspace once. Until this is done, the searches that need an index are incomplete.
- The same happens when the workspace is switched, for the notes of the other one.
- No index has to be moved, repaired or deleted, and none can be out of date after Drey was closed.
- No copy of the notes lies outside the vaults because of search.

#### When an index is built, kept current and dropped

A round looks at the size and time of all notes, but opens only those that are new, have changed, or were saved or reported since the last round. In the first round, that is all of them.

| What happens | What is read | When it is visible |
|---|---|---|
| Drey starts, or a vault is added | All notes of the vault | After the round |
| You save a note | Nothing: the saved text is taken | A moment later |
| You create a note | This note, so that its Backlinks panel is right before you save it for the first time | A moment later |
| Drey, a plugin or a model writes a note and reports it | This note, by each index | A moment later |
| A plugin or a model deletes a note | Nothing: the entries are dropped | A moment later |
| You delete, rename, move or copy in the Files panel | A round; over all vaults, if something moves from one to another | After the round. The entries of a deleted note are dropped a moment later |
| A new daily note is saved for the first time, or a note is saved under a new name | This note, then a round over all vaults | After the round at the latest |
| Git changes files, through Drey | The changed notes. If they are not known, a round | A moment later, or after the round |
| Another folder is chosen for templates or prompts | A round over all vaults | After the round |
| Another program changes files, watcher off (default) | Nothing | After your next refresh, or another round |
| The same, watcher on | The changed notes, in every folder of the open workspace | After a short pause |
| You press *Refresh* | All notes of all vaults, whether changed or not | After the round |
| You switch the workspace, or remove a vault | All notes of vaults that are new | What is gone disappears at once, what is new shows after the round |
| A `.gitignore` changes | Nothing by itself. The next round goes by it | After the next round |
| You quit Drey | Nothing: the indexes disappear with the process | |

- **Rounds do not pile up.** Requests that arrive during a round are answered together by one more round. Two rounds of one vault never run at the same time; different vaults are read side by side.
- **A round changes the index in one step.** It fills a new table, and the old one answers until the new one is complete.
- **The newer text wins.** If you save or delete a note while a round is running, the round may have read the old text already. The index keeps yours.
- **The changes of one vault keep their order.** `shownVaultQueue` lets each wait for the one before. A deletion cannot be overtaken by the save it follows.
- **Only vaults of the open workspace and the notes folder have an index.** Crew also writes in others. `shownVaultQueue` drops this news, and the notes are read when you switch there.
- **Quitting needs no care.** A round that is still running is broken off. It only reads, so nothing can be left half done.

A change that leaves size and time as they were is not noticed by a round. *Refresh* finds it, because it opens every note.

#### While an index is not ready

This is the time from the start, or from adding a vault, to the end of the first round. The index then holds nothing, or only the notes saved since.

| Who asks | Gets |
|---|---|
| Owner, in the Search panel | The hits found so far, with the line "The index is still being built." The search runs again by itself when the index is ready. The panel does not say "No matches" during this time. |
| Owner, in the lists of tasks and backlinks | What is there so far, with the same line. The list fills by itself. |
| Owner, with tag completion | The tags known so far, without a word about it. |
| Owner, in the scope *Note*, Find in note, Go to file, link completion | The full answer. No index is needed. |
| Model, searching for words | The full answer, because the files are read. |
| Model, filtering by tag or listing tasks | The full answer, but later: the call waits for the round. If the owner stops the turn, the waiting ends. |

The owner gets a partial answer and a model has to wait, because a model would take "nothing so far" for "nothing" and pass it on as a fact.

#### When something cannot be read

A drive is not connected, a folder is closed by the system, a sync program holds a file. The rest is searched all the same, and whoever asks is told what is missing.

What was read earlier stays in the index: the entries of a note that cannot be opened now, those of all notes below a folder that cannot be opened now, and the whole index of a vault that cannot be listed. The next round tries again. A note that was deleted is no gap; it is simply gone. The same holds for a note that was reported as written and cannot be read, because another program has it locked.

| Who asks | What is said |
|---|---|
| Owner, in the Search panel, the task list and the Backlinks panel | "Could not be read:" and the places by name, for example `Notes/archive`. A vault that cannot be read as a whole is named alone. Of each vault, three places are named and the others counted (`unreadNames`). |
| Owner, when a tag is renamed | The same places, in the dialog, because the old tag may stay there |
| Owner, in the Files panel | "Could not be read" on the folder or the vault |
| Owner, on a paired phone | The number of folders and notes that were not searched |
| Model | The name of the vault and the number of places, never their names |

None of the three panels says that there are no hits, tasks or backlinks while something is unread.

**A closed folder is neither named to a model nor counted for it.** Suppose `Partners` is marked *Deny* and also cannot be read. If the answer said "1 folder could not be read", the model would learn that something is there. So `openGaps` counts only places the caller may know of. [A model searches](search/a-model-searches.md#what-the-answer-says-when-something-is-missing) has all cases.

### Across vaults

A workspace often has several folders, for example the notes and one or two repositories. **Each folder is a vault of its own**, with its own file tree and its own three indexes. A search over the whole workspace therefore asks several tables and puts the hits into one list. If one vault lies inside another, its notes belong only to the inner one.

The owner chooses in the row below the field. The Tasks panel has the same row for itself. The words are short; the tooltip has the full name:

| Choice | What is searched |
|---|---|
| *Note* | The text of the open tab |
| *Folder*, in full *This folder* or *This folder and Notes* (default) | The main folder of the workspace, and the notes folder |
| *Workspace*, in a narrow panel *All* | All its folders, and the notes folder |

Go to file always covers the whole workspace, the main folder first. A model can name a vault; otherwise it searches all that it may use. The searches of the owner, the Assistant and the MCP server stay in the open workspace. Drey Service knows the folders of all workspaces: a worker of Crew searches those of its own project, and Pia searches every folder that her rights open to her, also in other workspaces.

**A hit is always a vault and a path.** Two vaults can both have a `README.md`, and these are two notes. The list shows the name of the vault for a hit from another folder and opens the note there. A model reads `vault:path`.

A link normally leads to a note of the same vault. Between the open project and the notes folder, and where the owner allows a vault to look elsewhere, links and backlinks also cross vaults. [Links between notes](links.md) has the rules.

### What matches

The Search panel compares like this:

- **Words** are parts of the text: `fender` finds "fenders". All words must be in one section, in the heading or below it. Options are upper and lower case, whole word, and regular expression.
- **Accents** make no difference: `cafe` finds "café", and `café` finds "cafe", also with *Match case*. [What is marked](search/the-search-panel.md#what-is-marked) tells how.
- **Umlauts and ß** can be typed written out: `Ueberweisung` finds "Überweisung" and `Straße` finds "Strasse". Only a real umlaut is read as two letters: `blue` does not find "blu".
- **Other forms of a word** are found by its ending: `Rechnungen` finds "Rechnung", `Häuser` finds "Haus", `companies` finds "company". Such a form has to be a whole word. *Match case*, *Whole word*, a regular expression, quotation marks and an open *Replace* switch this off.
- **A regular expression** is compared with each line, then with the whole section. It sees accents.
- **Tags** are `#words` in the text, outside of code. `#project` also finds `#project/frontend`. All tags must be in the same section. Tags alone are enough for a search.
- **The part before the first heading** has no heading, so the file name stands in for it, without `.md`. The word `trip` finds the first section of `boats/Trip.md`.
- **The order** is by path, then vault, then line. Notes that hold a word only in another form come after all others, and so do such sections within their note.

No search knows the language of a text or has a dictionary: `mouse` does not find "mice". The word search of a model treats accents, umlauts and other forms as the panel does; its search in earlier chats takes no other forms.

### What is not searched

| Left out | By whom |
|---|---|
| Files that are not `.md` | All content searches. Exception: a model names one text file. Go to file finds them by name. |
| Folders that start with a dot, and folders at the top of a vault that start with `_` | All searches over many notes, also Go to file and link completion. Exception: Pia and the workers do search top folders with `_`. |
| What git ignores | All searches over the text of many notes, and link completion. Go to file finds it. See [below](#what-git-ignores). |
| Folders named `tickets` | Pia and the workers |
| Folders for templates and prompts | Search panel, tasks, filter by tag. The word search of a model and the link index include them. |
| Saved conversations (chat notes) | The Search panel, unless the owner switches them on. The Assistant, Pia and the workers never search them. A program on the MCP server does, unless a *Private* rule closes them. |
| Comments on a note | All. They lie in a file beside it. |
| Private and denied folders, secret files, files on the list *Never read* | Models only. The owner's own search shows them. |

### What git ignores

A workspace can hold a code repository. There `node_modules` alone may bring thousands of `README.md` files that nobody in this workspace wrote. The repository already says that they do not matter: they stand in its `.gitignore`. So Drey leaves out of its searches what git ignores.

**It is left out where notes are searched, and only there:**

| Leaves it out | Still has it |
|---|---|
| The three indexes, and with them the Search panel, tags, tasks and backlinks | The Files panel. The tooltip says "Ignored by Git: not in search, tags and tasks" |
| The word search of a model, in Drey and in Drey Service | A model that names one such file in `path`, and `vault_list` |
| Renaming a tag across notes | Go to file |
| Link completion | A link that you click: the note opens |
| The search on a paired phone | The list *Recent* on the phone, because a note just written has to show there |

An open tab with unsaved text follows the same rule as its file: its note is not found and not renamed, before the save as after it.

If the Search panel finds nothing and something was left out, it says so: "No matches. Files that Git ignores are not searched."

**The rules come from the ignore files,** the `.gitignore` files on the way to a note and the repository's own `.git/info/exclude`. `GitIgnoredPaths` reads them during each walk over a vault, and `ignore-rules.ts` compares the patterns as git does. Git itself is not asked. So it works on a computer without git, and a vault outside of any repository costs only the look for a `.git` in the folders above it. In such a vault nothing is ignored, even if a `.gitignore` lies in it. A repository inside a vault follows its own rules, unless it lies in an ignored folder: then it is ignored with it.

**A vault can lie inside a larger repository.** You keep `notes/` in the repository of a project and open only this folder. Then the rules of the outer repository count too, if they mean single files or folders of the vault, such as `node_modules/` or `notes/draft*.md`. But the outer repository may ignore the vault as a whole, because your notes shall not be committed there: with `notes/`, `notes/*` or `*.md`, even with an exception like `!notes/keep.md`. Taken literally, this would empty the search of a folder that you opened to work with. Such a repository then has no say in the vault at all, and all notes are found. If the vault is itself the root of a repository, every rule counts.

**A link prefers what git does not ignore.** A built copy of `Palette.md` in an output folder must not take the links away from the real one. `resolveLinkTarget` therefore looks among the other files first and only then among the ignored ones. The click, link completion and the rename of a note all ask this one function ([which file a wiki link names](links/following-a-link.md#which-file-a-wiki-link-names)).

Two things git knows and Drey does not:

- A file that git tracks although a line in `.gitignore` names it counts as ignored here.
- The ignore file that a person sets for all repositories (`core.excludesFile`) is not read.

A note saved between two rounds is judged by the rules that the last round read.

### Rules

| Rule | Why | Held by |
|---|---|---|
| **An index holds nothing that is not in the notes, and is not written to disk.** | It could be wrong after the notes have changed outside Drey. | *Nothing.* |
| **An index reads all notes only through `sweepNotes`.** | Each further loop would read the whole vault once more. | *Nothing* for the rule. `note-sweeper.spec.ts` checks that a shared round reads each note once. |
| **A save or a deletion during a round beats the round.** | The old text would come back. | `swept-note-index.spec.ts` |
| **The changes of one vault are taken in order.** | A deleted note would stay in the index. | `shown-vault.spec.ts`, `first-round.spec.ts` of Search and Backlinks, `tasks-main.spec.ts` |
| **A vault outside the open workspace gets no index.** | A search over the whole workspace would show foreign notes. | `other-workspace.spec.ts` of Search and Backlinks, `tasks-main.spec.ts` |
| **The Search panel never says "No matches" while an index is being built or something could not be read.** | The owner would believe that the note does not exist. | `find-panel.spec.ts` |
| **After a switch no search finds a note of the workspace that was left.** | The owner would see, or replace, text in the wrong project. | `shown-indexes.spec.ts`, `other-workspace.spec.ts` of Search |
| **What git ignores is judged in one place, `GitIgnoredPaths`.** | Drey, Drey Service and the phone would find different notes. | `git-ignored-paths.spec.ts` and `vault-listing.spec.ts` for the rules; *nothing* stops another walk from judging for itself |
| **A model is not told of an unread place that is closed to it.** | The number alone would say that something is there. | `search-gaps.spec.ts`, `tasks-gate.spec.ts` |
| **A model waits for the index, or reads which vault is missing.** | It would report a gap as a fact. | `shared/vault-tools/search.spec.ts` |
| **A note with unsaved text is searched in its tab only.** | You would find the old text, or the note twice. | `search-session.spec.ts` for the Search panel |
| **A hit carries its vault.** | The same path in two vaults would open the wrong note. | `hit-list.spec.ts` for the list, `vault-tools.spec.ts` for a model |
| **The index and the unsaved tabs cut a note into sections with the same function.** | A hit would change when you save. | *Nothing.* |

## Architecture decisions

| Decision | What it settles here |
|---|---|
| [ADR-0017](../../09_architecture_decisions/0017-tags-as-labels-and-section-index.md) | A tag is a word in the text. Sections are the unit of a search, and their index lives in memory. |
| [ADR-0018](../../09_architecture_decisions/0018-manual-refresh-no-file-watcher.md), [ADR-0045](../../09_architecture_decisions/0045-optional-vault-file-watcher.md) | The owner refreshes by hand. A watcher exists, but is off by default. |
| [ADR-0044](../../09_architecture_decisions/0044-runtime-plugin-system.md) | The core has contracts for search and tasks. Tasks fulfils its one. |
| [ADR-0051](../../09_architecture_decisions/0051-multi-vault-registry.md) | Several vaults are open at once, and each has its own index. |
| [ADR-0061](../../09_architecture_decisions/0061-window-first-startup.md) | The window comes first, the indexes follow. |
| [ADR-0071](../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md) | All models search with one tool, which reads the files. |
| [ADR-0072](../../09_architecture_decisions/0072-vault-context-by-text-search.md) | No embeddings and no search by meaning. |
| [ADR-0116](../../09_architecture_decisions/0116-the-workspace.md) | Search and the indexes cover one workspace, the open one. What git ignores stays out of them. |
| [ADR-0141](../../09_architecture_decisions/0141-one-read-point.md) | One place decides what a model may see, for search too. |
| [ADR-0154](../../09_architecture_decisions/0154-search-is-part-of-the-core.md), proposed | The core owns the Search panel, the section index and Replace. Tasks is a panel of its own. A regular expression runs on a thread that can be ended. |

## Risks and technical debt

- **A long result does not show the best hit first.** The order is by path. `⚠ open` No decision says why. Recommendation: sections whose heading matches come first.
- **In Drey Service a pattern of a model has no time limit.** In Drey `vault_search` compares it on the thread that the Search panel uses. Drey Service has no such thread, so a pattern that does not end stops the service.
- **The rules for a match exist twice:** in Search for the owner, in the vault toolset for models. They differ in details that [A model searches](search/a-model-searches.md#how-it-differs-from-the-search-panel) lists.
- **A tracked file can be missing from the search.** If a line in `.gitignore` names a file that git tracks all the same, Drey takes it for ignored ([What git ignores](#what-git-ignores)).
- **The tag completion does not say that names are missing,** neither during the first round nor when a folder could not be read.
- **There is no measured limit** for the size of a vault or the length of the first round ([Large vaults](../concepts/large-vaults.md)).

## Glossary

| Term | Meaning |
|---|---|
| **Section** | A heading with the text up to the next heading, or the text before the first heading. |
| **Index** | A table in memory with what was found in each note of a vault: sections, tasks or links. |
| **Round** | One pass over all notes of a vault that serves all indexes. In the code it is called a sweep. |
| **Page** | A part of a long result. The Search panel loads 100 hits at a time. |
| **Provider** | What answers for a contract of the core: the index of the core for `SectionSearchProvider`, the Tasks plugin for `TaskQueryProvider`. |
| **Scope** | How far a search reaches: a note, a vault or all vaults of the workspace. |
| **Unsaved text** | Text that is in a tab, but not yet in the file. |
| **Watcher** | The optional part that notices when another program changes a file. |
