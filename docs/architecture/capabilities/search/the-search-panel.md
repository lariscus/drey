# The Search panel

One panel finds text and tags in all notes, while you type, and replaces text. How does it get its hits so fast, and why is what you see marked exactly what a replacement changes?

## The idea

Say you look for everything about the fenders of your boat. You open the panel with `Ctrl+Shift+F` and type `fenders #todo`. The word with the `#` becomes a small chip, the rest stays text. The panel lists the sections that have both, under the name of their note, each with two lines of text and the found words marked. You click a hit, and the note opens at the line with the word.

Four details matter to you, although you rarely notice them:

- **Unsaved text is found.** You wrote "fenders" into a note a minute ago and have not saved it. The index does not know that yet. So the panel leaves such notes out of the question to the index and searches the text in the tab itself. These hits are marked as unsaved.
- **Long results come in pages.** A search for "the" can match thousands of sections. The panel loads 100 at a time and fetches the next ones as you scroll, or when you press the button at the end of the list. The number at the top counts all of them.
- **The list does not flicker.** The old hits stand until the new ones are complete, then the list and the number change in one step. A note that you folded stays folded.
- **A bad pattern cannot stop Drey.** A regular expression runs on a thread of its own, which is ended when it takes too long.

## Who takes part

```mermaid
flowchart TB
    subgraph WIN["Window"]
        FP["FindPanel<br/>draws field, switches and list"]
        SS["SearchSession<br/>the query and its hits"]
        SR["SearchReplace<br/>replace, with a preview"]
        NT["NoteTexts<br/>searches open notes"]
        TABS["Open tabs"]
    end
    subgraph MAIN["Main process"]
        PROV["SectionSearch<br/>one page of hits"]
        IX[("SectionIndex")]
        PR["PatternRunner<br/>regular expressions, on a thread"]
    end
    FP --> SS
    FP --> SR
    SR --> SS
    SS --> NT
    NT --> TABS
    SS -->|"everything else"| PROV
    PROV --> IX
    PROV -->|"only a pattern"| PR
    NT -->|"only a pattern"| PROV
```

*The session holds the state. The panel only draws it, so a panel that is closed and opened again shows the same search.*

| Component | Decides | Does not decide |
|---|---|---|
| `FindPanel`, with `HitRows` for the list and `ReplaceRow` | what is drawn, and where the keys lead | what matches |
| `FindHeader` with `LookInRow` | how a field with chips and a scope look and behave. Tasks uses the same, through the SDK | what a scope means |
| `SearchSession` (made by `createSearchSession`) | when a search runs, how far it reaches, which tabs are searched here, which page comes next | how a hit looks |
| `NoteTexts` | whether the text of an open note is matched in the window or by the thread | which notes these are |
| `SearchReplace` | which notes a replacement covers, and when you are asked ([Changing many notes at once](changing-many-notes.md)) | how a note is written |
| `compileSectionMatcher` | what matches, and which places are marked | the order |
| `PatternRunner` | how long a pattern may run | what it finds |

