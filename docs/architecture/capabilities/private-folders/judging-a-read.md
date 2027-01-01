# Judging a read

A model asks for one file. Who says yes or no, and in which order are the questions asked?

## The idea

You ask the Assistant about the winter mode, on a hosted model that you have not trusted. It calls `vault_read` for `Plans/stores.md`. The name looks harmless. But this file is a link, and it leads to `Investors/stores.md`, which is private. The model gets a refusal that names the folder `Investors`, and no word of the note.

A file is therefore judged twice: by the name it was asked for, and by the place where it really lies. If either is closed, the file is closed. A name alone would be easy to get around, with a link, another spelling or `..` in the path. A file that does not exist is judged by the folder it would lie in, so the answer never tells what a closed folder holds. If a link leads nowhere, its place cannot be judged, and the file is refused. The note tools judge the file again after they have read it: if a folder on the way has become a link in the meantime, the text is dropped.

```mermaid
flowchart TB
    A["A file is asked for"] --> S{"Secret, or on<br/>Never read?"}
    S -->|yes| N["Refused"]
    S -->|no| C{"A saved chat that<br/>counts as private,<br/>and the reader<br/>is not trusted?"}
    C -->|yes| N
    C -->|no| F{"What does the mark<br/>of its folder say?"}
    F -->|Deny| N
    F -->|"Private, not trusted"| N
    F -->|"Allow or no mark"| Y["Read"]
    F -->|"Private, trusted"| B["Read, and the<br/>conversation is bound"]
```

*Each question looks at the name and at the real place. The first no ends it.*

**Saved chats are a case of their own.** They quote what a model has read, and they do not lie in the private folder. So while any folder is Private, all chat notes and the files under `tickets/_meta/chat/` count as private. The same is true while the lists of a workspace cannot be read, because a private folder may stand in them. Drey recognises a saved chat by the folder it lies in (`isConversationRecord`), not by its content. If you move a chat note to another folder, Drey treats it as an ordinary note, and it is no longer protected in this way.

**When the Assistant looks into your chats, each one is judged by itself** (`chatJudge`). It is open if nothing in it was read from a private folder: no record in its header or on an answer, no file that lies in a private folder today, and no such chat among those it looked into itself. A chat nobody can judge, for example one that was deleted, stays closed. Programs from outside, workers, errands and the attachments of a message go by the rule for all chats.

**A file with two names is not read.** A *hard link* gives one file a second name, and the system does not tell where the first one is. Drey cannot judge what it cannot see, so its readers for models refuse such a file (`LinkedFileRefusal`). You can still open it yourself, but the text of its tab goes with no message, and a search leaves the tab out.

**A notes folder that no workspace names is closed**, as soon as you have a workspace at all. Every notes folder of this computer then belongs to one. A name that none of them knows is left over from earlier, and the folder behind it may be closed.

**In the notes folder the strictest mark counts, whichever workspace wrote it.** The notes folder is seen beside every project. If the open project decided, a folder that *Drey* marks Deny would open as soon as you switch to *Kitchen planner*. So for the notes folder and everything below it, Drey asks the lists of all workspaces and takes the strictest answer (`strictestInNotes`). A folder of another project that lies in the notes folder is closed while that project is not open.

**A running request keeps its vaults.** You switch the project while the Assistant still writes. It goes on with the vaults and the lists of the project it began in (`ToolReach`), and gets nothing of the new one.

## Who takes part

```mermaid
flowchart TB
    CT["callTools<br/>the tools of one request"] -->|"lists and trust"| RP["ReadPoint"]
    CT -->|"still the same<br/>connection?"| RR["RequestRoute"]
    CT --> TS["ToolScope<br/>judges each call<br/>of a note tool"]
    AG["AttachmentGate<br/>files of a message"] --> RP
    JR["judgeRead<br/>a plugin asks<br/>about one file"] --> RP
    MC["MCP server"] -->|"never trusted"| RP
    TS --> AC["decideAccess<br/>the rules"]
    RP --> AC
```

*Several doors, one set of rules behind them.*

