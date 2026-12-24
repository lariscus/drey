# Tags

The Tags plugin knows which `#tags` stand in the notes and where. It answers searches over notes, shows them in the Find panel, and changes a tag or a piece of text in many notes at once. It is a block of its own because the core only recognises a tag in a text; knowing all tags needs an index over all notes, which the core does not keep.

This page opens the block *Tags* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- the index of all sections of all notes, with their tags and text,
- answering tag and text searches, and giving the tag names, colors and roles,
- the Find panel, including replace across notes,
- renaming and merging tags,
- the colors and roles of tag prefixes.

**It is not responsible for**

- recognising a tag in a text and drawing it: the core. The editor uses the same grammar as this plugin,
- tasks: [Tasks](../tasks/README.md), which only shows its list in the Find panel,
- deciding what a model may see: the [read point](../../read-point/README.md), asked by the vault toolset,
- writing a note safely: the [vault layer](../../vault-layer/README.md).

A **section** is a heading with the text up to the next heading, or the text before the first heading. It is the unit of a search: a search for two tags finds a section that has both, not a note that has them far apart. A nested tag such as `#project/website` is also found under `#project`.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| `SectionSearchProvider` | Editor, Find panel, vault toolset | Tag names and colors, hits |
| Commands `search.open` and `find.mode` | Editor, Tasks | Open the Find panel with a tag or a list |
| Find panel | Other plugins, through `FindModeRegistry` of the core | Show a further list beside Search |
| Find panel and settings page | Owner | Search, replace, rename, colors |

**Uses**

| Neighbour | What for |
|---|---|
| [Plugin host](../../plugin-host/README.md) | Registration and the calls between the two parts |
| [Vault layer](../../vault-layer/README.md) | Reading rounds, save and change notices, checked rewrite |
| [Shell](../../shell/README.md) | Panel, settings page, open tabs and their unsaved text |

## Building block view

![Tags consists of FindPanel and the settings page in the window, and of the SectionSearchProvider, writePatches, normalizePrefixRows and TagIndex in the main process](parts.svg)

*The window part draws and handles open tabs; the main process part holds the index and changes files.*

### `FindPanel` and `SearchSession`: the Find panel

`FindPanel` draws the search field, the menu and the list of hits. `SearchSession` holds the query and the hits, loaded in pages. It decides how far a search reaches (note, vault or all vaults) and searches the text of unsaved tabs itself, leaving those notes out of the question to the index. The panel also hosts the lists of other plugins: it hands each the query and an element to fill. It keeps the search options (`SearchPrefs`) and the last shown list in the storage of the window. ([The Find panel](capabilities/find-panel.md))

### `registerTagsSettingsPage`: the settings page

The page lists the tags of all vaults and starts rename and merge. It waits for the first reading round of every vault before it shows the list, so a rename covers them all, and the rename dialog names what could not be read: a vault, a folder or a note. With `mountPrefixCards` it edits the tag **roles** (prefixes for meeting, person and topic) and the colors of other prefixes, and stores each change at once. After a rename or merge it moves the colour stored for the old prefix to the new one; a colour the new name already has stays, and the old one is kept while notes still bear the old tag. It shows a preview of a change before anything is written. A change to how the owner manages tags belongs here.

### `SectionSearchProvider`: answers for the core

This is the one object that Tags registers with the core, and the core routes each search and vocabulary request to it. It answers from the section index: all hits, one page of excerpts (`searchSectionPage`), tag names with counts, colors and roles. It can wait for the first reading round, name the vaults that could not be read, and list the folders and notes that the index misses. It does not judge who may read: its caller does.

### `applyConfirmed` and `writePatches`: a change across notes

Together they rename or merge a tag and replace text. A preview is computed first, and each change is computed again from the current text when it is written: by `renameTagInContent` for a tag, by `replaceInNote` for words. A note with unsaved text is changed in its tab and saved (`applyConfirmed`); every other note is rewritten in its file by the main process part (`writePatches`). The owner reads the name of each confirmed note that was left unchanged, and each shown match in which there is nothing to replace. ([Changing many notes at once](capabilities/change-across-notes.md))

### `normalizePrefixRows` and `normalizeTagRoles`: colors and roles

The main process part reads the stored prefix colors and roles through these two functions and keeps them in memory, because the provider must answer at once when the editor draws. A free prefix that collides with a role is dropped: the role wins. After a change the settings page calls the main process part, and it tells the core that the vocabulary is new. How a color becomes a pill is decided by `resolveTagStyle` in the core.

### `TagIndex`: the section index

