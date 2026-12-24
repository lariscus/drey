# Links between notes

A link takes you from one place in your notes to another: to a note, to a heading, to a picture, a document or a web page. In Drey a link is nothing but text in a Markdown file. There are no hidden ids and no database of connections. Any other program can read your links, and everything Drey knows about them can be worked out again from the files ([INV-SYS-01](../README.md#inv-sys-01-notes-are-plain-files-everything-derived-is-rebuildable)).

## The idea

You are designing a small game, *Nutty Maps*, in which a squirrel looks for its buried nuts. Your notes lie in one folder:

```text
Nutty Maps/
  Snow depth.md
  design/
    Winter mode.md
    winter.png
  art/
    Palette.md
```

`Winter mode.md` contains three links:

```markdown
Nuts are harder to smell, see [[Snow depth]].
The colours are in [the palette](../art/Palette.md).
![](winter.png)
```

The first is a **wiki link**. It gives the *name* of a note and not its place, so it stays right when `Snow depth.md` moves to another folder. The other two give a *path*, like links on a web page. The last one, with the `!`, is an **embed**: the picture is shown inside the note.

Because a link is only text, somebody has to say what it means. Drey does that at the moment it is needed, from the files that exist then. From this follow the four things that Drey does with links:

- **You click `[[Snow depth]]`.** Drey looks for the note with this name and opens it. If there is none, it creates one, so you can link first and write later. If a folder could not be read, it asks first.
- **You type `[[sn`.** Drey offers the notes whose name fits, and writes a link that leads to exactly the one you choose.
- **You rename `Snow depth.md` to `Snow cover.md`.** The text `[[Snow depth]]` would now lead nowhere. Drey shows you which lines would break and rewrites them.
- **You open `Snow depth.md`** and want to know who mentions it. The Backlinks panel lists the line from `Winter mode.md`.

```mermaid
flowchart TB
    subgraph W["The window"]
        ED["Editor: click,<br/>drawing, completion"]
        FP["Files panel:<br/>rename, move"]
        BP["Backlinks panel"]
        LL["LinkLocator<br/>which file is this?"]
    end
    subgraph M["The main process"]
        LR["LinkRewriter<br/>which links would break?"]
        LI["BacklinkIndex<br/>who links here?"]
    end
    R["The shared rules:<br/>scanLinks: what is a link?<br/>resolveLinkTarget, resolveVaultLink:<br/>which file does it name?"]
    ED --> LL
    FP --> LR
    BP --> LI
    LL --> R
    LR --> R
    LI --> R
    classDef rule fill:#ffe2b8,stroke:#b86e00,color:#222
    class R rule
```

*Three questions, one set of rules. The rules are plain functions in `shared/`, so the window and the main process use the same ones.*

There are three rules for three kinds of text: `resolveLinkTarget` finds the file of a wiki link, `resolveVaultLink` that of a Markdown link, and `resolveAssetRef` that of an embedded picture. `scanLinks` finds all links in a text. The link index takes its wiki links from the same reading of the text (`linkSyntaxOf`), so a `[[…]]` in code or in a comment counts for neither.

The shared rules are the important part. If a click and a rename had different ideas of what `[[Snow depth]]` means, a rename would leave links broken that worked before, or change links that were fine. A test therefore reads the same texts with the editor and with the rename, and compares what each takes for a link.

Links belong to the core and work whichever plugins are switched on. Only the list of backlinks is a plugin.

## The kinds of links

| Kind | Written as | What a click does |
|---|---|---|
| Wiki link | `[[Note]]`, `[[folder/Note]]` | Opens the note, or creates it if there is none |
| Wiki link to a heading | `[[Note#Heading]]`, `[[#Heading]]` | Opens the note at the heading; the second form stays in the same note |
| Wiki link with other words | `[[Note\|words]]` | The same; you see only the words |
| Wiki link to another file | `[[paper.pdf]]`, `[[paper.pdf#page=3]]` | Opens the file, a PDF at the page if the link names one; never creates one |
| Embed | `![](path)`, `![name](paper.pdf)`, `![[picture.png]]` | The picture or PDF is shown in the note, and a button on it opens it larger |
| Markdown link | `[words](path)`, `[words](path#Heading)`, `[words](#Heading)` | Opens the file, at the heading or PDF page if the link names one; never creates one |
| Web address | `https://…`, `www.…`, a mail address, bare or in a Markdown link | Opens your browser or mail program |
| File outside your vaults | `[words](file:///C:/…)` | Opens a document in its own program |
| Ticket | `[[T-0121]]` | Opens the ticket, if Crew is on and has a ticket board |

A folder of notes that Drey shows is called a **vault**, and the vaults that belong to one piece of work form a **workspace**. A link stays in its own vault, unless you allow a vault to [look in the others](links/following-a-link.md#looking-in-other-vaults).

## What you can rely on

- **Your links are yours.** They are ordinary text, and no other program needs Drey to read them.
- **A name leads to the same note every time.** If several notes share a name, a fixed rule decides, not chance. In a repository, a copy that git ignores never takes a link away from the real note.
- **A link that completion or a drop writes leads to the note you chose**, also when another note has the same name.
- **A rename in Drey does not break a link in the same vault in silence.** Drey rewrites the links that would break, or asks you first, or names the notes it could not deal with. Only if you tell it to leave the links alone does it say nothing.
- **The text you are typing is not lost by a rename.** In a tab with unsaved changes Drey exchanges the links and nothing else.
- **A click cannot start a program.** A note can come from a stranger, for example in a cloned repository. So a link opens only files of the vault, web and mail addresses, and documents of known types.

And what you cannot rely on:

- **Renames outside Drey.** If another program, git or a sync client renames a note, no link is rewritten.
- **Moves to another vault.** A wiki link cannot name a vault, so [no link is rewritten](links/renaming-and-moving.md#to-another-vault).
- **Deleting.** Deleting a note changes no link, and the confirmation does not say who links to it. Links to it are then drawn as missing, or reach another note of the same name. The attachments of the note stay.
- **Renaming a heading.** Links to it still open the note, but at the top.
- **Remote pictures.** `![](https://…)` is fetched as soon as the note is drawn, without a click, so the server learns that you opened the note. This is a [known gap](../README.md#inv-sys-06-nothing-leaves-the-machine-unasked).

Some things that you may know from other programs do not exist. There is no link to a single paragraph and no embedding of one note in another ([why](../../09_architecture_decisions/0046-wikilinks.md)). Nothing lists the links of a vault that lead nowhere.

## The pages about links

| Page | The question it answers |
|---|---|
| [Following a link](links/following-a-link.md) | What happens between your click and the open file, and which file is it? |
| [Writing a link](links/writing-a-link.md) | What do completion, dropping and pasting put into the note? |
| [Renaming and moving](links/renaming-and-moving.md) | How do the links follow a file that gets a new name or place? |
| [Undoing a rename](links/undoing-a-rename.md) | What comes back when you take a rename back, or when it fails half way? |
| [Moves by the Assistant, Pia and workers](links/moves-by-helpers.md) | What is different when it is not you who moves the file? |

## Backlinks

The Backlinks panel lists the lines in other notes whose wiki link or wiki embed leads to the open note. A click on a row opens that line.

To answer quickly, the plugin keeps a **link index** (`BacklinkIndex`) in memory: every wiki link of every note, exactly as written, with its line and the heading above it. It does *not* keep where each link leads. That is decided only when the panel asks, by the same rule as a click. So when you save a second note called `Palette.md`, the answers are right a moment later, although no linking note was read again.

The index is built anew after every start of Drey and never written to disk. A save refreshes the entry of that note, and further rounds read only the notes that changed. When you refresh the folder yourself, all notes are read again. Until the first round is through, the panel says that its list is not complete. If a folder or note could not be read, it names it. [Search](search.md#the-indexes-in-memory) explains how such an index is built and refreshed, and the [Backlinks plugin](../building-blocks/plugins/backlinks/README.md) explains the rest.

The list has limits you should know:

- It knows only wiki links and wiki embeds. A Markdown link to the note does not appear.
- It knows only saved text, only `.md` notes, and no links from a note to itself.
- It knows no note that [git ignores](search.md#what-git-ignores), neither as the one that links nor as the one that is linked to.
- If another vault is allowed to look in this one, its links are listed too, with the name of that vault in the tooltip.

The panel is your own view, so it also shows lines from folders you marked Private. No tool of a model asks the link index.

## What a model sees

A model reads the Markdown text and sees a link as it is written. Drey does not tell it where the link leads, does not add the linked note, and offers no tool for backlinks. A model that wants the target has to read it, and that read passes the [check for closed folders](private-folders.md). The link itself is part of the text, though. A note that a model may read gives away the names of the notes it links to, also of those the model may not read.

## Architecture decisions

- [Wiki links](../../09_architecture_decisions/0046-wikilinks.md)
- [Links stay whole on a rename](../../09_architecture_decisions/0059-link-integrity-on-rename.md)
- [Several vaults](../../09_architecture_decisions/0051-multi-vault-registry.md)
