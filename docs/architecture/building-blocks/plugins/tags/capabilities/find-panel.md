# The Find panel

One panel finds text and tags in all notes, replaces text, and also shows your tasks. How does it get its hits, and why does it live in the Tags plugin?

## The idea

Say you look for everything about the fenders of your boat. You open the Find panel with `Ctrl+Shift+F` and type `fenders #todo`. The word with the `#` becomes a small chip, the rest stays text. The panel lists the sections that have both. You scroll, click a hit, and the note opens at that section.

The same field works for your tasks. You switch the panel from **Search** to **Tasks**, and the list below the field changes, while `fenders #todo` stays where it is. Such a list is called a **mode**. Search is the mode this plugin brings. Every other mode comes from another plugin, which registers it with the core. The panel does not know what a task is. It gives the mode the field's content and an empty box, and the mode fills the box.

Two details matter to you, although you rarely notice them:

- **Unsaved text is found.** You wrote "fenders" into a note a minute ago and have not saved it. The index does not know that yet. So the panel leaves such notes out of the question to the index and searches the text in the tab itself. These hits are marked as unsaved.
- **Long results come in pages.** A search for "the" can match thousands of sections. The panel loads 100 at a time and fetches the next ones as you scroll, or when you press the button at the end of the list. The number at the top counts all of them.

## Who takes part

```mermaid
flowchart TB
    subgraph TAGS["Tags, in the window"]
        FP["FindPanel<br/>draws field, list and menu"]
        SS["SearchSession<br/>the query and its hits"]
        SR["SearchReplace<br/>replace, with a preview"]
    end
    REG["FindModeRegistry (core)"]
    TK["Tasks plugin<br/>its list as a mode"]
    TABS["Open tabs (core)"]
    PROV["SectionSearchProvider<br/>in the main process"]
    TK -->|"registers"| REG
    FP -->|"which modes are there?"| REG
    FP -->|"runs a search"| SS
    FP --> SR
    SR --> SS
    SS -->|"notes with unsaved text"| TABS
    SS -->|"everything else"| PROV
```

*The session holds the state. The panel only draws it, so a panel that is closed and opened again shows the same search.*

| Component | Decides | Does not decide |
|---|---|---|
| `FindPanel` (made by `createFindPanel`) | what is drawn, and which mode is shown | what matches |
| `SearchSession` (made by `createSearchSession`) | how far the search reaches, which tabs are searched here, which page comes next | how a hit looks |
| `SearchReplace` (made by `createSearchReplace`) | which notes a replacement covers, and when you are asked ([Changing many notes at once](change-across-notes.md)) | how a note is written |
| `FindModeRegistry` (core) | the order of the modes, and that no name is taken twice | what a mode does |

## A search

```mermaid
sequenceDiagram
    participant P as FindPanel
    participant S as SearchSession
    participant T as Open tabs
    participant M as Tags, main-process part
    P->>S: run
    S->>S: is the pattern valid?
    S->>T: which notes have unsaved text?
    S->>M: is the index complete?
    S->>S: search the unsaved texts here
    S->>M: first page, without these notes
    M-->>S: 100 hits, and the number of all
    S->>S: put both lists into one order
    S-->>P: show
    opt the index was not ready
        S->>M: tell me when it is
        M-->>S: ready
        S->>S: run again
    end
```

*Two sources, one list. Each note is searched in exactly one of them.*

**1. What is searched.** You choose between *This note*, *This folder* and *Whole workspace* in the `⋯` menu (`openFindMenu`). A folder of the workspace is a vault. With a notes folder, *This folder* covers it as well and says so. For *this note* nothing is asked of the index: the text in the tab is cut into sections and searched right there, saved or not.

**2. The query is checked first.** A broken regular expression is shown as an error, not as an empty list.

**3. The unsaved tabs are taken out** of the question (`exclude`) and searched in the window (`searchOpenBuffers`), with the same functions the index uses. `unsavedNotes` says which tabs these are. The rule which notes belong to a search holds for them too, so an open template is not found either. Only the index knows what git ignores, so the main-process part is asked which of these notes are ignored (`ignored-notes`), and their tabs are left out.

