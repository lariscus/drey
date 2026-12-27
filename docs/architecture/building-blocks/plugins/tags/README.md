# Tags

The Tags plugin gives tags their colors and meaning, and renames or merges a tag in all notes. It is a block of its own because the owner can do without it: a tag is found, drawn and offered by the core, and only how it looks and how it is managed comes from here.

This page opens the block *Tags* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- the colors of tag prefixes, and the **roles**: which prefix means a meeting, a person or a topic,
- renaming and merging tags,
- telling a model how the owner writes tags,
- the settings page *Tags*.

**It is not responsible for**

- recognising a tag in a text and drawing it: the core. The editor uses the same grammar as this plugin,
- knowing which tags stand where, and searching for them: [Search](../../../capabilities/search.md) in the core,
- writing a note safely: the [vault layer](../../vault-layer/README.md).

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| `registerTagStyles` | The core, for the editor and the Search panel | Colors and roles |
| Settings page | Owner | Rename, merge, colors, roles |
| Guide `tags` | A model of the Assistant, or a program over MCP | The form of a tag, the prefixes as they are set, the tags in use |

**Uses**

| Neighbour | What for |
|---|---|
| [Section index](../../../capabilities/search/the-section-index.md), through `ctx.search.queryProvider` | The tags of each vault, and what could not be read |
| [Plugin host](../../plugin-host/README.md) | Registration and the calls between the two parts |
| [Vault layer](../../vault-layer/README.md) | The notes of a vault, checked rewrite |
| [Shell](../../shell/README.md) | Settings page, open tabs and their unsaved text |

## Building block view

![Tags consists of the settings page in the window, and of writePatches and normalizePrefixRows in the main process](parts.svg)

*The window part draws and handles open tabs; the main process part keeps the colors and changes files.*

### `registerTagsSettingsPage`: the settings page

The page lists the tags of all vaults and starts rename and merge. It waits for the first reading round of every vault before it shows the list, so a rename covers them all, and the rename dialog names what could not be read: a vault, a folder or a note. With `mountPrefixCards` it edits the roles and the colors of other prefixes, and stores each change at once. After a rename or merge it moves the colour stored for the old prefix to the new one; a colour the new name already has stays, and the old one is kept while notes still bear the old tag. It shows a preview of a change before anything is written. A change to how the owner manages tags belongs here.

### `applyConfirmed` and `writePatches`: a tag changes in many notes

These two functions are shared with Replace in the Search panel (`shared/note-changes`). A preview is computed first, and each change is computed again from the current text when it is written, by `renameTagInContent`. A note with unsaved text is changed in its tab and saved (`applyConfirmed`); every other note is rewritten in its file by the main process part (`writePatches`). The owner reads the name of each confirmed note that was left unchanged. ([Changing many notes at once](../../../capabilities/search/changing-many-notes.md))

### `normalizePrefixRows` and `normalizeTagRoles`: colors and roles

The main process part reads the stored prefix colors and roles through these two functions and keeps them in memory, because the core must get them at once when the editor draws. A free prefix that collides with a role is dropped: the role wins. How a color becomes a pill is decided by `resolveTagStyle` in the core.

### `tagsGuide` and `openTags`: what a model learns of the tags

`tagsGuide` is the [guide](../assistant/capabilities/tools.md#guides) that a model reads before it writes or reworks a text in a note. It holds the grammar, the shapes of the three roles with the prefixes as they are set at that moment, and the order in which a tag is chosen: one in use, a level below one in use, a new one. The rules are only text: no code checks whether the model set a tag. `openTags` adds up to 60 tags in use, the most used first. The index knows the notes of closed folders too, so a tag is named only if the read point finds at least one note with it that every model may read. Chats and drafts do not count. The same holds for a further prefix the user colored, because it can be the name of a private matter; the prefixes of the three roles are always named. The search ends after three seconds. What is not checked by then is left out, and the guide says that tags may be missing. What the owner wrote about a prefix, and the names of the tags, stand in a block marked as data.

## Runtime view

The flow of a rename is on [its page](../../../capabilities/search/changing-many-notes.md#the-flow-of-a-rename). One further flow crosses the blocks.

### A color changes

```mermaid
sequenceDiagram
    participant S as Settings page
    participant C as Tags, main process part
    participant H as Plugin host (core)
    participant E as Editor (core)
    S->>S: store roles and colors
    S->>C: colors changed
    C->>C: read both lists again
    C->>H: the vocabulary is new
    H->>E: search changed
    E->>H: names, colors, roles
    H-->>E: names from the index, colors and roles from Tags
```

The editor never reads the plugin's settings. It asks the core. If the store cannot be written, the page keeps what it shows, but the core keeps the old colors.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| The tags | The text of the notes | Lost only with the notes |
| Colors and roles | The plugin's settings file | Defaults apply |

### Rules

| Rule | Why | Held by |
|---|---|---|
| Recognise a tag with the shared grammar (`shared/tag-grammar.ts`), everywhere. | A search would show tags that a rename leaves standing. | *nothing* compares the users |
| Work without the index: `queryProvider` can answer `null`. | A rename would fail with an error that says nothing. | *nothing* |

## Architecture decisions

**Tags are only text in notes, and the index is derived from them.** There is no list of tags that could disagree with the notes, and no header entry. The price is that a tag exists only while a note has it. ([ADR-0017](../../../../09_architecture_decisions/0017-tags-as-labels-and-section-index.md))

**A change across notes is computed again when it is written.** The preview shows each change, but only the list of notes is taken from it. A text kept from the preview could overwrite a newer one. The price is that the written change can differ from the shown one.

**A role is a reading of a tag, not a structure.** Tags stay free text, and the index stores nothing new. The price is that a role is only as reliable as the owner's habit of prefixing.

**The search does not belong to Tags.** Switching Tags off takes away colors, roles and the settings page, and nothing else. ([ADR-0154](../../../../09_architecture_decisions/0154-search-is-part-of-the-core.md), proposed)

## Risks and technical debt

- The settings page reads the tag list when it opens and after a rename, not when the index changes. A tag written while the page is open appears only when the page is opened again.
