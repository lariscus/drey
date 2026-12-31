# Following a link

You hold `Ctrl` and click `[[Snow depth]]`. Which file opens, and what happens if there is none?

## The idea

A wiki link is a name, and a name needs somebody who knows the files. For each vault the window keeps a list of the names and paths of its files. It holds no text of the notes. Every question about a link is answered from this list: whether to draw it as missing, what to say in the tooltip, and what to open on a click.

Take the vault of the game, with one more note:

```text
Nutty Maps/
  Snow depth.md
  design/
    Winter mode.md
    Palette.md
  art/
    Palette.md
```

In `design/Winter mode.md` you write `[[Snow depth]]`. Only one note has this name, so its folder does not matter. You also write `[[Palette]]`, and now there are two. Drey takes the one in the folder of the linking note, `design/Palette.md`, because notes that lie together usually belong together. The same text in `Snow depth.md` has no neighbour of that name, so other rules decide there.

A Markdown link such as `[colours](../art/Palette.md)` is simpler. It is a path from the folder of the note, and nothing is searched.

## Who takes part

```mermaid
flowchart TB
    subgraph W["The window"]
        MS["wikilinks, linkActivation<br/>draw links, report a click"]
        ED["Editor<br/>sorts the click"]
        WS["WikilinkService<br/>opens or creates"]
        LL["LinkLocator<br/>finds the file"]
        TR["LinkTargetRegistry<br/>asks the plugins"]
        VS["VaultService<br/>the file trees"]
    end
    OS["Main process:<br/>browser, mail,<br/>other programs"]
    MS --> ED
    MS -->|"how to draw it"| LL
    ED -->|"wiki link"| WS
    ED -->|"Markdown link"| WS
    ED -->|"address, file:"| OS
    WS --> LL
    WS --> TR
    LL --> VS
```

*The surface knows how a link looks. `LinkLocator` knows where it leads. `WikilinkService` knows what to do about it.*

| Component | Decides | Does not decide |
|---|---|---|
| `wikilinks` and `linkActivation` (extensions of the editing surface) | what is a link in the text, and which click counts | where it leads |
| `Editor` (Angular component) | whether a Markdown link is an address, a document or a file of the vault | which note a name means |
| `WikilinkService` | what happens after the search: open, ask a plugin, create, report | which file matches |
| `LinkLocator` | which file a link leads to, in which vault | whether something is created |
| `MissingNoteService` | whether a note may be created without asking, or could be in a place that was not read | where the note goes |
| `LinkTargetRegistry` | which plugin answers for a name that is no file | what the plugin opens |
| `openDocumentInDefaultProgram` (main process) | whether a document may be handed to its program | |

## The flow

### A wiki link

```mermaid
sequenceDiagram
    actor Y as You
    participant E as Editor
    participant S as WikilinkService
    participant L as LinkLocator
    participant P as LinkTargetRegistry
    participant V as VaultService
    Y->>E: Ctrl+click on [[Snow depth]]
    E->>S: open(target, heading)
    S->>L: locate
    alt a file is found
        L-->>S: Snow depth.md
        S->>E: open the tab, at the heading
    else no file has this name
        S->>P: does a plugin know it?
        P-->>S: no
        S->>V: read the folder again
        S->>L: locate once more
        L-->>S: still nothing
        opt something could not be read
            S-->>Y: create it anyway?
        end
        S->>V: create the note
        S->>E: open the new, empty tab
    end
```

*The search is repeated before a note is created, because another program may just have made the file.*

1. A plain click puts the cursor into the text, so following takes `Ctrl` (`Cmd` on a Mac). In the read-only view a plain click follows, but it never creates a note. A Markdown link in a rendered table or HTML block follows a plain click too.
2. `LinkLocator` looks for a note and then for any other file, in the vault of the note.
3. If nothing is found, the plugins are asked. Crew claims names such as `T-0121` (`claimTicketLinks`) and opens the ticket. A note or file of that name has already won in step 2.
4. If no plugin claims the name, Drey reads the folder again and searches a second time.
5. If there is still nothing, but a folder or the vault could not be read, the note may be there all the same. Drey names what it could not read and creates the note only if you choose *Create anyway* (`MissingNoteService`). For a path only a folder on its way counts. If the link also looks in other vaults, they count too. *Go to file* asks the same before it creates a note.
6. Otherwise Drey creates the note in the vault of the linking note and opens it. A bare name goes to the top of the vault. A path goes where it says, and missing folders are made. Only the path of a day in the open project's daily folder opens [that day](../daily-notes.md#opening-a-day) in the notes folder, if you have one.
7. If the link has a heading, the tab opens there. Drey compares it with the `#` headings of the note and ignores upper and lower case (`headingLine`). The short form that GitHub makes of a heading works too, such as `#snow-depth` for *Snow depth*. An open tab is searched as it is, with its unsaved text. If the heading does not exist, the note opens at the top. A PDF opens at the page that the link names, as in `[[paper.pdf#page=3]]` (`PdfPageRequests`).