| Component | Decides | Does not decide |
|---|---|---|
| `decideAccess` and the functions beside it in `access.ts` | what the lists mean for one path. Pure functions, no files | who the reader is |
| `ReadPoint` | whether the reader of this request is trusted, and hands out the current lists | about a single file |
| `RequestRoute` | that a request stays on the connection it was judged for | whether that connection is trusted |
| `ToolScope` | whether one call of a note tool may read or change its file, in the order above | whether you are shown a question |
| `judgeRead` | the same for one file a plugin wants to read itself, such as a picture | what the plugin does with the answer |
| `AttachmentGate` | which attached files, open tabs and selections go with a message | what the conversation may do afterwards |
| `workspaceRepositories` | which repositories a model is offered. The open workspace decides about Private and Deny, in the notes folder all of them do, *Never read* is added up over all, and unreadable lists of another workspace close what it shares | how a file in them is searched |

## The flow

### A note tool reads

```mermaid
sequenceDiagram
    participant A as Assistant
    participant CT as callTools
    participant RP as ReadPoint
    participant M as Model
    participant TS as ToolScope
    A->>CT: start a request
    CT->>RP: who reads, and what do the lists say?
    RP-->>CT: not trusted, lists of this moment
    CT->>M: message and tools
    M->>CT: vault_read Plans/stores.md
    CT->>CT: still the same connection?
    CT->>TS: may it be read?
    TS->>TS: by name: no mark
    TS->>TS: real place: Investors, Private
    TS-->>CT: refused, the folder is private
    CT-->>M: refusal without content
```

*The file is not opened before the answer is known.*

1. **The reader is fixed when the request starts.** `ReadPoint.route` takes the connection and the model of this request, not whatever the settings say later. If you switch the connection in the middle of an answer, `RequestRoute` stops the request before its next step. Otherwise the text read so far would go to a connection it was never judged for.
2. **The lists and the vaults are taken at the same moment.** `ReadPoint` asks for the workspaces, and this looks whether a workspace file has changed since. The Assistant's note and code tools then keep these lists until the answer is finished. The MCP server asks again for every call.
3. **Each call is judged** by `ToolScope.readRefusal`, in the order of the first picture.
4. **A list or a search judges every hit.** Closed files are missing from the result, and the last line names the closed folders (`gatedSummary`). The task list does the same with every task (`gatedTasks`). It names them whether or not something in them fits the words or the pattern. If it did so only with a hit, a model could try one word after the other and learn what stands in a closed file. If something could not be read, the answer gives a number and no names, and closed places are left out of that number (`openGaps`). A single private file name in a result binds the conversation, because a name can be a secret too.
5. **If something private was let through**, the result says so, and the caller hears it through `vaultToolsReadPrivate`. What follows is on [Private content in a conversation](private-in-a-conversation.md).

If the lists cannot be read, everything in that workspace is refused, for a trusted reader too.

### An attached file, and a file of a plugin

The window sends only the path of an attached file. The main process judges and reads it itself, so a mistake in the window cannot smuggle content past the rules. An open note or tab is different: its unsaved text exists only in the window. The main process judges the path and takes the text as the window sends it. It cannot check that the two belong together. If a file is refused, the message goes out without it, and the conversation says which file was left out and why.

A file that you opened from outside your notes folders can lie in a folder of another workspace. `judgeOutside` asks the lists of every workspace on this computer that holds it, also of one that is not open. It goes by the path and by the real place, and the strict answer wins.

A plugin that reads a file by itself, such as the text recognition, asks `judgeRead` first. It gets two answers: whether the file is closed, and whether it is private and so binds the conversation. If the check fails for any reason, the file counts as closed.

For a repository (`releasedRepoTools`) Drey is coarser. A call can touch many files at once, so any call on a repository with a private folder in it binds the conversation, even if it only read the readme.

The history of a repository needs a rule of its own, because the subject of a commit speaks of the files it changed. `openCommits` applies it. A commit that touches only closed files is left out. One that touches open and closed files is shown with its hash and date, but without its subject, and a search for a word of the subject does not find it. If git gives more output than Drey takes, the answer says that it was cut off. A commit whose files git could not name to the end is treated like one that touches closed files.

### A model wants to change something

A change is judged like a read, with one more question: where will it land? The target of a new file does not exist yet, so Drey looks at the nearest folder that does (`nearestRealPlace`).

- Whoever may not read a folder may not write, move or delete in it either.
- `.drey/workspace.md` holds the marks. No note tool writes, moves or deletes it, its folder or a folder above it, whatever you have allowed.
- A file that would leave a private folder is always asked about, whatever the settings for writing say.

