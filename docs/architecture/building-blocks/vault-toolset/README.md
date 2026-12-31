# Vault toolset

The vault toolset has one responsibility: it is the set of operations a model has on the vault and on the code of a workspace. It is a block of its own because the Assistant, programs on the MCP server and Crew all need these operations. With one copy for each, checks, limits and write rules would drift apart, and a new capability would have to be built several times.

This page opens the block *Vault toolset* of [Drey](../../README.md#5-building-block-view).

## Context and scope

### Responsibility

**It is responsible for**

- the tools a model can call: their names, arguments, limits and result texts;
- applying the scope, the write rule and the access rules to each call;
- deciding whether a change is written, asked first or kept as a suggestion;
- keeping the text from before a change, ahead of the write;
- repeating, before a write, the check that the file is still the one that was shown;
- stating the port that a host implements to give the tools a vault.

**It is not responsible for**

- the rules of who may read what (the [read point](../read-point/README.md));
- reading and writing files and rewriting links (the vault layer);
- talking to a model and running the loop of tool calls (the conversation and the responder, see [Tools](../plugins/assistant/capabilities/tools.md));
- showing a question to the owner (the Shell);
- offering the tools to other programs (the [MCP server](../mcp-server/README.md)).

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| `VaultTools`: list the offered tools, run one call | Plugin host, MCP server, Crew's tool service in Drey Service | The note tools, the comment tools and the task list. |
| `RepoTools`: the four repository tools | Plugin host | Read code of the active workspace's repositories, as far as the reader may. |
| `VaultCallOptions`, the options of one tool call | Every caller | Say who calls: scope, write rule, write grant, reader's rights, attached files. |

**Uses**

| Neighbour | What for |
|---|---|
| `ToolVault`, the port the host fills | Listing, reading, writing and deleting files, and their comment files. |
| [Read point](../read-point/README.md) | Refuse or allow each path, and say whether a change must be asked. |
| Open tabs of the window | Read unsaved text, and apply a change in the tab that holds the file. |
| Search and task providers of plugins | Tag search and the task list. |
| `CommentDocumentRegistry` | The documents of plugins that take comments. |
| Host callbacks | Ask the owner, rename with links, announce changed files. |

## Building block view

![The vault toolset: VaultTools routes calls to reading, changing, moving and commenting; all work over the port ToolVault. RepoTools works beside it over RepoHost](parts.svg)

*Calls enter at the top, the middle row does the work, and the bottom row is how the work reaches files.*

### `VaultTools`: which tools, and where a call goes

`VaultTools` decides which tools a caller gets and routes each call. With the write rule "off", it leaves out the tools that change notes, unless a file is attached: then edit and write stay for that file and ask first. Comment tools stay, because they do not change a note. It turns every failure into a text that starts with "Error:", so that a model can read it and try again. It also marks a result that showed Private content or text from others.

### `vaultList`, `vaultSearch`, `vaultRead`: finding and reading

These three functions decide the limits: how many files a list names before it summarises by folder, how many hits a search returns, how many lines a read gives. Search is exact matching over the files, with no index of its own, and only the tag filter asks the [section index](../../capabilities/search/the-section-index.md). It leaves out what git ignores, unless the model names one such file; a listing shows it. If a vault, a folder or a note could not be read, the others are searched, and the answer says how much is missing (`SearchGaps`, `openGaps`). What is closed to the caller is not counted ([A model searches](../../capabilities/search/a-model-searches.md#what-the-answer-says-when-something-is-missing)). With `chats` the search goes through your chats with the Assistant instead of the notes (`searchChats`); it and a read of such a chat show what was said, not what tools had read (`spokenChat`). Read and search take the unsaved text of an open tab before the file on disk (`currentText`); a listing takes headings from disk. Folders a model may not read are named once and not shown.

With `changed_since` a list names only the notes changed on that day or later, newest first, each with its day. The time is that of the file on disk (`VaultManager.listMarkdownStats`); no note is opened for it. A sync or a git checkout can set it, which the description of the argument tells the model. The argument is offered only where the host knows the times, so not to a worker of Drey Service.

### `FileProcess`: the text of a PDF, a Word or an Excel file

`vaultRead` reads a PDF by pages where the host has a `PdfReader`. The rules decide first, by the same `ToolScope` as for a note, and only then are the bytes read. `FileProcess` in the main process hands them to a program of its own, because a PDF is a file from others in a format with a long history of traps. The program may read only its own folder, can start neither another program nor a thread, and gets the bytes over its input. The network is not closed to it, but it asks for no address. Drey ends it after 30 seconds and when the turn is stopped. V8 ends it when its heap is full, and `watchMemory` in the program ends it at 1 GB, which also counts what a file unpacks to. It holds PDF.js and answers lines of text; `pageLines` puts the pieces of a page into reading order, column by column, and `withFields` puts what was filled into a form behind its label. The answer counts as text from others only where the folder or the address does. `web_fetch` and `AttachmentGate` use the same reader ([ADR-0180](../../../09_architecture_decisions/0180-a-pdf-is-read-by-a-locked-down-program.md)).

A Word or Excel file goes the same way to a second program, where the host has an `OfficeReader`. `OfficePackage` unpacks the parts it needs, 200 MB in all at most, and `readXml` refuses a document type. `readWord` answers Markdown with comments and changes in brackets, which `vaultRead` shows by lines like a note. `readSheets` answers the rows of the sheets, each value as Excel shows it (`shownNumber`) with its formula, and where to go on.

`vault_word_create` and `vault_excel_create` make new files where the host has an `OfficeMaker` (`makeWord`, `makeExcel`). `OfficeFiles` in the main process writes the bytes; `checkedFormula` refuses a formula that reaches out of the file. The write asks what every change asks (`commit`) and ends in `ToolVault.createBytes`, which writes only where nothing stands. The tools that write text refuse such a path ([ADR-0231](../../../09_architecture_decisions/0231-word-and-excel-files-are-read-by-a-locked-down-program-and-made-anew.md)).

`vaultLook` shows the model a picture under the same rules. It is offered only where the host makes pictures (`PictureMaker`) and the call takes them (`VaultCallOptions.look`), so neither to a program on the MCP server nor to a worker. In such a call pictures are also listed. [Pictures and PDF](../../capabilities/pictures-and-pdf.md#a-model-looks-at-a-picture) tells the whole way ([ADR-0186](../../../09_architecture_decisions/0186-the-assistant-may-send-a-model-a-picture.md)).

Drey Service and Crew fill neither reader: there such a file is refused as one without text, and so is one attached to a conversation that Crew answers.

### `vaultEdit` and `vaultWrite`: changes

`vaultEdit` replaces given passages, `vaultWrite` a whole file. Both check in a fixed order: the file is in scope, the caller may write there, and the change can be applied. A passage can also be named by its first and last words, or a table cell by row and column. That name is looked up in the text the caller was given (`GivenTexts`) and must stand unchanged, exactly once, in the text of now. Then `commit` takes the route: write now, ask the owner first, or keep it as a suggestion. `vaultPropose` takes the same edits and always leaves a suggestion. Before a note is written, `commit` hands its text to the host as a *step* ([Changes at once](../../capabilities/comments/suggested-changes.md#a-change-you-asked-for)); if the host cannot keep it for the Assistant, nothing is written. After a question it reads the file again and writes nothing if the text has changed. Each write to a file that is not open also names the time the file had when its text was read, so a change of another program in between is refused, whether or not there was a question. An open tab takes a change only while it still holds the text the change was made from, so what the owner typed meanwhile stays. None of the two writes a comment file. After a conversation has read Private content, a change to a place outside Private folders is always asked. After it has read [text from others](../../capabilities/text-from-others.md), a change is asked unless its step or record can take it back, and always in a file that acts later (`actsLater`). A suggestion waits for the owner anyway.

### `vaultCalendarFile`: dates for a calendar

A model names the entries (title, start, end, time zone, place, note, alarm), and `calendarText` in `shared/calendar/` writes the calendar file (RFC 5545), because one wrong line makes a calendar refuse it. A time stays the clock time of its place: the file names the zone and explains it (`VTIMEZONE`), computed from the zone data of the program. A second call with the same path finds the entries again by title and start and keeps their `UID`; an entry that changed counts its version up, and one that did not stays to the letter. A file of another program is refused, because what Drey does not know in it would be lost. The question before a write shows the entries as text. The checks and the way through `commit` are those of a note. A file that is no note has no undo and no local version. It opens in the calendar program on a click ([Following a link](../../capabilities/links/following-a-link.md)).

### `vaultDrawing`, `vaultDrawingChange`, `vaultDrawingCreate`: drawings

A draw.io drawing is mostly stored packed, and a wrong name in its XML makes an arrow disappear. So a model reads a drawing as a list of boxes and arrows with their ids, and answers with orders: rename, add, connect, remove. `changePage` carries them out together or not at all and leaves every byte outside the named cells as it was; `DrawingFile` unpacks a page up to a fixed size and packs it again. A new drawing is made from Mermaid text. The picture is drawn by a `DrawingEngine`, which the plugin [Diagrams](../plugins/drawio/README.md) offers; without one the three tools are not there. The checks before a change and the way through `commit` are the same as for a note. A tab that holds work not yet saved writes it first (`OpenDocs.settle`), or nothing is changed. For the Assistant `vault_edit` and `vault_write` refuse a drawing and name the right tool, and `vault_read` gives the list.

### `vaultMove` and `vaultDelete`: moving and deleting

`vaultMove` renames a file or folder through the vault layer's rename, which keeps links. `checkMove` decides what must not move, for example a folder that holds a closed file or one that cannot be read, the workspace file or a comment file, and `travelTest` which attachments go along. A deletion (`vaultDelete`) is refused when the write rule is "off" and asked in every other case. A deleted file goes to the recycle bin; where there is none, it is gone for good.

### `changeComments` and `suggestChange`: comments and suggestions

This part owns what lies beside a note in its comment file. Four tools read, add, answer and resolve comment threads. `commentTool` picks the `CommentStore` a call is about: the notes with their comment files, or `DocumentComments`, the documents that plugins registered. There it judges the folder of the document through the read point, and leaves out what the owner has not sent ([ADR-0163](../../../09_architecture_decisions/0163-a-plugin-registers-a-document-that-takes-comments.md)). They need no confirmation, except after a read of Private content, for a comment outside Private folders, and after a read of text from others. An agent cannot comment on a note in a folder that is Read only for its workspace. A suggestion is a change that waits there until the owner accepts or rejects it. `suggestChange` requires a reason for each suggestion, and it refuses to overwrite or settle a suggestion of someone else. `changeComments` sends each change of a comment as an operation, which the host applies to the comment file as it stands, under the save lock of the note. [Comments](../../capabilities/comments.md) explains both for the owner.

### `ToolVault`: the port to the files

`ToolVault` is the contract between the tools and their host. It names the vault operations and nothing of Electron. Every host must also say where a path really lies after all links are followed, because the tools judge a link by its target. The access to open tabs (`OpenDocs`) and the callbacks to the owner stand beside it. Drey's main process fills the port with `VaultManager`. Drey Service fills it with `DiskToolVault`, which changes notes and comment files under the same save lock as Drey. There nobody is asked: a worker writes within its grant or not at all, workers are offered no deletion, and Pia moves nothing.

### `LinkGuardedVault`: nothing lands outside the vault

`LinkGuardedVault` wraps `VaultManager` for the tools in the main process. Before every write, delete or move it checks that the target really lies inside the vault after all links are followed. It is a second line behind the checks of the tools. The owner's own saves do not pass it.

### `RepoTools`: reading code

`RepoTools` list files, search text, read a file and show the git history of a repository. They decide limits, refuse paths outside the repository and files on the deny list, and wrap the result as untrusted content. They offer nothing without a repository. They never change anything.

### `NodeRepoHost`: the port for code

`RepoTools` have a port of their own, `RepoHost`, and `NodeRepoHost` implements it. It runs the installed git without a shell, with time and size limits, and reads files that have one name only. `workspaceRepositories` answers which repositories the active workspace has and which rights the reader holds there.

## Runtime view

The [Tools](../plugins/assistant/capabilities/tools.md) page shows how a call of the Assistant arrives. This scenario shows what happens inside, for a change.

```mermaid
sequenceDiagram
    participant C as Caller
    participant T as VaultTools
    participant W as vaultEdit
    participant R as ToolScope
    participant V as ToolVault
    participant O as Owner
    C->>T: edit note
    T->>W: call with its options
    W->>R: may this caller write here?
    R-->>W: yes, or a refusal
    W->>V: current text (open tab first)
    alt suggestion
        W->>V: write the suggestion beside the note
    else ask first
        W->>O: show before and after
        O-->>W: accept or decline
        W->>V: read again, write if unchanged
    else write now
        W->>V: keep the text before
        W->>V: change the open tab, else the file, if unchanged
    end
    W-->>C: result text
```

A suggestion needs an existing Markdown file, and either the tool `vault_propose` or a session that may only suggest. A plugin's session may only suggest unless it asks for direct writing; the Assistant asks for it in a conversation, and not for a review or an answer to a comment. Without that the change takes one of the other two routes. There are two exceptions: a review pass is refused, because it may only suggest, and an existing diagram is written at once, after a record with the version before it. It is asked first if writing is switched off and it is attached, or if the conversation has read text from others. A declined change writes nothing and tells the model so. If the file changed while the owner was thinking, nothing is written and the model is asked to read again.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Notes and attachments | The vault | The toolset keeps no copy. |
| Comment threads and suggestions | Comment file beside the note | Travels with the vault. Lost file means lost threads. |
| Texts from before a change (steps) | Kept by the host in Drey's data folder | Until the owner is done with the change, or 30 days. Lost means that Undo and the comparison are gone, not the note. |
| Scope, rights and grant of a call | Call options in memory | Built by the caller for one call. |
| Write rule and switches | Settings | Read at each call. |

### Rules

| Rule | Why | Held by |
|---|---|---|
| A new vault capability is added here, not beside it. | One behaviour for all callers ([ADR-0071](../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)). | *nothing* |
| A deletion is asked before it happens. | A comparison of texts cannot show a deletion, so it gets a question of its own. | `electron/mcp/vault-tools.spec.ts` |
| A comment file is changed only by the comment tools and by suggestions. | A model could otherwise write a decision of the owner into it. | `shared/vault-tools/comment-file-guard.spec.ts` |
| A closed folder is neither read nor changed by any tool. | [INV-SYS-05](../../README.md#inv-sys-05-the-core-decides-what-may-reach-a-model-connection) | `shared/vault-tools/access.spec.ts` |
| What a plugin closes to tools is read but not changed, moved or deleted by them. | A plugin's settings steer what its agents may do. | `electron/mcp/closed-to-tools.spec.ts` |
| In the main process, a change that lands outside the vault is refused again at the last step. | A link can change after the first check. | `electron/mcp/link-guarded-vault.spec.ts` |
| Every host passes the tools a guarded vault. | The tools' own checks are not the only line. | *nothing* |

## Architecture decisions

**One implementation serves every caller.** Two tool families existed for the same job, with different arguments and answers, and a tool could run that was never offered. The cost: the same code must fit three very different hosts, so its call options are many ([ADR-0071](../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)).

**The tools work over a port, not over `VaultManager`.** The same tools then run in the main process and in Drey Service, which has no Electron. The cost: the port has optional members, and each host must be checked for what it leaves out `⚠ inferred`.

**A change to part of a file is an exact replacement that must match once, unless the model asks to replace every match.** A model then cannot change a place it did not quote. The cost: a model with a stale or wrong quote must read again ([ADR-0071](../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)).

**Search has no embeddings and no index of its own.** Exact matching needs no model and no data that can go stale. The cost: a model must guess the words, and a large vault hits the search limits ([ADR-0072](../../../09_architecture_decisions/0072-vault-context-by-text-search.md)).

**A deletion is always asked.** A caller that may write without asking still cannot delete on its own. The cost: an unattended program cannot clean up, and Drey Service offers no deletion ([ADR-0071](../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)).

**A drawing is changed by names, never as XML.** A model cannot damage the file, and what the owner moved by hand stays. The cost: it can change neither places nor colours ([ADR-0184](../../../09_architecture_decisions/0184-the-assistant-changes-drawings-by-names.md)) `⚠ proposed`.

**A requested change is written, a found one is suggested.** The owner reads the finished text and does not confirm what he ordered. The cost: a wrong change stands in the note until he sees it, so its text before must be kept first ([ADR-0174](../../../09_architecture_decisions/0174-a-requested-change-is-written-at-once.md)) `⚠ proposed`.

**Suggestions are stored beside the note, not in it.** The note stays plain Markdown until the owner accepts. The cost: a second file that must follow renames and has no version history ([ADR-0113](../../../09_architecture_decisions/0113-comments-and-suggestions-as-mrsf-sidecars.md)).

## Risks and technical debt

- The folder is entered from two sides: the code is in `shared/vault-tools/`, but the plugin host imports it through `electron/mcp/`, which only passes it on. That reads as if the toolset were part of the MCP server.
- Some files are over the limit of 300 lines, among them the one of `ToolScope` (about 400).
- A plugin can reach the vault by its own code. The rule "no second way" holds by review only ([chapter 11](../../README.md#11-risks-and-technical-debt)).
- Repository tools are a separate family with their own port. A new limit or check must be added in both.
- Comment changes are not confirmed, even where the caller's writes are. The exceptions are a conversation that has read Private content and one that has read text from others.