`TagIndex` holds every section of every note, tagged or not, with heading, line, tags and text (`SectionRecord`), one index per vault of the open workspace. Templates, prompts, files that are no notes and [what git ignores](../../../capabilities/search.md#what-git-ignores) are left out. `sectionRecordsFor` decides what an entry looks like. Saves, writes and deletions are taken in the order of each vault. Which vaults have an index, and when a round reads a note, is decided by `ShownIndexes` and `SweptNoteIndex`, which Tasks and Backlinks use too. ([The section index](capabilities/section-index.md))

## Runtime view

The flows of a search, a rename and the first reading are on the three capability pages. Two further ones cross the blocks.

### A model searches by tag

```mermaid
sequenceDiagram
    participant T as Vault toolset
    participant H as Search registry (core)
    participant P as SectionSearchProvider
    participant I as TagIndex
    participant R as ToolScope
    T->>H: which provider?
    H-->>T: Tags, or none
    T->>P: wait for the first round
    T->>P: what does the index miss?
    T->>P: search by tags and words
    P->>I: match the sections
    I-->>T: hits, private ones included
    loop each hit
        T->>R: may this reader see the path?
    end
```

Tags returns each hit, and the vault toolset filters. A hit that the reader may not see is dropped before the model gets it. Without a provider the tool answers with an error that says Tags is switched off. A vault that could not be indexed is named in the answer, and the number of folders and notes that could not be read is given, so that an empty result is not read as "no such notes". Drey Service has no index and offers no tag search.

### A color changes

```mermaid
sequenceDiagram
    participant S as Settings page
    participant C as Tags, main process part
    participant H as Search registry (core)
    participant E as Editor (core)
    S->>S: store roles and colors
    S->>C: colors changed
    C->>C: read both lists again
    C->>H: the vocabulary is new
    H->>E: search changed
    E->>H: names, colors, roles
    H-->>E: answered by the SectionSearchProvider
```

The editor never reads the plugin's settings. It asks the core, and the core asks the provider. If the store cannot be written, the page keeps what it shows, but the provider keeps the old colors.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| The tags | The text of the notes | Lost only with the notes |
| Section index | Memory of the main process | Built again from the notes |
| Colors and roles | The plugin's settings file | Defaults apply |
| Search options and the shown list | Storage of the window | Defaults apply |

### Rules

The rules of each flow are on its capability page.

| Rule | Why | Held by |
|---|---|---|
| Recognise a tag with the shared grammar (`shared/tag-grammar.ts`), everywhere. | A search would show tags that a rename leaves standing. | *nothing* compares the users |
| Cut an unsaved tab and a saved file into sections with the same function. | A hit would appear or vanish on save. | *nothing* compares the two |

## Architecture decisions

**Tags are only text in notes, and the index is derived from them.** There is no list of tags that could disagree with the notes, and no header entry. The price is that a tag exists only while a note has it. ([ADR-0017](../../../../09_architecture_decisions/0017-tags-as-labels-and-section-index.md))

**The index is held in memory and searched section by section.** Nothing stored can be out of date after another program changed a note, and a linear search was accepted as fast enough. The price is that each start reads all notes again. It holds all sections, not only tagged ones, so that a search for words also finds notes without tags. ([ADR-0017](../../../../09_architecture_decisions/0017-tags-as-labels-and-section-index.md))

**A change across notes is computed again when it is written.** The preview shows each change, but only the list of notes is taken from it. A text kept from the preview could overwrite a newer one. The price is that the written change can differ from the shown one.

**Tags hands out each hit and leaves the judging to the caller.** The owner's own actions are not judged, and that includes the search `⚠ inferred`. The price is that a plugin that reads the provider is not judged, which holds because plugins are trusted. ([ADR-0141](../../../../09_architecture_decisions/0141-one-read-point.md))

**A role is a reading of a tag, not a structure.** Tags stay free text, and the index stores nothing new. The price is that a role is only as reliable as the owner's habit of prefixing.

**The Find panel lives in Tags and takes other lists through a registry.** Tasks can show its list without knowing Tags. The owner decided (2026-12-22) that the panel and search move into the core; until then, switching Tags off takes the task list away too.

## Risks and technical debt

- Search, replace and the task list depend on this plugin ([The Find panel](capabilities/find-panel.md#what-moves-to-the-core)).
- Switching Tags off removes its panel and settings page at once. The provider stays until the next start, so the editor and models still get tags from it.
- The settings page reads the tag list when it opens and after a rename, not when the index changes. A tag written while the page is open appears only when the page is opened again.
