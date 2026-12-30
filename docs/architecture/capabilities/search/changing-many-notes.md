# Changing many notes at once

You rename a tag, or replace a word, and forty notes change. How does Drey make sure that nothing else changes, and that no text you just wrote is lost?

## The idea

You have used `#sailing` for years and now prefer `#boat`. In **Settings → Tags** you press **Rename…** next to the tag and enter the new name. Drey shows how many places in how many notes will change, with the old and the new line for each. You confirm once.

Three things could go wrong here, and the flow is built around them:

- **A note changes while you read the list.** Your phone saves `Trip.md`, or you type in it. If Drey had stored the new text of each note for the list, it would now write an old text over a new one. So the list is only a preview. When you confirm a rename, Drey computes the change of every note again from the text it finds then. A replacement is stricter: a note that holds another text than the list showed is left alone and named.
- **A note is open and not saved.** The file is then older than what you see. Drey changes the text in the tab and saves it, so your unsaved lines and the new tag go to disk together.
- **A note cannot be changed.** Drey leaves it as it is, goes on with the others, and tells you its name at the end.

**A merge is a rename onto a tag that exists.** If you rename `#sailing` to `#boat` and `#boat` is already in use, the two become one. Drey says so before you confirm. In a line that has both, the second `#boat` is dropped.

**Nested tags come along**, unless you switch that off: `#sailing/races` becomes `#boat/races`.