Nothing is created when the link names a file and not a note. `[[paper.pdf]]` with no such file says *paper.pdf was not found.* The same goes for every ending that Drey or one of its plugins can open, and for common sound, video, archive and data files such as `.mp3`, `.zip` and `.csv` (`namesKnownFile`). A path with an empty, `.` or `..` step, or with a `\`, is refused with a message. A tab that belongs to no vault cannot create a note either, since nobody could say where it should go.

### Which file a wiki link names

`resolveLinkTarget` answers this. It asks `resolveNoteTarget` for a note first and then looks for any other file. Upper and lower case never matter. The target is compared in this order, and the first match wins:

1. the exact path from the top of the vault, such as `[[art/Palette.md]]`;
2. with a `/` in it: the path plus `.md`, so `[[art/Palette]]`. It counts from the top of the vault and not from the folder of the note;
3. without a `/`: a file name (`[[Palette.md]]`), then a name without its ending (`[[Palette]]`). A dot in the name is allowed, as in `[[Release 1.2]]`.

If step 3 finds several notes, Drey takes one in the folder of the linking note. If there is none, it takes the one with the shortest path, and among equally short paths the first in the alphabet. The editor does not show that there was a choice. A new note can therefore change where an old link leads: once `design/Palette.md` exists, `[[Palette]]` in `Winter mode.md` means that one.

Notes are files that end in `.md`, `.markdown` or `.mdx`. Only if no note matches does Drey look for another file, by path and then by name.

**What git ignores comes last.** A build of the game may copy `Palette.md` into `out/`, and this folder stands in the `.gitignore`. The copy has the shorter path, and without care `[[Palette]]` would open it. So `resolveLinkTarget` goes through all of the steps above without the ignored files first (`NoteIndex.kept`), and only if it finds nothing goes through them again with all files. A link to a note that only git ignores therefore still opens it. The rename and link completion ask the same function, so they agree with the click. [What git ignores](../search.md#what-git-ignores) tells how Drey knows.
 Files and folders whose name starts with a dot are never found, and neither are those at the top of the vault that start with `_`, because they are not in the list.

### A Markdown link

The `Editor` component looks at how the address begins:

| The link | What happens |
|---|---|
| `http:`, `https:`, `mailto:`, a bare `www.…` or mail address | Your browser or mail program opens, without a question |
| `file:` to an Office document, a mail file or a calendar file | Opens in its own program, without a question |
| `file:` to any other type, such as a program or a script | Refused with a message |
| `file://server/share/…` | Refused, because opening it would make your computer contact that server. A drive letter that stands for a share works like a local drive |
| Only a `#heading` | The cursor goes to that heading of the note itself. If there is none, nothing happens |
| Any other scheme, `//…` | Nothing happens |
| Everything else | A path from the folder of the note |

For a path, `resolveVaultLink` finds the file. Everything from `#` or `?` on is cut off for the search, and `%20` is read as a space. If the path has an ending, Drey tries it as it is and then with `.md`. Without an ending it tries `.md` first. A path that climbs out of the vault leads nowhere. A missing file is reported and never created. A heading or a PDF page behind the `#` is reached as in a wiki link. A link without one leaves a tab that is already open where it is. Office documents, mail files and calendar files open in their own program ([why](../../../09_architecture_decisions/0066-office-documents-open-in-their-own-program.md)), pictures and PDFs in a tab.

The window itself never leaves Drey, whatever a link says. Two guards see to that, `installLinkNavigationGuard` in the window and `isAllowedNavigation` in the main process. The second lets the window load only Drey's own start page.

### An embed

Pictures that you paste are stored in an `attachments/` folder, so embeds are searched in more places (`resolveAssetRef`). Drey tries the path from the folder of the note, then the same path from the top of the vault. For a bare file name it then tries `attachments/` beside the note, and last `attachments/` at the top. It does not search the whole vault.

### Looking in other vaults

A link stays in its own vault. `[[Palette]]` in the repository of the game means a note of that repository.

**The notes folder and the open project look in each other.** If you have a notes folder, a wiki link in it that finds nothing at home is looked up in the main folder of the open project, and one in the project in the notes folder (`linkReach`). It needs no setting. A link that leads to a project therefore works while that project is open.

You can loosen this further per vault with *Also look for link targets in other folders*. It is off unless you switch it on. When a wiki link of this vault finds nothing at home, Drey looks in the other vaults of the open workspace (`resolveWikilinkAcrossVaults`): first in the active one, then in the order of the vault list. The first match wins, and a file that git ignores counts only if no vault has another match. The tooltip then names the vault. If more than one other vault has a match, the link is underlined with dashes and the tooltip lists them.

The switch belongs to the vault that *contains* the link. If only your notes folder has it, a note there can reach the repository, but not the other way round. It is a setting of this computer and not of the workspace. Markdown links and embeds never leave their vault.

