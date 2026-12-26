# The section index

You type a word into the Search panel and the hits are there at once, although your vault has thousands of notes. How does Drey know so quickly, and how does it notice that a note has changed?

## The idea

Opening every note for every search would be slow. So Drey reads all notes once and remembers what it needs: each section with its heading, its line, its tags and its text. This memory is the **section index**. For `boats/Trip.md` it holds two entries:

| Line | Heading | Tags | Text |
|---|---|---|---|
| 1 | `Trip.md` | `sailing` | Spring checklist for #sailing. |
| 3 | `Rigging #todo` | `todo` | the two lines below the heading |

The text before the first heading has no heading of its own, so the file name stands in.

Sections without a tag are kept as well. A search for a word would otherwise miss every note in which you never wrote a tag.

The index is never written to disk. A stored index would be a second truth that can be wrong after another program has changed the notes. The price is that every start reads all notes again, in the background.

[Search](../search.md#the-indexes-in-memory) tells this story for you as the user: what works during the first build, what each kind of change sets off, and what it costs. This page is about the parts that do it. Tasks and Backlinks use the same parts for their own indexes.

## Who takes part

```mermaid
flowchart TB
    PL["keepIndexCurrent<br/>hears what happened"] --> Q["shownVaultQueue<br/>keeps the order"]
    Q --> TI["SectionIndex, a ShownIndexes<br/>one index per vault"]
    TI --> SN["SweptNoteIndex<br/>what is known, what is old"]
    SN -->|"asks for a round"| NS["NoteSweeper (core)<br/>reads the vault once for all"]
    SN -->|"text of one note"| SR["sectionRecordsFor<br/>cuts it into sections"]
    NS --> N[("Notes")]
    PG["SectionSearch<br/>answers a search"] --> TI
```

*Search decides what an entry looks like. When to read a note is decided by a part it shares with Tasks and Backlinks.*

| Component | Decides | Does not decide |
|---|---|---|
| `keepIndexCurrent` | what an event means: read one note, drop one, or start a round | whether a note must be read in a round |
| `shownVaultQueue` | that the changes of one vault are taken in order, and that a vault outside the open workspace gets no index | what a change does |
| `ShownIndexes`, the base class of `SectionIndex` | which vaults have an index, and that the others are dropped at once | what is in it |
| `SectionIndex` | what is asked of an index, and that templates and prompts are left out | when a note is out of date |
| `SweptNoteIndex` | which notes a round must read, and which text wins | what is in an entry |
| `NoteSweeper` | when a round runs, and that each note is read only once for all three indexes | who wants which note |
| `VaultManager.searchableStats` (core) | which notes a round can see at all: none that git ignores | |
| `sectionRecordsFor` | what an entry looks like, and that a `#word` in the frontmatter is no tag | |

A **round** (in the code: a *sweep*) goes over all notes of one vault, looks at the size and time of each, and opens those that somebody wants.

## The flow

### The first build

```mermaid
sequenceDiagram
    participant C as Core
    participant T as Search, main process
    participant S as SweptNoteIndex
    participant N as NoteSweeper
    C->>T: activate
    Note over T: registers the provider, reads no note
    C->>T: refresh (no vault named)
    T->>S: requestRebuild, for each vault
    S->>N: sweep
    N->>N: wait a moment for Tasks and Backlinks
    loop each note of the vault
        N->>S: wants(path, size and time)?
        N->>S: take(text)
        S->>S: cut into sections, put aside
    end
    N-->>S: the list of all notes
    S->>S: swap the new entries in
    T->>C: notifyChanged
    Note over C: fetches names and colors anew
```

*Nothing is built while Search starts. The window opens first, the notes are read after that.*

**1. `activate` builds nothing.** It connects Search to the core and returns. If it read the notes here, every start would wait for them.

**2. The core sends a refresh** that names no vault. This happens once Search and all plugins are active, and again when a vault is added or removed, or when the templates folder is another one. `shownVaultRounds` asks which vaults the open workspace has, has the index of every other vault dropped, tells the core that something is new, and only then asks for a round in each vault. So after a switch of the workspace no search finds a note of the one you left, even while the new notes are still being read. If a second refresh comes before the first has its list of vaults, only the second counts.

**3. `NoteSweeper` collects the requests.** Search, Tasks and Backlinks ask at nearly the same moment. The sweeper lets one turn of the program pass and then serves all of them in one round.

**4. Each index says which notes it wants.** `wants` gets the path, the size and the time. In the first round the answer is yes for every note that belongs in the index. In later rounds it is yes only for notes that are new or whose size or time is different. A note that git ignores is not even offered ([What git ignores](../search.md#what-git-ignores)).

**5. The new entries replace the old ones in one step,** when the round is over. Until then every search is answered from the old ones.

At the end `NoteSweeper` also hands over what the list does not hold (`NoteListingGaps`): folders and notes that could not be read, whether something was left out because of git, and a function that judges a path by the same ignore files. The index keeps this until the next round.

**6. `notifyChanged` tells the core.** The core then fetches the tag names for the editor again. Hits that are already on the screen stay as they are, with one exception: a search that you started during the first build is run once more ([Search panel](the-search-panel.md#a-search)).

### One note changes

```mermaid
sequenceDiagram
    participant C as Core
    participant T as Search, main process
    participant Q as shownVaultQueue
    participant S as SweptNoteIndex
    C->>T: note saved (with its text)
    T->>Q: wait for the turn of this vault
    Q->>S: reindexFile(path, text)
    S->>S: new entry, size and time unknown
    T->>C: notifyChanged
    C->>T: another note was written (path only)
    T->>Q: wait for the turn
    Q->>T: read the file
    T->>S: reindexFile, removeFile if it is gone, markUnread if it is locked
```

*A save brings its text along. For every other write Search reads the note itself.*

**A save you make in the editor** arrives through the save hook, with the text. The index takes it as it is. It does not know the size and time the file got, so it marks them as unknown, and the next round reads this one note again.

If git ignores the note by the rules of the last round, it gets no entry. If you switched the workspace while the note was on its way, there is no index for it any more, and none is made (`forNote`).

**Every other write**, for example by Git, by a model or by a rename of a tag, arrives as a change of a path. Search reads the file. If that fails, the note is taken out of the index.

**A note that a plugin or a model deletes** is taken out without reading. **What you rename, move, copy or delete in the Files panel** leads to a round in that vault. The round finds out by itself which notes are new and which are gone.

**Your own refresh** sets `force`. The round then reads every note, whatever its size and time say. This is the way out if another program changed a note and left both as they were.

### When a change and a round meet

You save `Trip.md` while a round is running. The round may have read the old text a second ago. Without care, the swap at the end would bring the old text back, and a search would miss what you just wrote.

So `SweptNoteIndex` remembers every note that was saved or deleted during a round. At the swap, what it learned from the save wins over what the round read, and a deleted note stays out although the round still lists it.

A second round that is asked for during a round waits for its end. Ten requests in this time become one more round, not ten.

### When something fails

- **A note cannot be read during a round.** Its old entry stays, and the next round tries again. If it had none, it is missing. A save of this note ends the gap.
- **A note cannot be read after another program or a plugin wrote it.** `rereadNote` keeps its old entry and marks it as unread, until a round or a save brings its text. Only a note that is gone is dropped.
- **A folder cannot be opened during a round.** The walk goes on with the others. The entries of all notes below this folder stay, because not seeing them does not mean that they are gone.
- **The whole vault cannot be listed**, for example because the drive is gone. The index stays as it was. If there never was one, its state is `failed`.
- **In all these cases** `unread` says what is missing, and an empty path stands for the vault as a whole. The Search panel and the rename dialog name the places, and a model that filters by tag reads how many there are ([Search](../search.md#when-something-cannot-be-read)).
- **Drey quits.** Search does nothing. A round only reads, so it can stop anywhere.

## Asking the index

The provider offers several ways to ask, because the callers need different amounts:

| Question | Asked by | Answer |
|---|---|---|
| `searchPage` | the Search panel | one page of hits with a short excerpt, plus the number of all hits |
| `search` | a model's tag filter. The preview of a replacement asks `SectionSearch` for the same | all hits with their full text |
| `tagsByNote` | the guide of [Tags](../../building-blocks/plugins/tags/README.md) | the tags of each note of a vault. It knows closed folders too, so the caller asks the read point before it shows a tag to a model |
| `vocabulary`, `vocabularyOf` | the editor and the settings page of Tags | tag names with the number of sections, over all vaults or for one. Colors and roles come from [Tags](../../building-blocks/plugins/tags/README.md) |
| `whenIndexed` | a model's tag filter, and the settings page of Tags for its list | waits for the first round, then names the vaults that could not be read |
| `unread` | a model's tag filter, and the settings page of Tags. The panel gets it with `index-state` | the folders and notes the index misses |

A search looks at every section, one after another (`compileSectionMatcher`). To keep that fast, each entry carries its text a second time in the [folded form](the-search-panel.md#what-is-marked), so the common search without *Match case* need not convert the whole vault. A regular expression is compared on [a thread of its own](the-search-panel.md#a-pattern-that-does-not-end). The excerpt is made only for the hits on the page.

A question that names no vault means the active one, looked up at that moment. Search does not remember which vault is active, because it would have to notice every switch.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Build nothing during activation.** | Drey's start would wait for the notes. | No test. |
| **What came during a round beats the round.** | Otherwise a saved text disappears from the search, or a deleted note comes back. | `swept-note-index.spec.ts` |
| **Swap only a complete round in.** | A search during a round would find half of the notes. | `swept-note-index.spec.ts` for a round that fails. *No test searches in the middle of a later round.* |
| **Pass every change of one note through `shownVaultQueue`.** | A deletion could overtake the save before it and leave the note in the index. | `first-round.spec.ts`, `shown-vault.spec.ts` |
| **No index for a vault outside the open workspace.** | Crew writes there too. A search over all vaults would show notes of another workspace. | `other-workspace.spec.ts` |
| **Drop the indexes of the old workspace before the new vaults are read.** | Until the end of the round a search would show notes of both. | `shown-indexes.spec.ts`, `other-workspace.spec.ts` |
| **A folder that cannot be read keeps its entries, and is told.** | Its notes would silently disappear from the search. | `swept-note-index.spec.ts` |
| **What the index leaves out is asked in `includes`, also for a saved note.** Left out are files that are no notes, the templates folder and the prompts folder. | A save can name any file. A style sheet with `#red` in it would become a note with a tag. | `section-index.spec.ts` for the templates, `across-notes.spec.ts` for other files |
| **Call `notifyChanged` after the entry is in, not before.** | The core asks back at once and would get the old names. | No test. |

## Where a change goes

**An entry should hold something more**, for example the date of a section: add it to `sectionRecordsFor`, not to `SectionIndex`. The Search panel uses the same function for a tab with unsaved text. Remember that every section of every note carries it in memory.

**Another folder should be left out:** if it holds for all notes, change `isListedNote`. If it is a folder you set in the settings, change `inTemplateFolder`, which Tasks and the Search panel ask too.

**A new index over notes in a plugin:** take `SweptNoteIndex`, `ShownIndexes`, `shownVaultRounds` and `shownVaultQueue` and write only the function that makes an entry. [Backlinks](../../building-blocks/plugins/backlinks/README.md) is the smallest example.

**The first build should be faster:** measure in `NoteSweeper`. It reads the notes of one vault one after another, for all plugins.

## Architecture decisions

- [An index of sections](../../../09_architecture_decisions/0017-tags-as-labels-and-section-index.md)
- [No file watcher by default](../../../09_architecture_decisions/0018-manual-refresh-no-file-watcher.md)
- [The optional watcher](../../../09_architecture_decisions/0045-optional-vault-file-watcher.md)
