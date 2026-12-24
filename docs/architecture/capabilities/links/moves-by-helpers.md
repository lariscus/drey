# Moves by the Assistant, Pia and workers

You ask the Assistant to tidy up a folder, and it moves ten notes. Do the links follow as if you had moved them yourself?

## The idea

Yes. Whoever moves a note inside Drey, the same `LinkRewriter` keeps the links whole, with the rules of [Renaming and moving](renaming-and-moving.md). What differs is what the helper *may* do. When you drag a note, you see the vault and answer for it. A model knows only part of it, and it may have been led astray by a text it read.

The danger is in the attachments. A model asks to move `Winter mode.md`, which it may do. But the note contains `![](../clients/contract.png)`, and `clients/` is closed to this model. If the picture travelled, the model would have moved a file that it is not even allowed to see. A link would have been enough to do it. So Drey asks a question about each attachment: *if the helper had asked to move this file alone, would it have been allowed, without a question to you?* Only then does the file move along with the note. In all other cases it stays where it is, and the link in the note is changed so that it still leads there.

| The attachment | What happens to it |
|---|---|
| could be moved by the helper without a question | moves along, if the [usual rules](renaming-and-moving.md#which-attachments-travel) say so too |
| lies in a folder that is closed to the helper, or would land in one | stays |
| could be moved only after a question to you | stays. You were asked about the note, not about this file |

There are three kinds of helpers:

- the **Assistant**, Drey's own chat, and other AI programs that use Drey's tools over MCP;
- **Pia**, the chat companion that comes with Crew. She proposes a rename on a card, and you confirm it;
- a **worker**, a coding agent that Crew starts. It works in Drey Service, a process beside the window.

## Who takes part

```mermaid
flowchart TB
    A["Assistant, MCP"] --> VM["vaultMove<br/>may this be moved?"]
    P["Pia's card,<br/>confirmed by you"] --> OM["moveForOwner"] --> VM
    W["Worker in<br/>Drey Service"] --> VM
    VM --> TT["travelTest<br/>may this attachment<br/>go along?"]
    VM -->|"in Drey"| LG["LinkGuardedVault<br/>does it land in the vault?"]
    VM -->|"in Drey Service"| DV["DiskToolVault"]
    LG --> LR["LinkRewriter"]
    DV --> LR
```

*All ways meet in one tool, `vault_move`, and end in one rewriter. Between them stand the checks.*

| Component | Decides | Does not decide |
|---|---|---|
| `vaultMove` (function, the tool `vault_move`), with `checkMove` | whether the move is allowed, and whether you are asked | which links change |
| `travelTest` (function) | whether an attachment may go along | which attachments belong to the note |
| `LinkGuardedVault` (class) | whether every file really lands inside the vault, also behind folder links | |
| `moveForOwner` (function) | that the chats about the note stay with it | |
| `DiskToolVault` (class) | how the files are reached in Drey Service, without the window | |

## The flow

```mermaid
sequenceDiagram
    participant M as Model
    participant V as vaultMove
    actor Y as You
    participant R as LinkRewriter
    participant T as Open tabs
    M->>V: move Winter mode.md to done/
    V->>V: both places open to this model?
    opt the write rule or a Private folder asks for it
        V->>Y: old and new path
        Y->>V: allow
    end
    V->>T: which notes have unsaved text?
    V->>R: apply, with the test for attachments
    R-->>V: what was written, what was left
    V->>T: follow, exchange links
    V-->>M: "Moved …, links updated in 3 notes"
```

*A move by the Assistant. The question names the two paths, not the links that will change.*

1. The tool checks both places. A closed folder is refused, and so is a folder that contains something closed to this model or something that cannot be read. Both get the same answer, so the model does not learn which of the two it is. If the model may read Private folders, a folder that contains one is moved only after a question that names it. A move works only inside one vault.
2. Whether you are asked follows the write rule of the conversation. A move out of a folder marked Private is always asked, and so is every move in a conversation that has read something Private.
3. The links are always rewritten. The setting *When a note is renamed or moved* is for your own renames. A model would not know what to do with broken links.
4. Tabs with unsaved text get their new links in the tab, as with your own rename. The tool runs in the main process, so it asks the window for these texts and hands the changes back (`OpenDocsBridge`).
5. The answer to the model counts the notes that were updated, without those that are closed to it. If a closed note could not be updated, the answer says how many files, but not which. If a closed note could not even be read, nothing is said about it: nobody knows whether it had a link to change, and the number would only tell that it exists.

**Pia's card** runs the same tool after your click. Crew's part of this is `NoteRenames`, which keeps the proposal and what became of it. `moveForOwner` then does one thing more: chats that belong to the note are bound to its new path (`rebindChatNote`). A rename in the Files panel does not do that, so a chat about the note stays with the old path there.

**A worker's move** runs in Drey Service, which does not know your tabs. It writes the files on the disk. `ChangeCollector` gathers what one call changed, and `PathAnnouncer` in Drey receives this and tells the window. A tab of the moved note follows, with unsaved text and all. But a note that you have open with unsaved changes, and whose links the worker rewrote, is now newer on the disk than in your tab. When you save, you get the usual [question about a conflict](../saving.md#conflicts). Nobody asks you about a worker's move. What it may move is settled by its rights beforehand, and a move that would need a question, such as one out of a Private folder, is refused. If Drey Service cannot keep the earlier text in the File history, it moves nothing.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| An attachment moves along only if the helper could have moved this file alone, without a question to you. | Otherwise a link in a note is enough to move any file. | `electron/mcp/move-attachments.spec.ts`, `packages/tickets-engine/src/service/vault-mcp/worker-access.spec.ts` |
| Every place is checked where it really is, not where its path says. | A folder link can lead out of the vault. | `electron/mcp/link-guarded-vault.spec.ts` for Drey, `packages/tickets-engine/src/service/vault-mcp/vault-links.spec.ts` for links into closed folders in Drey Service |
| A folder that holds something closed or unreadable is not moved. | The mark is on the path, and would be left behind. What cannot be read may be closed too. | `shared/vault-tools/move-closed.spec.ts`, `electron/mcp/move-attachments.spec.ts`, `packages/tickets-engine/src/service/vault-mcp/worker-access.spec.ts` |
| Closed notes are never named in an answer. | Their names can already say too much. | `shared/vault-tools/move-closed.spec.ts`, `electron/mcp/move-attachments.spec.ts` |
| Whoever moves a file reports the old and the new path. | An open tab would save the old file anew. | `electron/mcp/vault-tools.spec.ts` for the Assistant, `packages/tickets-engine/src/service/vault-mcp/vault-mcp-calls.spec.ts` and `plugins/tickets/main/engine/path-announcer.spec.ts` for a worker, `src/app/services/moved-tabs.spec.ts` for the tab that follows |

## Where a change goes

- **Another helper that moves notes** calls `vault_move`. It must not call `LinkRewriter` itself, or the checks are missing.
- **Another reason to leave an attachment behind** belongs in `travelTest`. Only your own moves in the Files panel do not go through it.
- **Chats should follow a rename in the Files panel.** Today only `moveForOwner` does this. The Files panel would need the same step after its rename.

## Architecture decisions

- [Links stay whole on a rename](../../../09_architecture_decisions/0059-link-integrity-on-rename.md)
- [One set of vault tools](../../../09_architecture_decisions/0071-unified-vault-toolset-and-agent-loop.md)
- [One read point](../../../09_architecture_decisions/0141-one-read-point.md)
