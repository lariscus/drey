# Large vaults

**Decision:** the window does not wait for the notes, the core reads all notes in one shared pass for the plugins that ask at the same time, and an index reads again only what has changed.

**Problem it solves:** tags, tasks and links stand in the text of the notes, and there is no database ([INV-SYS-01](../README.md#inv-sys-01-notes-are-plain-files-everything-derived-is-rebuildable)). Each feature that lists them has to look into every note. With several such plugins, separate passes would multiply the reading, and the start would take as long as all of them together.

## Who does what

| Building block | Its part |
|---|---|
| Main process, start sequence (`electron/main.ts`) | Loads the window and starts the plugins side by side: [the window comes first](../../09_architecture_decisions/0061-window-first-startup.md). |
| Vault layer | `NoteSweeper` runs the pass over the notes, called a **sweep**, and shows each note to every plugin that asked for it. `VaultChangeAnnouncer` combines many changes into one refresh. |
| Plugin with an index | Takes from each note what it needs. Its index is built on `SweptNoteIndex`, which remembers size and time of each note and skips those that are unchanged. |
| `GitIgnoredPaths` | Keeps what git ignores out of the pass and out of a model's search. In a code repository the installed packages alone can bring more `.md` files than the owner has notes. |
| Search | Loads the hits of the Search panel in pages (`pageBounds`). |
| Shell | Checks only the visible part of a very long note for spelling. |
| Vault toolset | `vaultSearch` and `vaultRead` limit how much a model can search or read in one call. |

## From the start to complete lists

```mermaid
sequenceDiagram
    participant M as Main process
    participant W as Window
    participant S as NoteSweeper
    participant P as SweptNoteIndex<br/>of each plugin
    M->>M: start the services of the core
    par
        M->>W: load the window, still hidden
    and
        M->>P: start the plugins, one after another
    end
    W->>S: first refresh, after the plugins have started
    par
        W-->>M: ready
        M->>W: show it
    and
        loop each note of a vault
            S->>P: this is its text
        end
    end
    P-->>W: something is new, ask again
```

*The window can be used while the lists fill. The whole start is on [How Drey starts and ends](start-and-end.md).*

- **The indexes live in memory only.** Each start reads the notes again, so a list can be empty or incomplete at first. [Search](../capabilities/search.md#the-indexes-in-memory) explains how an index is built and exchanged.
- **A refresh the owner starts** reads everything again, a normal one only what has changed.
- **A window that does not report ready** is shown anyway, 15 seconds after its page has loaded and at the latest after half a minute.

## Limits

| Where | Limit |
|---|---|
| Text search of a model | 2,000 notes of each vault, the first 512 KB of a note, 100 hits |
| Search in the Search panel | hits in pages of 100 |
| More than 200 files change at once, for example after a change of the git branch | the views refresh the whole vault instead of following each file |

A repository of the workspace is indexed like any other folder and at the same time. [ADR-0116](../../09_architecture_decisions/0116-the-workspace.md) had planned to read it only when somebody opens it. Drey does not do that: without what git ignores a repository holds about as many notes as any vault, and a search over the whole workspace would be incomplete until then.

## What a building block must do

- Read notes through the shared sweep, never with a loop of its own over all files.
- Return quickly when it is started, and do long work afterwards. The plugins start one after another, so a slow one delays all that follow. After 30 seconds it is set aside as failed.
- Return at once when it is told about a save. The answer to the save waits for every plugin.
- Load long lists in pages.
- Try it with a large vault: `scripts/perf/gen-vault.mjs` creates one.

## Rules

| Rule | Why | Held by |
|---|---|---|
| **One round reads each wanted note once.** | The reading would otherwise multiply with each plugin. | `note-sweeper.spec.ts` counts the reads |
| **In a normal refresh an index does not read an unchanged note again.** | A refresh would cost as much as the first round. | `swept-note-index.spec.ts` counts the reads |
| **A certain size of vault opens in a certain time.** | Slowness comes in small steps that nobody notices. | *Nothing holds this. No number has been set.* |

## Deviations and debts

- **There is no target.** No document says how large a vault may be, how long a start may take, or how much memory Drey may use. The scripts under `scripts/perf/` measure, but only when somebody runs them.
- **A slow plugin delays a save.** The file is on disk by then, but the window waits ([chapter 11](../README.md#11-risks-and-technical-debt), row 10).

## Architecture decisions

- [The window comes first](../../09_architecture_decisions/0061-window-first-startup.md)
- [The workspace, and that `.gitignore` is honoured](../../09_architecture_decisions/0116-the-workspace.md)