**Moving a folder** needs a look inside, which `moveHolds` takes. Suppose a hosted model wants to rename `Partners`, an open folder that contains `Partners/Investors`. If it were allowed, the model would decide where a private folder lies.

```mermaid
flowchart TB
    M["A tool wants to<br/>move a folder"] --> H{"Does it hold something<br/>closed to this reader,<br/>or a workspace file?"}
    H -->|yes| N["Not moved"]
    H -->|no| T{"Does it hold a<br/>private folder?<br/>The reader is trusted"}
    T -->|yes| Q["You are asked,<br/>the folder is named"]
    T -->|no| R["The usual rule<br/>for moves"]
    classDef you fill:#ffe2b8,stroke:#b86e00,color:#222
    class Q you
```

*A model cannot take along what it may not see.*

Drey repairs the links to a moved note everywhere, in closed notes too, because a broken link would be your loss. It does so itself, and the model learns nothing about those notes, only how many of those files could not be updated. If the marks have to follow the folder, this happens [while it is moved](marks-and-lists.md#you-rename-a-marked-folder).

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Every host of the note tools says where a path really lies.** `realPath` and `entryExists` are required in `ToolVault`, and all of them resolve links through `real-place.ts`. | A host without it judged a link by its name, and an agent could read a private note through a junction. | `vault-links.spec.ts` for the agents, Pia and the phone, and for Drey's own tools |
| **A file from outside is judged by every workspace that holds it.** | You could open a private file of another workspace from the Explorer and attach it. | `outside-path.spec.ts`, `attachment-gate-places.spec.ts` |
| **A skill reaches an agent only after its folder was judged at that moment,** in the service too. | You mark the folder Private after you put the skill into use, and the copy would still go out. | `skills-for-agents.spec.ts` |
| **Every new way to a model asks the read point.** | The way that forgets it leaks the folder, and you notice only when the text is gone. | nothing. No test finds a plugin that sends note text without asking |
| **A path is judged by its name and by its real place.** | A link with a harmless name would open the folder. | `access.spec.ts`, `judge-read.spec.ts` |
| **Trust comes from your switch, never from the address.** | A program on your computer can pass everything on to the internet. | `access.spec.ts`, `plugin-context-turn-model.spec.ts` |
| **The connection that is judged is the one the running request uses**, not the one in the settings now. | If you change the settings in between, a private text would reach the new connection. | `read-point.spec.ts`, `plugin-context-turn-model.spec.ts` |
| **An answer never depends on what stands in closed files.** | A model could try words until one of them changes the answer. | `search-oracle.spec.ts` for notes, `repo-oracle.spec.ts` for code |
| **What cannot be judged is closed.** | A skipped rule would open the very folder it was written for. | `access.spec.ts`, `judge-read.spec.ts` |
| **A refusal comes before a question.** | You would allow something that is then refused. | `write-asks.spec.ts`, `move-closed.spec.ts` |
| **No note tool changes the workspace file.** | A model could take the mark off and then read. | `move-closed.spec.ts` |
| ***Never read* holds for reading, for writing, and for the old and the new path of a move.** | A model could otherwise rename `stores.sql` to `stores.txt`, and the pattern `*.sql` would no longer cover it. | `move-closed.spec.ts` |
| **A folder with something closed in it is not moved.** | Otherwise a model decides where your private folder lies. | `move-closed.spec.ts` |

| **A switch of the project opens nothing in the notes folder and adds nothing to a running request.** | A model would read a folder because you looked at another project. | `notes-region.spec.ts`, `notes-folder.spec.ts` |

## Where a change goes

**A new tool that reads notes:** add it to the vault tools in `shared/vault-tools/` and ask `ToolScope.readRefusal` before you read. For a list, ask `isReleased` for every entry and call `disclose` for every one you show.

**A plugin that reads a file for a model:** call `ctx.vault.judgeRead` with the vault and the trust of the connection. If the answer says `private`, bind your conversation.

**A new kind of secret file:** add the name to `packages/workspace/src/deny/built-in-deny.ts`. All readers follow.

**Another meaning for folders without a mark:** one constant, `UNLISTED_READS_AS` in `access.ts`.

## Architecture decisions

- [One read point](../../../09_architecture_decisions/0141-one-read-point.md)
- [Private belongs to the connection](../../../09_architecture_decisions/0138-private-is-a-connection-flag.md)
- [One set of note tools](../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)
