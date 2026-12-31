# Read point

The read point has one responsibility: it decides whether a given model may read or change a given path. It is a block of its own because many parts of Drey hand folder content to a model. If each part judged by itself, one forgotten rule would send private content away, and nobody would see it before it had left.

This page opens the block *Read point* of [Drey](../../README.md#5-building-block-view).

The marks, what they cover and where the protection stops are explained in [Private folders](../../capabilities/private-folders.md). This page says how the block is built.

## Context and scope

### Responsibility

**It is responsible for**

- the format of the access lists and the meaning of their rules;
- the answer for one path and one reader: open, private or denied;
- finding out who the reader of a request is;
- refusing files that no model may read, such as key files;
- the sentences a model reads when something is refused.

**It is not responsible for**

- reading workspace files, resolving links on disk and writing the lists (the vault layer, see [chapter 5](../../README.md#5-building-block-view));
- storing the trust flag of a model connection (Settings);
- asking the owner (the [vault toolset](../vault-toolset/README.md) asks, the Shell shows the question);
- keeping a conversation bound after it read a Private folder (each responder, see [Private folders](../../capabilities/private-folders.md#a-conversation-that-has-read-private));
- enforcing anything on other programs that open files by themselves.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| `ReadPoint`, the composition in the main process | Plugin host, attachments of a turn, MCP server | Name the reader of a request and build its rights. |
| `vaultAccessOf`, the same rights as a plain function | Plugins of Drey (Assistant, OCR, Blender) | Build the rights where no `ReadPoint` object exists. |
| `ServicePartNotes`, the answers for a part of Drey Service; `ctx.vault.access` and `ctx.vault.folderAccess` in the main process | Crew | Get the answer without the lists: for a reader in a workspace, for folders of all workspaces, for the owner's phone. |
| `ToolScope`, the judge of one tool call | [Vault toolset](../vault-toolset/README.md) | Ask for each path whether it may be listed, read, changed or moved. |
| `ReadGate`, the deny list as one function | Repository tools, Crew | Refuse secret, listed and binary files. |
| `readPiaAccess`, the reader of the stored lists | Workspace definition in `packages/workspace` | Turn the file's text into rules and report what it cannot read. |

**Uses**

| Neighbour | What for |
|---|---|
| Vault layer | The list of workspaces with their lists, and the real place of a path behind a link. |
| Settings | The model connection of a request: provider, address, model and the owner's flag. |

## Building block view

![The read point: ReadPoint and ToolScope ask decideAccess, which rests on the access lists, the place rules and ReadGate](parts.svg)

*The two boxes at the top are asked by other blocks, the middle row answers, and the bottom row holds the rules the answer rests on.*

### `ReadPoint` and `RequestRoute`: who reads

`ReadPoint` finds out who reads. It takes the connection a request runs on and the model the request picked, and answers with one bit: this reader may or may not read Private. `RequestRoute` remembers the provider, address, model and flag of that moment, so that a later step of the same request can check that it still goes there. Programs on the MCP server and Crew's workers always count as readers without the flag. A turn of Pia through a coding agent program has a flag of its own, for one combination of model, account and program (`routeReadsPrivate`). A file outside every vault is judged by the lists of all workspaces (`judgeOutside`).

### `ToolScope`: the judge of one tool call

`ToolScope` holds the vaults the call may touch, the files it carries by itself (the attached note) and the rights of its reader. For each path it checks, in this order, `ReadGate`, the records of conversations and the folder rules. It runs all of these checks on the name first, and then all of them again on the place a link leads to. It also records that the call showed something from a Private folder, which later binds the conversation.

### `decideAccess`: open, private or denied

`decideAccess` turns the lists of all workspaces and the reader into one answer per path. The rule on the deepest folder counts, then the rule on the source (one folder a workspace is made of), then the default. Without any workspace nothing is judged by folder. As soon as there is one, a vault that no workspace names is closed, because its id is left over from earlier and the folder behind it may carry a mark. Where two workspaces name one vault, the folder rules of the active one count. The *Never read* lists of all of them count, and unreadable lists in any of them close the folder. The same file decides two questions about changes: whether a change must be asked, and whether a move leaves a Private folder. It also builds the rights of a reader from the lists (`vaultAccessOf`).

### `folderAccessOf`: the answer for a reader without a workspace

An agent of Crew works in a repository that several workspaces may hold, and the owner's phone shows tickets of any of them. No workspace is the active one for them. `folderAccessOf` therefore adds the lists of all workspaces up: what one of them closes is closed, with everything inside it. The answer names folders on disk instead of vaults: the closed ones, the ones with any mark (nobody who cannot write the lists may move them), the *Never read* patterns with the folder they are written for, and the workspaces whose lists cannot be read. For an agent, Private is closed like Deny, and so are the records of conversations while any folder is Private. A list with an entry nobody can read may have held a Private folder, so it closes all records too. A workspace whose file cannot be looked at now, because its drive is away, counts by its last lists; without a Private folder in them it closes only its own records. Each closed folder names the workspace that closes it. For the owner's device only Deny is closed. The reader finds its own paths in the answer; it decides nothing.

### `accessRefusal`: what a model is told

`accessRefusal` writes the sentence for the model. A refusal by a folder rule names the folder and says that the model should not ask for it. No refusal carries content. `isConversationRecord` recognises chat notes and session files. While any folder is Private, those records are closed to untrusted readers, because an answer in them may quote a Private folder.

### `PiaAccess`: the lists of one workspace

`PiaAccess` is the format of the lists, and the functions beside it look a folder up in them. `readPiaAccess` reads the `pia:` key of the workspace file, compares folder names without regard to case, and resolves `..`. It reports each entry it cannot read, and `decideAccess` then closes that workspace. A change of a list is described as data (`PiaChange`) and applied to the lists as the file holds them at that moment.

### `placeOf` and `AccessMarks`: a mark follows its folder

A mark is a property of a folder on disk, not of a name. The functions around `placeOf` in the package `workspace` hold this rule, and `AccessMarks` in the main process applies it when a folder changes its place. When one folder is reached through two sources, or by two names inside one because a link leads to it, a closing rule on either counts for both (`piaThrough`). When Drey renames, moves or copies a folder, or a folder becomes a source, they compute where the rules must go. `shutFoldersOf` closes folders that an unreadable workspace shares with a readable one.

### `ReadGate` and `DenyList`: files no model reads

`ReadGate` refuses files by name, whatever the folder rules say. Its `DenyList` holds the built-in list of key and credential files and folders and the workspace's *Never read* list. The gate adds the binary file types that text readers skip. A PDF, a Word and an Excel file are among them, except for the two readers that can give their text: the vault tools and `AttachmentGate`. It also owns the rule for hard links (a second name of one file on disk): a model gets no such file, because the other name cannot be checked. A workspace can only add to the list.

## Runtime view

A path is judged twice, by its name and by where it really lies. The picture does not show why both steps are needed.

```mermaid
sequenceDiagram
    participant T as VaultTools
    participant S as ToolScope
    participant G as ReadGate
    participant D as decideAccess
    participant V as Vault layer
    T->>S: may I read open/link.md?
    S->>G: refused by its name?
    G-->>S: no
    S->>D: folder rule for open/link.md
    D-->>S: open
    S->>V: where does it really lie?
    V-->>S: closed/c.md
    S->>G: refused by its real name?
    G-->>S: no
    S->>D: folder rule for closed/c.md
    D-->>S: denied
    S-->>T: refusal naming the folder, no content
```

A link or a junction can lead from an open folder into a closed one. So a path that passes by its name is judged again at its target. A target outside the vault is refused. If the rules let a read through and the target is in a Private folder, `ToolScope` notes this for the conversation.

A rename must not open a folder. The vault layer asks `AccessMarks` before it renames a marked folder.

```mermaid
sequenceDiagram
    participant V as VaultManager
    participant P as AccessMarks
    participant L as Access lists
    V->>P: folder Acme becomes Beta
    P-->>V: rules for Beta
    V->>L: write the rules for Beta, keep those for Acme
    V->>V: rename the folder
    alt rename worked
        V->>L: remove the rules for Acme
    else rename failed
        V->>L: take the new rules back
    end
```

The order matters. A crash between the two writes leaves rules for both names, never for none. If the lists cannot be read whole, or this device cannot read which workspaces it has, no folder is moved.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Allow, Private, Deny and *Never read* lists | `.drey/workspace.md` in the workspace | Travels with the workspace. Without the file and without a remembered copy, the marks are unknown. |
| Last readable text of the lists, and where the sources lay | Workspace settings of this device | Keeps folders closed while the file is out of reach. Never written back into the file. |
| Trust flag of a connection | Settings of this computer | Cleared when provider, address or key change. Lost settings mean no trust. |
| Built-in list of secret files | In the code | Changes only with a new version of Drey. |
| Rights and route of a request | Memory | Built for a request or a call, then dropped. |

### Rules

| Rule | Why | Held by |
|---|---|---|
| Private is open only to a reader with the flag, and a `-cloud` model never has it. | Trust is the owner's decision, and such a model is hosted. | `shared/vault-tools/access.spec.ts` |
| Deny is closed to every reader. | It is the strongest mark. | `electron/access/read-point.spec.ts` |
| Unreadable lists close the workspace. | See the decision above. | `shared/vault-tools/access.spec.ts` |
| A request is refused when Settings would route it elsewhere. | The judgment counts for one connection. | `electron/access/read-point.spec.ts` |
| A link is judged by its target too. | A link must not open a closed folder. | `shared/vault-tools/access.spec.ts` |
| The new rules are in the file before a folder gets its new name. | No moment with an unmarked folder. | `electron/workspace/access-marks.spec.ts` |
| A part that hands content to a model asks the read point. | [INV-SYS-05](../../README.md#inv-sys-05-the-core-decides-what-may-reach-a-model-connection) | *nothing* |

## Architecture decisions

**One set of rules answers for every way to a model.** Before, "who may read" and "which model is this" were decided in the window, the main process, the plugins and Crew, and each review found one more way that judged differently. The cost: each new way to a model must ask, and nothing in the build forces it ([ADR-0141](../../../09_architecture_decisions/0141-one-read-point.md)).

**Trust is a flag the owner sets on a connection.** Drey cannot know where a model runs, because a local address may forward to a hosted service. The cost: a hosted connection with the flag receives Private content ([ADR-0138](../../../09_architecture_decisions/0138-private-is-a-connection-flag.md)).

**The reader is taken once from the running request, and the request stays on that connection.** Settings can change while a request runs, and the next step would then reach a model that was never judged. The cost: such a change stops the request, and the owner must send it again ([ADR-0141](../../../09_architecture_decisions/0141-one-read-point.md)).

**Lists that cannot be read close the whole workspace.** A rule that is only skipped would leave its folder open. The cost: one misspelt entry stops every model reading the workspace until it is fixed. If the device cannot read its list of workspaces, every folder is closed to models until that file is repaired ([ADR-0141](../../../09_architecture_decisions/0141-one-read-point.md)).

**A mark follows its folder.** A rule written only by name would open a folder when it is renamed. The cost: Drey rewrites lists on every such rename, and a rename made by another program is not followed. The mark then stays in force for the old name and is shown as missing. Only when the owner shows the new place of a whole source with *Locate…* does what closed it come along ([ADR-0141](../../../09_architecture_decisions/0141-one-read-point.md)).

## Risks and technical debt

- Nothing forces a new way to a model to ask. Known gaps are in [chapter 11](../../README.md#11-risks-and-technical-debt), row 5.
- The block has no single folder and no single entry. Plugins build rights with the shared function and pick the reader's flag themselves, beside `ReadPoint`.
- The rules live in three places: `shared/vault-tools/`, `packages/workspace/` and `electron/access/`. The shared code imports files of the package directly.
- `shared/vault-tools/scope.ts` (about 400 lines) and `shared/vault-tools/access.ts` (about 330) are over the limit of 300 lines.
- In code the Private state is still called `local` and the key `pia:` ([chapter 11](../../README.md#11-risks-and-technical-debt), row 7).