`createSearchPart` starts the half in the main process and `createSearchModule` the one in the window. The plugin host starts both before the plugins, with the same interface that a plugin gets ([Plugin host](../../building-blocks/plugin-host/README.md#parts-of-the-core-that-start-like-a-plugin)).

## A search

```mermaid
sequenceDiagram
    participant P as FindPanel
    participant S as SearchSession
    participant T as Open tabs
    participant M as Search, main process
    P->>S: the field changed
    S->>S: wait 150 ms for the next key
    S->>S: is the pattern valid?
    S->>T: which notes have unsaved text?
    S->>M: is the index complete?
    par
        S->>S: search the unsaved texts here
    and
        S->>M: first page, without these notes
        M-->>S: 100 hits, and the number of all
    end
    S->>S: put both lists into one order
    S-->>P: show
    opt the index was not ready
        S->>M: tell me when it is
        M-->>S: ready
        S->>S: run again
    end
```

*Two sources, one list. Each note is searched in exactly one of them.*

**1. When it runs.** 150 ms after the last key, if the field holds enough (`enough`): two letters, a tag, or one sign of a script in which one sign is a word. One letter matches nearly every section and says nothing, so it waits for `Enter`, and the panel says so. `Enter` always searches at once. A chip, a switch and the scope do too.

**2. What is searched.** You choose between *Note*, *Folder* and *Workspace* in the row below the field. A folder of the workspace is a vault. With a notes folder, *Folder* covers it as well, and its tooltip says so. For *Note* nothing is asked of the index: the text in the tab is searched, saved or not.

**3. The query is checked first.** A regular expression that is not finished is no failed search: while you type, the panel says at its lower edge what is missing, and the hits of before stay. After `Enter` it stands in the place of the list.

**4. The unsaved tabs are taken out** of the question (`exclude`) and searched as they stand, with the same functions the index uses. `unsavedNotes` says which tabs these are. The rule which notes belong to a search holds for them too, so an open template is not found either. Only the index knows what git ignores, so the main process is asked which of these notes are ignored (`ignored-notes`), and their tabs are left out.

**5. The hits are merged** in the order of the pages (`mergeLoadedHits`, `inHitOrder`). While pages are missing, an unsaved hit that belongs further down waits for its page. Otherwise it would stand at the end of the list and jump when you scroll.

**6. An answer that comes too late is thrown away.** Each run gets a number. If another search has started meanwhile, the number no longer fits.

**During the first build** the panel shows what it has with the line "The index is still being built", and runs the search again by itself when the build is over. It never says "No matches" during this time, because it cannot know.

**If something could not be read**, the panel names it at its lower edge: "Could not be read: Notes/archive." A hit that was read there earlier is still found. If there is no hit, this line stands alone, without "No matches". And if nothing was found, but the vaults hold files that git ignores, the panel says that [these are not searched](../search.md#what-git-ignores). All of this comes with the answer to the question whether the index is complete (`index-state`).

**The hits are a picture of one moment.** If a note changes afterwards, the list does not. Press `Enter` to see the new state. Further pages, however, come from the index as it is when you scroll.

**Export** reads all hits again with their full text and opens them as a new document. It is not limited to what you have scrolled to.

## What is marked

`cafe` finds "Café", and the mark covers the letters as they stand in the note. For this the text is compared in a second, **folded** form: lower case, without accents (`foldText`). This form can be shorter or longer than the original. So each place found in it is carried back to the original text (`foldWithPositions`), and only that place is marked and replaced.

*Match case* keeps upper and lower case apart, and still ignores accents. Signs that are a letter of their own in the eyes of their readers are folded too, for example "й" and "и".

A typed word with `ae`, `oe`, `ue`, `ss` or an umlaut or `ß` is also tried with the umlauts and `ß` of the text written out (`typedWord`, `spelledWithPositions`), so `Ueberweisung` marks "Überweisung". Only a real umlaut is written out, and a match never begins between its two letters.

Other forms of a word come from a table of endings that stand for one another (`word-forms.ts`): "en" and nothing after "Rechnung", "ies" and "y" after "compan". `formsOf` makes the possible forms of the typed word, and only a whole word of the text that is one of them counts. Where the letters alone would mislead, the word in the text needs a capital or an umlaut: `Seiten` does not find "seit". A form is marked where it stands, but it is not what was typed: `replaceInNote` never looks for forms, and the list leaves them out while *Replace* is open (`TextMatchOptions.forms`).

A regular expression is compared with the text as it is written, accents included. It is tried on each line first, and on the whole section only if no line matches.

`compileSectionMatcher` returns the places together with the hit. A mark that Replace does not change is of another kind: a tag of the query, the name of the file, another form of a word, or a match that reaches over several lines.

## A pattern that does not end

The pattern `(a+)+$` can run for hours on a line of forty letters, and nothing can interrupt it from inside. `PatternRunner` therefore gives every regular expression to a thread (`pattern-worker.ts`) and ends the thread when a call takes longer than five seconds. You read "This pattern takes too long. Make it simpler." The next pattern gets a new thread.

If you type on while a pattern runs, only the newest search counts. The old one gets another 200 ms and is then ended.

The thread keeps the sections it was given, and a search sends only those that have changed. After a minute without a pattern it ends, and its memory is free again.

The window never runs a pattern itself, not even for an open note. The patterns of a model (`vault_search`) run on the same thread, one note at a time.

## Commands

`search.open` shows the panel and puts the cursor into the field. With a tag it starts a search for it: this is what the magnifier on the [page of a topic](../topic-page.md) and the menu of a tag do. `find.mode` shows the panel with the given name.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **What is marked is what is replaced.** Both take their places from `compileSectionMatcher`. | A word would change that you never saw marked. | `section-search.spec.ts` |
| **Another form of a word is never replaced.** | "Rechnung" would change though you typed "Rechnungen". | `section-search.spec.ts` |
| **Replace does nothing while the list answers an older question** (`listIsCurrent`). | You would change hits that you have not seen. | `search-replace.spec.ts` |
| **A note with unsaved text is searched in its tab and left out of the index question.** | You would find the old text, or the same note twice. | `search-session.spec.ts`, `search-replace.spec.ts` for a replacement |
| **An answer that comes after a newer search is thrown away.** | The list would show hits for a word that no longer stands in the field. | `search-session.spec.ts` |
| **A regular expression runs only through `PatternRunner`.** | One pattern would stop Drey. | `pattern-runner.spec.ts` for the time limit; *nothing* stops new code from matching elsewhere |
| **Never say "No matches" while the index is being built or something could not be read.** | You would believe that the note does not exist. | `find-panel.spec.ts` |
| **Counting is done by the main process, not by the length of the list.** | The list holds only the loaded pages. | `search-session.spec.ts` |
| **The panel's id `find` stays.** | The stored layouts name it. A new id would leave the panel at another place. | No test. |

## Where a change goes

**Another rule for a match** goes into `compileSectionMatcher` in `shared/section-search`, and nowhere else: list, marks and Replace follow it. A new option also has to pass the core, which drops options it does not know (`parseSearchQuery` in `plugin-host.ts`). And the folded copy of the text in the index has to fit the new rule.

**Another order of the hits:** in two places, together. `orderedFiles` and `pageOf` in the main process order the pages of the index, `inHitOrder` orders the merged list. Both put notes with only other forms of a word last, and sort by path, vault and line. If only one changes, unsaved hits stand in the wrong place. `section-pages.spec.ts` compares the two orders.

**A list of other things**, such as tasks, is a panel of its own in the plugin that has the data. `ui.createFindHeader` gives it the same field and scope.

## Architecture decisions

- [Search is a part of the core](../../../09_architecture_decisions/0154-search-is-part-of-the-core.md) (proposed)
