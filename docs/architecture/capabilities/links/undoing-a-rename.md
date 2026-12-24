# Undoing a rename

You moved a note and it was a mistake. What comes back when you take the move back? And what is left behind when a rename fails half way?

## The idea

Drey keeps no diary of a rename that it could play backwards. Taking a rename back is simply **a rename in the other direction**. You move `design/Winter mode.md` into `done/`, and Drey shows a short message with *Undo*. When you click it, Drey moves the note from `done/` to `design/`, with all that belongs to a move: the links are checked, those that would break are rewritten, and `winter.png` travels back.

This is simple and safe. Between the move and the undo you may have written in the note, and other notes may have new links to it. Playing back old texts would lose that. A second rename works with the texts as they are now.

The price is that the result need not be the same letter for letter. All links lead to the right files again, but some may be written differently than before.

## The flow

```mermaid
sequenceDiagram
    actor Y as You
    participant F as FileOperationsService
    participant U as LinkUpdateService
    participant R as LinkRewriter
    Y->>F: drag Winter mode.md into done/
    F->>U: rename design/… to done/…
    U->>R: preview, apply
    F->>Y: "Moved to done", with Undo
    Y->>F: Undo
    F->>U: rename done/… to design/…
    U->>R: preview, apply
    Note over F: no second Undo is offered
```

*The way back is the way there with the names exchanged.*

*Undo* is offered after a move, not after a new name. To take back a new name, you rename the file again. The effect is the same.

The way back follows your setting. With *Ask before updating links* you are asked again if links would change.

### What comes back, and what does not

| After the way back | |
|---|---|
| Links to the note, and links in it | Lead to the same files as before. |
| Attachments that travelled | Travel back, unless another note has begun to use them or their old place is taken. |
| Comments, File history, marks of a folder | Come back with the file. |
| The exact text of a link | Not always. A name that had to become a path may stay a path. A wiki link that became a Markdown link stays one. |
| Links that you left broken with *Rename only* | Work again, because the old name exists again. |
| Copies of shared attachments in another vault | Stay there. |

After a move to another vault no link had been rewritten, so with the way back the old links simply work again.

If you want the exact text of a note back, open its File history. Every note that a rename rewrites keeps the text from before as a version, as long as the File history is switched on in the settings. Chat notes and notes over 2 MB are never kept, and attachments have no versions.

### When a rename or move fails

The file itself is then at the old place, except in the rare cases below. How this is achieved depends on the way.

**Inside a vault** the operating system renames the file or folder in one step. If the target exists or the file is in use, nothing has happened, and no link has been touched.

**To another vault** the file has to be copied and then removed, because the two may lie on different drives. This can fail in the middle, when the disk is full.

```mermaid
flowchart TB
    A["Set the source aside<br/>under a hidden name"] --> B["Copy into the other vault"]
    B -->|"works"| C["Remove the source"]
    B -->|"fails"| D["Remove only<br/>what this copy made"]
    D --> E["Give the source<br/>its name back"]
    classDef bad fill:#ffe2b8,stroke:#b86e00,color:#222
    class D,E bad
```

*While the copy runs, no program finds the source under its usual name.*

`VaultManager` leads these steps. `whileStaged` gives the source its hidden name and takes it back, and `putInFolder` with `copyWhole` makes the copy and cleans up after it.

The hidden name also tells Drey early whether a program still has the file open. In that case the renaming fails, and nothing has been copied yet.

The cleaning up is careful. It removes the files that this copy wrote, one by one, and then folders only if they are empty. If another program has saved a file into the new folder in the meantime, that file stays, and its folder with it. If the copy met a file that was already there under one of its names, it removes nothing at all, because it can no longer tell which files are its own.

In rare cases the source stays under its hidden name. This happens when Drey ends during the copy, or when the source cannot get its name back. The file is then still in its old folder, as `.Winter mode.md.moving-` and eight more characters. A new name that differs only in capital letters has a similar step in between, and the file can be left as `Winter mode.md.case-rename-` and eight characters.

The next listing of the vault repairs this. `VaultManager` finds such an entry, reads its old name from the hidden one (`originOfStaged`), gives it its old name back, with the marks of a folder, and Drey tells you. After a move to another vault, look there too: a copy may already be in place. If another file has the old name by now, the entry stays as it is, and Drey says where. A move that is still running is not touched.

If only the last step fails, the removal, the file is at its new place and the original has its old name again. There are two of them, and you see an error that says so. Links and attachments are not touched.

What happens when the *links* after a successful rename cannot all be written is described in [Renaming and moving](renaming-and-moving.md#when-something-cannot-be-done). The file then keeps its new name. Drey does not take the rename back because one of forty notes could not be written.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| Undo goes through the same way as the move. | A second way would forget something: links, tabs, comments or attachments. | No test |
| A failed copy removes only what it made itself. | A folder that is removed as a whole takes the files of others along. | `electron/vault-manager.spec.ts`, `packages/tickets-engine/src/service/vault-mcp/node-vault-disk.spec.ts` |
| The hidden names are made and recognised in one place (`staged-moves.ts`), and a running move is entered there. | An entry under a name that nobody recognises is out of sight for good. A listing in the middle of a move would take the source back. | `electron/vault-manager.spec.ts` |
| Every note that is rewritten keeps its earlier text. | It is the only way to the exact text. | `electron/vault-manager.spec.ts` for the version on a write; no test for the whole rename. It does not hold when the File history is off |

## Where a change goes

- **Undo after a new name.** `FileOperationsService.rename` would show the message that `move` shows today.
- **Bring back the exact texts.** This needs a record of all notes a rename wrote, with their versions. It also needs an answer for notes that were edited since. Nothing of this exists.

## Architecture decisions

- [Links stay whole on a rename](../../../09_architecture_decisions/0059-link-integrity-on-rename.md)
- [Conflicts and history](../../../09_architecture_decisions/0060-save-conflicts-and-local-note-history.md)