**4. The hits are merged** by path, vault and line (`mergeLoadedHits`). While pages are missing, an unsaved hit that belongs further down waits for its page. Otherwise it would stand at the end of the list and jump when you scroll.

**5. An answer that comes too late is thrown away.** Each run gets a number. If you have started another search meanwhile, the number no longer fits.

**During the first build** the panel shows what it has with the line "The index is still being built", and runs the search again by itself when the build is over. It never says "no matches" during this time, because it cannot know.

**If something could not be read**, the panel names it: "Could not be read: Notes/archive." A hit that was read there earlier is still found. If there is no hit, this line stands alone, without "no matches". And if nothing was found, but the vaults hold files that git ignores, the panel says that [these are not searched](../../../../capabilities/search.md#what-git-ignores). All of this comes with the answer to the question whether the index is complete (`index-state`).

**The hits are a picture of one moment.** If a note changes afterwards, the list does not. Run the search again to see the new state. Further pages, however, come from the index as it is when you scroll.

**Export** reads all hits again with their full text and opens them as a new document. It is not limited to what you have scrolled to.

## How another plugin adds a mode

Tasks calls `ui.registerFindMode` with a name and a function `mount`. When you choose the mode, the panel empties its list, calls `mount` with the box and the current query, and keeps what it gets back. Each change in the field goes to the mode through `update`. Leaving the mode disposes of it. The mode also supplies its own rows for the `⋯` menu and the text in the header.

The panel remembers the mode you used last. If its plugin is gone, it falls back to Search.

Two commands lead into the panel. `search.open` shows the Search mode, and with a tag it starts a search for it: this is what a `Ctrl` click on a tag in a note does. `find.mode` shows a mode by name: this is what a click on a task reminder does.

## What moves to the core

**It is decided (2026-12-22) that search moves into the core.** Today the core only keeps the list of modes. If you switch Tags off, the Find panel is gone, and your task list with it, although Tasks is still on. It is planned and not built.

For a change today this means:

| Part | Today | Belongs to |
|---|---|---|
| The list of modes | core | core |
| The panel, its modes, `find.mode` and `search.open` | Tags | core |
| Matching a section, replacing text | Tags | core |
| The section index | Tags | open. [Search](../../../../capabilities/search.md#risks-and-technical-debt) recommends the core, because the panel would find nothing without it |
| Colors, roles, renaming and merging a tag | Tags | Tags |

So do not tie the panel closer to tags than it is. Nothing in `search-session.ts` needs a tag's color or role.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **A note with unsaved text is searched in its tab and left out of the index question.** | You would find the old text, or the same note twice. | `hit-list.spec.ts` for the search in the text, `search-session.spec.ts` for leaving it out of the question, `search-replace.spec.ts` for a replacement |
| **Never say "no matches" while the index is being built or something could not be read.** | You would believe that the note does not exist. | `find-panel.spec.ts` |
| **Counting is done by the main-process part, not by the length of the list.** | The list holds only the loaded pages. | `search-session.spec.ts` |
| **The panel must not know a mode by name**, except its own. | It would depend on another plugin, and moving it to the core would become harder. | The lint rule against importing another plugin holds only for the import. |
| **The panel's id `find` stays.** | The default layout of the right side (`NOTES_LAYOUT`) names it. A new id would leave the panel at another place. | No test. |

## Where a change goes

**Another search option**, such as ignoring accents, is a change in several places: the option goes into `SearchPrefs` and the menu, the matching into `buildTextMatcher` and `applyToLine` in `shared/search.ts`. Change both: the first decides what is found, the second what is replaced. A third place, `snippetParts` in `renderer/hit-list.ts`, marks the found words in the list. The option also has to pass the core, which drops options it does not know (`parseSearchQuery` in `plugin-host.ts`). And the copy with lower-case text in the index has to fit the new rule.

**Another order of the hits:** in two places, together. `orderedFiles` in the main-process part orders the pages of the index, `compareSectionHits` in the core orders the merged list. Both sort by path, vault and line. If only one changes, unsaved hits stand in the wrong place. `section-pages.spec.ts` compares the two orders.

**Another list in the panel:** a new mode in the plugin that has the data.