Replacing text in the Search panel works much the same way across notes ([the differences](#a-replacement-in-the-search-panel)). The way to the notes is another one: a replacement covers what the search found, a rename looks at every note of the chosen vaults. If only one vault has the tag, that one is chosen. If several have it, the dialog shows a box for each. A vault, a folder or a note that could not be read is named in the dialog, because the old tag may stay there. The old tag also stays in a note that [git ignores](../search.md#what-git-ignores), open or not: a rename leaves such notes alone, as every search does.

## Who takes part

```mermaid
flowchart TB
    subgraph WIN["Window"]
        SET["Settings page<br/>rename, merge"]
        REP["SearchReplace<br/>replace"]
        OTC["unsavedTabs, applyConfirmed<br/>the notes with unsaved text"]
        TAB["Open tab"]
    end
    subgraph MAIN["Main process"]
        BE["ReplaceBackend, Tags<br/>preview the files"]
        WP["writePatches<br/>changes the files"]
        RW["rewriteFile (core)<br/>checked, old text kept"]
    end
    SET --> OTC
    REP --> OTC
    OTC -->|"change and save"| TAB
    SET --> BE
    REP --> BE
    OTC -->|"all other notes"| WP
    WP --> RW
```

*Every note takes one of two ways: through its tab, or through its file. Never both.*

| Component | Decides | Does not decide |
|---|---|---|
| `renameTagInContent` | the new text of one note when a tag is renamed. A pure function | which notes are read |
| `replaceInNote`, `patchContent` | the new text of one note when words are replaced (only in the sections that were found), and how many shown matches have nothing to replace. Pure functions | the same |
| `rename-preview` of Tags and `ReplaceBackend` | which files would change | when they are written |
| `applyConfirmed` | tab or file, for each note, at the moment you confirm | how a file is written |
| `writePatches` | which notes count as changed, and which are named as left alone | whether a conflict may be overwritten |
| `rewrite` of the core, the function `rewriteFile` | that nothing newer is overwritten, and that the old text is kept | what the change is |

The window and the main process use the same two functions for the new text. So a note gets the same change whether it is open or not.

## The flow of a rename

```mermaid
sequenceDiagram
    actor Y as You
    participant W as Settings page
    participant T as Open tabs
    participant M as Tags, main-process part
    participant V as rewrite (core)
    Y->>W: rename sailing to boat, Preview
    W->>T: which notes have unsaved text?
    W->>M: rename-preview, without these notes
    M->>M: read every other note
    M-->>W: changed lines per note, and which open notes git ignores
    W->>W: compute the change of the unsaved texts
    W-->>Y: all of it in one list
    Y->>W: Rename
    loop each note with unsaved text
        W->>T: change the text, save
        W->>T: did the save happen?
    end
    W->>M: rename-apply, the other notes of the list
    loop each note
        M->>V: compute again, write if unchanged since
    end
    M-->>W: changed, left alone
    W-->>Y: a line with the numbers and the names
```

*Between the list and the writing may lie a minute. That is why everything is computed twice.*

**1. The new name is checked** by `normalizeTagName`, in the window and again in the main-process part. It must be a tag by the usual rule, and it must not be `task` or lie below it. That word marks a line as a task, and a rename to it would turn notes into a to-do list.

**2. The unsaved notes are found.** `unsavedTabs` returns the open tabs with unsaved text that lie in the chosen vaults. Files that are no notes and templates are left out, as everywhere else. The page computes their change from the text in the tab (`previewInTabs`), once the answer of step 3 has said which of them git ignores. Those stay as they are.

**3. The main-process part reads all other notes** of the chosen vaults from the disk, not from the index. It lists them as an index round does, without what git ignores. So within these vaults a rename is complete even if the index is out of date. Which vaults are offered does come from the index. That is why the settings page waits for the first round of every vault before it lists a tag. The main-process part answers with the changed lines of each note (`lineDiff`) and with what it could not read just now, and the dialog then shows these places in place of those from the index. If the new tag already exists in a vault where something changes, it says that this is a merge.

**4. You confirm the list.** From here on only the notes in this list can change. A note that gets the tag after the preview is not touched.

**5. The tabs are looked at again.** You may have started typing in a note that was closed when the list was made. `applyConfirmed` therefore asks for each note anew: unsaved text now? Then it goes through the tab.

**6. A tab is changed and saved** through the usual save, with its question if the file on disk is newer. Afterwards `changeInTab` compares: does the file really hold the change? You may have cancelled the question, or taken the version on disk. Only a change that reached the file is counted. If it stayed in the tab, the message says so.

**7. The files are written** one after another. `rewrite` reads a file, computes the change and writes only if the file has not changed since it was read. If it has, it tries once more from the new text. If it changes again, the note is left alone. The old text is kept as a local version, and lines that do not change keep their line ends ([saving](../saving.md)).

**8. Each written note is announced.** Its entry in the index is renewed and an open tab without unsaved text shows the new content.

### What happens when it stops in the middle

The notes are changed one by one, and there is no step that undoes all of them. If Drey ends after twenty of forty notes, twenty have the new tag. Nothing continues the work at the next start. Do the rename again: it finds the twenty that are left, and it is a merge now.

There is no undo for the whole either. Every note that was written as a file has its earlier text in its local versions. Renaming back is only safe if it was not a merge, because afterwards nobody knows which `#boat` was once `#sailing`.

## A replacement in the Search panel

You type the new text below the field, and each hit shows the old word crossed out and the new one behind it. *Replace all* covers every hit, the button beside a note only that note. One rule stands above all others: **a replacement changes what you saw in the list, in the very text you saw it in, and names every note it leaves out.** The steps are the same as for a rename, with these differences:

- **The list has to be current and complete.** If the field already asks for something else than the list shows, or the index is still being built, *Replace all* is greyed, and its tooltip says why. What the index could not read is named in the dialog.
- **In one note it is an ordinary edit.** If the search covers only the open note, the replacement goes into the text of the tab. No question is asked, nothing is saved, and `Ctrl+Z` takes it back. If you typed in the note after the search, Drey searches again and replaces nothing until you press once more. If the tab is read only or its file is not UTF-8 text, a line says so.
- **The index says which notes come into question.** `ReplaceBackend` then reads each of them and searches again in the fresh text. A note that is there and cannot be read is named in the dialog. One that was deleted meanwhile is not.
- **Only the sections that were found change.** "Boat" is replaced in the section that has `#todo`, and stays in the rest of the note.
- **Conversations are left alone** unless the search includes them. A replacement must not change what the list did not show.
- **The change belongs to one text.** The preview gives each note an id of its text (`textId`), and the confirmation sends it back. `ReplaceBackend` reads the file again and changes it only if the id is the same. A tab gets the change that was worked out for the list, and only while it holds that text. So whatever a sync or your typing changed meanwhile is left alone and named.
- **A regular expression is worked out** on [a thread that can be ended](the-search-panel.md#a-pattern-that-does-not-end).
- **The writing cannot be cancelled.** While it runs, *Cancel*, `Escape` and a press beside the dialog do nothing, and Drey closes only when it is through (`UnsavedTabsService.hold`), or when you say so after [a write that takes long](../saving/restart.md#the-exit).

The replacement is taken literally, also for a regular expression: `$1` writes a dollar sign and a one. And it works line by line.

**Not every hit can be replaced.** The text before the first heading is also found by the name of its file: a search for `trip checklist` finds the start of `Trip.md`, although only "checklist" is in the text. There "checklist" is replaced and the file keeps its name. If a hit has nothing to replace, because the word stands only in the file name or a pattern reaches over a line end, the note is named in the preview and at the end. So `replaceInNote` uses the same section records and the same matcher as the search. With a matcher of its own, it would decide differently about some of the hits you see.

**The search compares a folded text**, in lower case and without accents, and for a word with umlauts also with these written out. It can be longer or shorter than the original: the Turkish `İ` becomes two characters, and an accent that is stored as a sign of its own disappears. `foldWithPositions` keeps the place of each character in the original text, so the replacement hits the right one and takes the accent with its letter.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Compute the change again when it is written.** Never send the new text from the preview. | An old text would overwrite a new one. | `rewrite-file.spec.ts` |
| **Replace changes a note only while it holds the text of the preview.** | Places would change that you never saw. | `replace-backend.spec.ts` for the files, `search-replace.spec.ts` for the tabs |
| **Change only notes that you confirmed.** | A note would change that you never saw in the list. | `across-notes.spec.ts` |
| **A note with unsaved text is changed in its tab, never in its file.** | Your next save would conflict, or undo the rename. | `search-replace.spec.ts`, `write-patches.spec.ts` |
| **Name every note that was left alone.** | You would believe that the old tag is gone. | `across-notes.spec.ts`, `write-patches.spec.ts`, `search-replace.spec.ts` |
| **Count a change in a tab only after looking at the saved text.** A save does not report whether it happened. | A cancelled save would be counted as done. | `change-in-tab.spec.ts`, `search-replace.spec.ts` |
| **Write only through `rewrite`.** | It brings the check, the earlier version, the line ends and the announcement. | No test or lint rule stops Tags or Search from calling `writeAnnounced`, which writes without the check. |
| **Match for a replacement with the matcher of the search**, and name a hit in which nothing is replaced. | A hit you saw would be skipped without a word. | `section-search.spec.ts`, `search-replace.spec.ts` |
| **Take positions from the original line, never from the folded copy.** | The replacement would land beside the word and damage the text. | `section-search.spec.ts` |
| **A rename never touches code.** | An example in a code block is not a tag. It would silently become another example. | `rename.spec.ts` |

## Where a change goes

**Another kind of change across notes**, for example "remove this tag everywhere": write a pure function that returns the new text and the number of changes, or `null`. Give it to `previewInTabs` and `applyConfirmed` in the window and to `writePatches` in the main-process part. The rest is done.

**Renaming should take the color along:** the settings page knows both names and the list of prefixes. It is the only place that does.

**The change should be undone as a whole:** nothing here is prepared for that. It would need a record of the notes and their versions.
