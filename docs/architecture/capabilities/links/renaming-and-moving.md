# Renaming and moving

You rename `Snow depth.md` to `Snow cover.md`, or drag a note into another folder. How do all the links that this would break find their way?

## The idea

One question decides about every link in the vault:

> Which file did this link open before, and does the same text still open that file afterwards?

If the answer is yes, Drey leaves the text alone. Only if it is no, the link is rewritten.

Take these files:

```text
Nutty Maps/
  Snow depth.md
  art/
    Palette.md
  design/
    Winter mode.md
    winter.png
```

`Winter mode.md` contains `[[Snow depth]]`, `[the palette](../art/Palette.md)` and `![](winter.png)`.

- **You rename `Snow depth.md` to `Snow cover.md`.** `[[Snow depth]]` would find nothing, so it becomes `[[Snow cover]]`. The other two links are untouched.
- **You move `Snow depth.md` into `art/`.** The name still leads to the note. Nothing is rewritten.
- **You move `Winter mode.md` into `design/done/`.** Now a link *inside* the moved note breaks. `../art/Palette.md` counts from the old folder and becomes `../../art/Palette.md`.
- **You rename `Snow depth.md` to `Palette.md`.** Now two notes have this name, and an old `[[Palette]]` could suddenly lead to the wrong one. It is rewritten to `[[art/Palette]]`, although `art/Palette.md` was not touched.

And the picture? `winter.png` lies beside `Winter mode.md`, and no other note uses it. It belongs to the note, so it **travels**: it moves to `design/done/winter.png`, and `![](winter.png)` stays as it is.

There is no index of links behind this. For each rename Drey reads all notes of the vault. An index could be out of date, and every note that changes must be read fresh anyway before it is written.

## Who takes part

```mermaid
flowchart TB
    subgraph W["The window"]
        FO["FileOperationsService<br/>asks plugins first"]
        LU["LinkUpdateService<br/>asks you, updates the tabs"]
        ES["EditorService<br/>the open tabs"]
        FO --> LU --> ES
    end
    subgraph M["The main process"]
        LR["LinkRewriter<br/>reads, renames, writes"]
        PR["planRename<br/>which links, which files"]
        VM["VaultManager<br/>the file operations"]
        LR --> PR
        LR --> VM
    end
    LU -->|"preview, then apply"| LR
```

*`planRename` is a pure function: it gets names and texts, and answers with a plan. Everything that touches the disk is outside of it.*

| Component | Decides | Does not decide |
|---|---|---|
| `FileOperationsService` | whether a plugin has something to say about this rename, for example Crew about a ticket | anything about links |
| `LinkUpdateService` | whether you are asked, and what happens in the open tabs | which links change |
| `LinkRewriter` (class) | the order of the steps, what is read again, when it gives up on a note | how a link is rewritten |
| `planRename` (function) | which links get which new text, which attachments travel | |
| `VaultLayout` (class) | what a link opens with the files as they were, and as they will be. It asks `resolveLinkTarget`, like a click, so what git ignores comes last | which files git ignores |
| `VaultManager` | whether the rename itself is possible | |

`LinkRewriter` does not know `VaultManager` by name. It works over a small port, `RenameVault`, which `VaultManager` fills in Drey and `DiskToolVault` in Drey Service. So [helpers](moves-by-helpers.md) move notes with the same code.

## The flow

### A rename with a question

```mermaid
sequenceDiagram
    actor Y as You
    participant U as LinkUpdateService
    participant R as LinkRewriter
    participant V as VaultManager
    participant T as Open tabs
    Y->>U: rename
    U->>R: preview, with unsaved texts
    R->>V: read all notes
    R-->>U: changed lines, files that travel
    U->>Y: Update links?
    Y->>U: Update links
    U->>R: apply, with unsaved texts as they are now
    R->>V: read what changed since the preview
    R->>V: rename the file
    R->>V: move the attachments
    loop every note with a changed link
        R->>V: read again, write the new links
    end
    R-->>U: what was written, what was left
    U->>T: follow, exchange links, reload
```

*Up to the rename nothing on the disk has changed, and you can still cancel.*

