# Templates

Templates lists the Markdown files in the templates folder of a vault and inserts one of them into the open note. It is a block of its own because it can be switched off, and because no other part of Drey needs it to work. Built into the editor, the choosing of a template would be mixed with the editing of text.

This page opens the block *Templates* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- deciding which files count as templates, and grouping them by subfolder,
- the three ways to choose one: the command (`Ctrl+T`, command palette), the row *Template…* in the editor's `⋯` menu, and the `/` menu,
- preparing the text: the header (frontmatter) is cut off and the placeholders are filled,
- inserting the text into the open note and remembering the last five templates used.

**It is not responsible for**

- the two folder settings: the core owns them, in the settings of the device or the workspace,
- the `/` menu itself: the editor of the [Shell](../../shell/README.md) owns it and merges the sources,
- writing files: the plugin changes only the text of the open tab, which the core saves,
- the templates a model reads and writes: the note tools of the [Vault toolset](../../vault-toolset/README.md) do that,
- leaving template folders out of tag and task lists: the [section index](../../../capabilities/search/the-section-index.md) and [Tasks](../tasks/README.md) do that.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| The command `template.insert` | Keyboard, command palette, the editor's `⋯` menu | Open the picker at the caret |
| A source of entries for the `/` menu | Editor | The row *Template…* and templates by typed name |
| Guide `templates` | A model of the Assistant, or a program over MCP | [Where templates lie, and what is filled in](../assistant/capabilities/tools.md#guides) |

**Uses**

| Neighbour | What for |
|---|---|
| [Plugin SDK](../../plugin-host/README.md) | List and read vault files, read the folder settings, hear about changes, insert at the caret |
| `substitutePlaceholders`, shared with the core | Fill `{{key}}` words, the same way as the core does |
| Editor's CodeMirror modules | Add a completion source to the Markdown editor |

## Building block view

![The command, the menu row and the slash menu source lead to the picker or insert directly, and both read from TemplateLibrary](parts.svg)

*Every way to a template ends in `TemplateLibrary`, so all of them prepare the text in the same way.*

### The ways in

This part registers the command, the menu row and the `/` menu source when the plugin starts. It decides where the picker opens: at the caret, or in the middle of the window if there is no caret. It also remembers which note a picker was opened for, and shows the message when an insert from the picker fails. A new way to reach a template belongs here.

### `mountTemplatePicker`: the picker

It is one floating list with a preview, used by the command, the menu row and the row *Template…*. Without a search text it shows the last five templates used and then the folders. With a search text it shows a flat list of matches by name or path. With more than 24 templates the folders start closed, and closing without a choice gives the keys back to the note.

### `templateSlashExtension`: entries in the `/` menu

It is a second completion source beside the one of the editor. A bare `/` offers only the row *Template…*, because a large library would fill the menu. A typed word also offers the templates whose name starts with it, under a section whose name the core and the plugin take from one place (`SLASH_SECTION_TEMPLATES`). It stays silent in code, links, HTML and frontmatter, and when there is no template.

### The main process part

Only the main process hears where a renamed or moved file was before. This part passes the two paths of a rename in the active vault to the window, so the list of the last used templates follows. It also registers the guide `templates`.

### `TemplateLibrary`: the templates of a vault

It reads the file tree of the active vault and the templates folder setting, and builds the groups. It decides what is not a template: the prompts folder, wherever it lies, and the file `entry.md`, which is the pattern for *Add entry* in the core. It keeps only names; the text of a file is read at each preview and each insert. It reads the list at the start and again whenever Drey reports a change in a vault or of the folder setting.

## Runtime view

### Insert through the picker

```mermaid
sequenceDiagram
    participant W as Ways in
    participant P as Picker
    participant L as TemplateLibrary
    participant V as Vault (core)
    participant N as Active note (core)
    W->>W: which note is active?
    W->>P: open at the caret
    P->>L: rows, preview
    L->>V: read the previewed file
    P->>W: this template was chosen
    W->>L: insert
    L->>V: read the file again
    L->>N: still the same note? insert at the caret
    L->>L: remember as recently used
```

Reading the file takes a moment, and the owner may change the tab in it. So the template is meant for the note the picker was opened for. If another note is active after the read, nothing is inserted and a message says so. A template that cannot be read is named as the reason, too.

### Insert a typed name from the `/` menu

```mermaid
sequenceDiagram
    participant E as Editor (core)
    participant S as templateSlashExtension
    participant L as TemplateLibrary
    E->>S: the text before the caret is /tri
    S->>L: templates by name
    S-->>E: entries with preview
    E->>S: apply this entry
    S->>L: prepared text
    L-->>S: text, or nothing
    S->>S: does the place still start with a slash?
    S->>E: replace the typed word
```

Unlike the picker, this path keeps the editor and the place in mind and checks them again after the read. If the slash is gone, another note is active or the file cannot be read, it does nothing and shows no message.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| The templates | Files in the templates folder | Ordinary files of the owner |
| Names and groups | Memory of the window | Read again from the vault |
| The last five used | Storage of the window | The picker starts with the folders |

### Rules

| Rule | Why | Held by |
|---|---|---|
| Every way to a template takes its text from the library. | Header and placeholders would otherwise be treated differently by the key pressed. | `library.spec.ts` for the library's own insert; *nothing* for the `/` menu |
| The prompts folder and `entry.md` are never offered, wherever the prompts folder lies. | They are patterns for something else. | `library.spec.ts` |
| After a wait, look again at the place before inserting. | The owner may have typed on or changed the note. | `library.spec.ts` for the picker; *nothing* for the `/` menu |
| The preview shows a template as plain text. | HTML in a template must not run in the window. | `slash.spec.ts` for the `/` menu; *nothing* for the picker |

A new placeholder belongs into the library. The core fills the pattern for *Add entry* and the daily note with the same function but its own values, so a new one may be needed there too.

## Architecture decisions

**A template is an ordinary Markdown file in a vault folder.** It is edited, synchronised and backed up like any note, and reading it needs no new file interface. The price is that the folder has to lie inside a vault.

**The header of a template is not inserted.** Every template is treated as a piece of a note, so inserting is one predictable behaviour. The price is that there is no way to make a new note from a template with its header.

**There is one picker and no panel.** The panel, the separate list and the editor snippets of the first version were removed, because the owner did not need them. The price is that templates are only visible when asked for.

**An unknown placeholder stays as it is.** A mistyped one is then seen instead of vanishing. The known ones are `{{date}}`, `{{time}}`, `{{datetime}}` and `{{title}}`, the file name of the active note.

## Risks and technical debt

- The list comes from the active vault only, also when the open note lies in another vault.
- The `/` menu rules for code and links exist twice, here and in the editor. Nothing compares them. Where the frontmatter ends, both ask `shared/frontmatter-end.ts`, but only this plugin also stays silent in one that is not closed yet.