If one folder of the workspace lies inside another, for example a repository cloned into the main folder, the inner one is a vault of its own. The outer one does not contain its files. A link from the outer to the inner one needs the switch too.

A tab without a vault, such as an exported search summary, looks in all vaults of the workspace in the same order.

### In the Assistant's answers

The answers of a chat use the same check (`linkNodes`). Wiki links, web addresses and existing `.md` paths that contain a folder are clickable there. A click on a missing note creates it in the active vault, with the same question if something could not be read. A name that the model made up therefore becomes an empty note only when you click it.

## The list of files, and when it is out of date

`LinkLocator` computes its lists from the file trees that `VaultService` loads for the Files panel.

- **Built:** when the tree of a vault has arrived in the window.
- **Kept:** when a vault is there but cannot be read at this moment. The list from before stays, so its links are not drawn as missing. If only one folder in it cannot be read, the notes in this folder are missing from the list until it can be read again. A link to one of them is drawn as missing, and a click asks before it creates a note, because it would be a second one of that name.
- **Refreshed:** whenever a tree changes, after a file operation in Drey, after a refresh, and when the main process reports a change. All links on the screen are then drawn again, without waiting for an edit.
- **Out of date:** when another program creates or renames a file and nothing tells Drey, because [nothing watches your folders](../../../09_architecture_decisions/0018-manual-refresh-no-file-watcher.md) unless you switch it on. A new note is then drawn as missing until something reads the tree again. The click is still right, because it reads the folder before it creates anything. The opposite case ends in an error: a note that is gone looks fine, and the click says that it could not be opened.
- **Gone:** when the window closes. Nothing of it is on disk.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| Which file a link names is decided in `shared/`, never in a component. | The rename asks the same question in another process. Two answers would break links. | In part: `shared/link-rewrite/plan-click.spec.ts` checks what the rename answers, and `libs/markdown-surface/src/link-parity.spec.ts` that both take the same text for a link. No test compares which file each of them finds |
| What git ignores is found last, for the click, the completion and the rename alike. | A built copy would take the links of the real note. | `shared/wikilinks.spec.ts`, `src/app/editor/wikilinks/wikilink-targets.spec.ts`, `electron/link-rewriter-ignored.spec.ts` |
| A name with a dot is a name, and a file that exists is found whatever it is called. | Otherwise a click on `[[Release 1.2]]` creates a second file beside the real one. | `src/app/editor/wikilinks/wikilink-targets.spec.ts` |
| Before a note is created, the folder is read again. | The list can be older than the folder. | `src/app/editor/wikilinks/wikilink-targets.spec.ts` |
| No note is created unasked while a place that may hold it could not be read. | You would get a second, empty note of the same name. | `src/app/editor/wikilinks/wikilink-targets.spec.ts`, `src/app/palette/palette.service.spec.ts` |
| A note or file wins over a plugin's claim. | Your own note called `T-0121` must stay reachable. | `src/app/editor/wikilinks/wikilink-targets.spec.ts`, for a note |
| Links on the screen are drawn again when the list changes. | A link would keep its dotted line after you created the note. | `libs/markdown-surface/src/wikilink.spec.ts` for the drawing, `src/app/editor/wikilinks/wikilink-targets.spec.ts` for the signal when a plugin comes or goes; no test for the connection of the two |
| Only listed document types reach another program. | A note from a stranger must not start a program or contact a server. | `electron/open-document.spec.ts` |
| The window loads no page but Drey's own. | A page loaded into the window would have Drey's rights. | `electron/navigation-guard.spec.ts` for the decision, `src/app/services/link-navigation-guard.spec.ts` for the guard in the window; no test that the main process uses the decision |

## Where a change goes

- **A plugin wants names of its own to be links**, as Crew does with tickets. It claims them with `links.registerTarget` of the SDK. The core needs no change. If two plugins claim one name, the first one wins.
- **Another rule for notes of the same name.** Change `resolveNoteTarget`. Click, completion, rename and backlinks follow.
- **Another document type that opens in its own program.** Add it to the list behind `externalDocumentExtension`, after asking whether such a file can run code.
- **Another way to name a place in a file.** `headingLine` finds the heading of a note, and `WikilinkService` hands the page of a PDF to its tab. Both kinds of link go through there.

## What does not work

- The words of a link in the reference style, `[words][ref]`, cannot be clicked, only the address in the line that defines `ref`.
- A Markdown link inside a `==highlight==` cannot be clicked. A wiki link there can.
- `[[Palette\|colours]]`, as some programs write it in tables, is read as a link to `Palette\`.
- In a rendered table or HTML block a wiki link is plain text until you show the source.
- `[[Note#^block]]` opens the note at the top. `[[Note^block]]` finds nothing, so a click creates a note of that name.
- The PDF export prints wiki links as their source text. Embedded pictures are included.

## Architecture decisions

- [Wiki links](../../../09_architecture_decisions/0046-wikilinks.md)
- [Several vaults](../../../09_architecture_decisions/0051-multi-vault-registry.md)