1. A plugin may object, or do the rename itself. If none does, `LinkUpdateService` asks for a **preview**. It sends along the text of every note that is open with unsaved changes, because that text counts, not the one in the file.
2. `LinkRewriter` reads the notes and lets `planRename` make the plan. If this takes longer than a moment, a line shows how far it is and offers to cancel (`RenameProgressLine`). The cancel reaches the running rename through `RenameProgressRegistry` in the main process.
3. If nothing would change, the file is renamed without a question.
4. Otherwise you see each changed line before and after, the files that would travel, and the notes and folders that could not be read. A link in one of those stays as it is. *Update links* does it all. *Rename only* renames the file, leaves the links and lets no attachment travel. *Don't ask again* turns your answer into the setting.
5. On *Update links* the plan is made anew. Only notes whose time or size changed since the preview are read again.
6. The file is renamed **first**. If that fails, for example because the name is taken, no link has changed.
7. Then the attachments are moved, and after them the notes are written one after another. The order matters: if an attachment has to stay behind, the plan is made once more, and the link in the moved note leads to the place where the file still is. An old attachment folder that is now empty is removed.
8. Last come the open tabs. A tab of the moved file follows it. A tab without unsaved changes is read again.

The setting *When a note is renamed or moved* has three values: *Ask before updating links* (the default), *Always update links* and *Never update links*.

### Notes that git ignores

What git ignores must be known for both layouts. For the files as they are, the file tree says it. A moved note is judged by its *new* place, before it is there: `RenameVault.ignoreTest` reads the ignore files on the way to it, and a folder that moves takes its own `.gitignore` along. So a note that you move behind another one of its name into an ignored folder is from then on linked by its path.

### Notes with unsaved text

A note that is open with unsaved changes is not written on the disk, since your next save would bring the old links back. Instead, Drey exchanges the links in the text of the tab. It exchanges only the links and does this in the text as it is at that moment. What you typed while the rename ran stays. You save when you like.

A note that was never saved, a draft without a file, is not among these. Its links stay as they are.

### When a note is saved in between

Between reading and writing a note, somebody else can save it, for example Drey Service. Each write therefore says which state of the file it was made for, as [every save does](../saving/from-keystroke-to-file.md). If the file is newer, nothing is written, and the write fails with `NoteChangedError`. `LinkRewriter` reads the note again, plans again and tries again, three times in all. Then it leaves the note alone and names it.

### When something cannot be done

A rename with many links is not one step that happens or does not happen. These are the ways in which it can stay incomplete:

| What happens | What Drey does |
|---|---|
| The check for links fails altogether | Asks whether to rename anyway, without updating links |
| A note or a folder cannot be read | Leaves it alone and names it: in the question, or at the end if there was none. The links in all other notes are updated |
| A note cannot be written, or is saved again and again | Updates the others and names this one |
| A tab was closed before its links were exchanged | Names the note |
| An attachment cannot be moved | Leaves it where it is and names it. The link in the moved note is rewritten and leads there. After a move to another vault no link can, so Drey also names the note whose link is dead now |
| Drey ends in the middle | The file has its new name, and some links are updated. Nothing resumes the work |


### What a rewritten link looks like

Drey changes as little as it can. A bare name stays a bare name as long as that is clear, and otherwise becomes a path. A link without `.md` stays without it. Headings, your own words and the `!` of an embed stay, and so does `#page=2` behind a PDF. If the new name cannot stand in `[[ ]]`, such as `C# notes`, the wiki link becomes a Markdown link. Its text is your own words, or else the new name of the note. If it was an embed of a note, it loses its `!`, because Markdown shows no note inside another.

All forms of links are covered: wiki links, Markdown links, embeds, the definition line of a reference-style link, and `<a href>` and `<img src>` in HTML. Text in code, comments and the properties at the top is left alone. To know what is code, `scanLinks` reads each note with the grammar of the editor (`linkGrammar`), and `replaceLinks` exchanges only the links it found. Only one thing is different on purpose. The editor does not let you click a Markdown link inside a `==highlight==`, but the PDF export makes a link of it. So the rename rewrites it.

A link that led nowhere before the rename is not touched. Renaming a heading inside a note updates nothing.

### Which attachments travel

When a note changes its folder, an attachment travels with it if all of this is true:

- the note refers to it by a path from its own folder. An embed that gives only the name of a file in `attachments/` beside the note counts too. A wiki link such as `[[paper.pdf]]` does not;
- no note outside the move uses it, in any form of link;
- its new place is free.

Otherwise it stays, and the link in the moved note is rewritten. If only one note or folder outside the move could not be read, Drey cannot know whether something there uses the picture. Then no attachment travels. On the way to another vault, all of them are copied instead of moved.

The comments and suggestions on a note, its File history and the marks of a folder follow the file too. They hang on the path, and `VaultManager` moves them in every rename, also with *Rename only*.

### To another vault

A wiki link cannot name a vault. When you move a note to another vault, there is no text that would lead to it, so **no link is rewritten**. Links to the note now lead nowhere. With the switch for [other vaults](following-a-link.md#looking-in-other-vaults) on, they are still found. Links in the moved note are now looked up in the new vault.

Only attachments follow. One that is used by the moved notes alone is moved, a shared one is copied. If another file already has the place, the attachment stays behind, the note shows the other file, and Drey tells you so. You are asked only when attachments are affected. A move without attachments breaks links without a word.

A rename inside one vault also does not look into the other vaults. Links that reached the note from there through the switch are not updated.

## What Drey remembers in between

Reading a large vault takes time, and preview and apply would both do it. So `LinkRewriter` keeps the texts of the preview in the memory of the main process.

- **Kept:** from the preview until the apply, until the next preview, or for ten minutes. When Drey ends, they are gone.
- **Used:** only for notes whose time and size are the same as at the preview. The others are read again.
- **If it is out of date anyway:** a note could change and keep its time and size. That does no harm, because each note is read once more just before it is written. If its text differs, it is planned again.

If the ten minutes are over, the apply reads everything again. It takes longer, and the result is the same.

## What is written where

| What | Where |
|---|---|
| The renamed file, its comments, its history, the marks of a folder | By `VaultManager`, before the first link is changed |
| What Drey keeps on this computer beside a chat | By the Assistant, when it hears of the rename. The event names the old and the new path |
| Each note with changed links | In the vault. Its earlier text is kept as a version, if the [File history](../saving.md) is on |
| Attachments | At their new place. They have no versions |
| Unsaved notes | Only in their tabs |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| The rename asks the same functions as a click. | Links that work must go on working, and links that do not are not Drey's business. | `shared/link-rewrite/plan-click.spec.ts` for the answers of the rename; no test compares them with a click |
| The rename and the editor agree on what is a link. | Text in a code block must not change. | `libs/markdown-surface/src/link-parity.spec.ts`, `shared/link-scan.spec.ts` |
| The file is renamed before any link is written. | A rename that is refused must leave no changed link. | `electron/link-rewriter.spec.ts` |
| The preview touches nothing, and a cancel before the rename leaves everything as it was. | You are still deciding. | `electron/link-rewriter.spec.ts` |
| A save made meanwhile is never overwritten, and a deleted note is not made again. | Somebody's text would be gone. | `electron/link-rewriter-race.spec.ts` |
| Unsaved text goes through its tab, never under it on the disk. | The next save would undo the new links, or end in a conflict. | `src/app/link-update/link-update.service.spec.ts`, `src/app/services/moved-tabs.spec.ts` |
| Attachments are moved before the links are written. | Only then is it certain where each link has to lead. | `electron/link-rewriter.spec.ts` |
| A note that was left out is named. | You would believe that all links are right. | `electron/link-rewriter.spec.ts`, `src/app/link-update/link-update.service.spec.ts` |
| An attachment travels only when it is certain that nobody else uses it. | Another note would lose its picture. | `shared/link-rewrite/plan.spec.ts`, `shared/link-rewrite/plan-click.spec.ts`, `electron/link-rewriter.spec.ts` |

## Where a change goes

- **Another form of link should follow a rename.** Teach `scanLinks` to find it, and `VaultLayout` to say what it opens. The click must read it the same way.
- **Another file should follow its note**, as the comments do. That belongs to `VaultManager.renameEntry`, so that it also happens without a link update.
- **Rewrite links after a rename outside Drey.** Nothing does this today. The change notice of the file watcher tells which files went and came, not which one became which. That would have to be found out first.

## Architecture decisions

- [Links stay whole on a rename](../../../09_architecture_decisions/0059-link-integrity-on-rename.md)
- [Conflicts and history](../../../09_architecture_decisions/0060-save-conflicts-and-local-note-history.md)
