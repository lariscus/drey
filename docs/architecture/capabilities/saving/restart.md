# What survives a restart

You have typed for ten minutes without saving. Then the power goes off, or you close Drey, or you switch to another workspace. What is still there afterwards, and where was it in the meantime?

## The idea

Text that you have not saved exists only in a tab. A tab lives in the memory of the window. So Drey copies it aside while you type. It does not copy it into the note, because you have not decided to save, but into a file of its own: the **session copy**.

Your last sentence in `Winter mode.md` is in the session copy about a second after you stop typing. If you type without a pause, a copy is made every three seconds. **After a crash you therefore lose about three seconds at most.** At the next start the tab is there again, dirty as it was, and the note is unchanged.

The note may have changed while Drey was closed. The copy therefore remembers not only your text but also the file's text and time from which you started. Drey compares at the start. If the file is different now, the tab comes back with the mark **Changed on disk**, and saving it leads to the usual question.

The second idea is about leaving. **Closing the window, quitting and switching the workspace all wait until the unsaved text is safe.** If the copy cannot be written, Drey stays open and says so.

| What | After a crash | After a normal exit |
|---|---|---|
| Unsaved text of a note, also outside the vaults | back, without the last three seconds or so | back, even if you chose *Exit without saving* |
| An untitled tab | back | back as a draft file, or still untitled if you chose *Exit without saving* or no vault is active |
| A half-written field of a plugin, if the plugin hands it to Drey (`drafts`) | back, without the last three seconds or so | back, nothing is asked |
| Open tabs, each in the mode it was shown in (live, view or source), panes and widths | back | back |
| A clean tab of a file outside the vaults | not back, except for tickets | not back, except for tickets |
| Cursor, scroll position, undo steps | gone | gone |

*Exit without saving* means: do not write it into the file. It does not mean: throw it away. To get rid of a text, close its tab with *Don't save*.

Tickets come back although they lie outside the vaults, because Crew remembers the folder in which they lay last. So their tabs open at once, before Crew is connected. If nobody claims such a file any more, for example because you have switched Crew off, its unsaved text still comes back.

### Drafts

An untitled tab has no place. If you quit, Drey must put it somewhere without asking you for one. This happens when you choose *Save all*, and also without a question when no other file is unsaved. The tab becomes a **draft**, a file `unnamed-1.md` in the hidden folder `.drafts/` of the active vault. A draft is an ordinary file, but it saves itself, has no versions, and is missing in the Files panel and in the search. You give it its place with *Save as…*, and the draft disappears.

If you close the tab of a draft, the file stays in `.drafts/`. Nothing in Drey lists it, and nothing cleans it up.

## Who takes part

```mermaid
flowchart TB
    subgraph W["The window"]
        WS["WorkspaceService<br/>asks before a switch"] --> SE["SessionService<br/>stores and restores"]
        ED["EditorService<br/>the tabs"] --> SE
        EX["ExitConfirmService<br/>asks before closing"] --> SE
        SE --> LS[("localStorage<br/>which tabs, which copies")]
    end
    subgraph M["The main process"]
        MW["MainWindowHost<br/>holds the closing back"] --> EB["ExitBridge<br/>waits for the answer"]
        SW["watchSessionEnd<br/>Windows signs out"] --> BS["SessionBackupStore"] --> BF[("session-backups/<br/>the texts")]
    end
    EX <-->|"may I close?"| EB
    SE -->|"texts"| BS
    SW -->|"store now"| EX
```

*The list of tabs lies in the window's storage. The texts lie in files, because they may be large.*

| Component | Decides | Does not decide |
|---|---|---|
| `SessionService` | what is stored and when, and how each tab comes back | whether you want to save |
| `SessionBackupStore` | how a copy is written and removed | which copies are still needed |
| `keptOver` | whether a restored text still fits the file on disk, or whether saving it must ask first | what you do about it |
| `ExitConfirmService` | whether you are asked at the exit, and what the answer does | |
| `ExitBridge` | whether the window can answer, and that its answer is then waited for without a time limit | what the answer is |
| `watchSessionEnd` | that everything is stored at once when Windows signs out or shuts down | whether Windows goes on |
| `WorkspaceService` | whether the switch takes place | |
| `UnsavedTabsService` | how long a tab that saves by itself, such as a diagram, may take for its last write | how it writes |
| `LeaveGuardService` | that plugins are asked before a switch | what they ask |

## While you type

Every change of the tabs starts two clocks in `SessionService`: 0.4 seconds for the list of tabs, 0.7 seconds for the texts. New typing sets them back, but at three seconds they run in any case (`DebouncedTask`). When the window is hidden, both run at once.

The order of the two writes matters. The list with the ids of the copies is written first, and then the copies. A crash between the two leaves an id without a copy, which does no harm: the tab opens without the text that was never copied. The other way round, a file would lie there that no list knows, and nobody would ever find the text. For the same reason Drey has the list written to disk with the first text of each copy. By itself Chromium keeps it in memory for some seconds.

A copy consists of two files with the same id. The first has the text. The second has the state of the note it was typed over. Each is written atomically, and the writes wait in a queue.

**When a copy goes.** You save, you close the tab with *Don't save*, or you choose *Don't save* when you remove the open workspace. The id is first entered in a list of released copies (`ReleasedBackups`) and then the files are removed. If Drey ends in between, the next start finishes it. No other copy is ever removed. Drey does not tidy up copies that look unused, because they could belong to the session of another workspace. A copy that the list of another workspace names is not removed either.

**Each copy belongs to one list.** The first workspace on a device takes the open tabs of the plain vaults over, and their list goes. If a list of a workspace and the plain one still name the same copy, it is the workspace's. If two workspaces name it, the text comes back in both, and the one you open gives it a copy of its own.

## The start

```mermaid
sequenceDiagram
    participant A as App
    participant S as SessionService
    participant B as SessionBackupStore
    participant V as VaultManager
    participant E as EditorService
    A->>S: restore, once the folders and settings are known, also when the main folder is missing
    S->>S: which workspace? read its list of tabs
    par for all tabs at once
        S->>B: the copy
        S->>V: the file
    end
    S->>S: keptOver: compare the file with the state it was typed over
    S->>E: open the tabs in their order
    S->>S: from now on store changes again
    A->>E: open the files the system handed over
    A->>E: nothing open? then the daily note, if you want that
```

*Nothing is stored before everything is back. Otherwise the empty window would overwrite the session.*

Sometimes Drey cannot give a tab back at this start, for example because its folder lies on a drive that is not plugged in today. The tab is then **parked**: it does not open, but its entry stays in the list of tabs, its place stays in the layout, and the copy of its unsaved text stays on disk. Drey tries again at every start, and at once when it reads the folders anew and finds that one is back. Everything else works as always meanwhile, also while the main folder of the workspace is the missing one: the tabs of the other folders open, and what you type gets its copy and is stored beside the parked tabs.

A folder can be back by name and still not give its files, because the network drive is slow to answer or another drive has its letter now. So Drey reads the parked tabs first and opens them only then. While it reads, you can type, switch and close as always. A tab whose file cannot be read goes on waiting, and Drey tries again when it next reads the folders. "File not found" counts as deleted only when the same folder gave at least one other file. Then the tab of the deleted note leaves the list, unless it has unsaved text. Until then it waits unseen. If you have opened such a note by hand meanwhile, your tab stays as it is, and an unsaved text from before opens beside it.

A tab whose folder no longer belongs to the workspace is dropped, unless it has unsaved text. While a folder is missing, no tab is dropped for that reason, because the list of the workspace's folders may lie in the missing one. For the same reason Drey never creates a missing folder anew: an empty one would look as if it were back.

**The list of tabs itself can be damaged**, for example by a crash while it was written, or come from another version of Drey. Then `readStoredSession` takes from it what it can: every tab that can be read, and every unsaved text the list names. A text without a readable tab comes back as an untitled tab. If the list is so broken that it may have named more, the copies that no other stored list names come back as well. Drey keeps the damaged list under another key and tells you. And one tab that fails does not end the start: the others open, and its text is parked.

Each tab with unsaved text falls into one of these cases:

| The file now | The tab |
|---|---|
| as it was | your text, dirty |
| only its time is different | your text, dirty, no question later |
| it has another text | your text, marked **Changed on disk**. Saving asks |
| it already has your text | clean |
| gone, or not readable | your text in an unsaved tab, with a message. Saving creates the file again, or asks if it is there after all. A file outside the vaults is not created again, there you need *Save as…* |
| no longer UTF-8 | your text, but Drey refuses to save it into this file. *Save as…* works |
| its vault is missing | no tab, it is parked with its text |
| any, but the copy is there and cannot be read now | no tab, the text is parked |

If the tab already holds another text, because you typed into it while the session was coming back, your old text opens in an untitled tab beside it.

A file outside your vaults may only be read if the main process allows it. It accepts the path from the copy that it wrote itself, never a path that the window merely claims.

## The exit

```mermaid
sequenceDiagram
    participant Y as You
    participant M as MainWindowHost
    participant X as ExitConfirmService
    participant S as SessionService
    Y->>M: close the window
    M->>M: hold the closing back
    M->>X: may I? (through ExitBridge)
    alt a file with a place of its own is unsaved
        X->>Y: Save all, Exit without saving, Cancel
        Y-->>X: Save all
        X->>X: save, untitled tabs become drafts
    end
    X->>S: flushNow: store list and texts
    alt the texts could not be stored
        X-->>M: cancel, with a message to you
    else
        X-->>M: close
        M->>M: ask the plugins, then close
    end
```

*The window asks, saves and stores. Only then does the main process close it.*

**1. The question.** `ExitConfirmService` looks at the dirty tabs. If only untitled tabs, drafts and chat notes are among them, it saves them without a question. You are asked only about files with a place of their own. Before that, each kind of tab that saves by itself, such as a diagram, writes what is still waiting (`UnsavedTabsService`). There is no copy of such a change. So if one cannot be written within five seconds, the question counts it, and says that leaving without saving loses it.

**2. *Save all*** saves without the on-save steps of the plugins, so that no slow plugin holds up the exit. If a save fails or you cancel a conflict, Drey stays open. An untitled tab with nothing but blanks does not count. Without an active vault an untitled tab cannot become a draft. It stays in the session copy and comes back from there.

**A write that takes long.** A network drive that is gone may never answer a write. While a save or a change across notes (`UnsavedTabsService.hold`) runs, the exit waits. After about ten seconds `WriteWaits` names what is being written and offers *Quit anyway*. Nothing goes on by itself: without an answer Drey waits, and the question closes when the write ends after all. A switch of the workspace asks in the same way. The text of the tabs is in the session copies.

**3. Every way out stores the session.** If there was unsaved text, `flushNow` stores the list and the copies without waiting for the clocks. If everything was saved already, only the list of tabs is stored, while the window closes (`beforeunload`). If a copy cannot be written, for example because the disk is full, Drey stays open.

**4. The plugins are asked**, for example about a coding agent that is still running. Each of them can still keep Drey open. Then the window closes. The watcher is stopped and the plugins are shut down. Drey does not wait for this last step, so nothing may be saved there ([how a plugin ends](../../building-blocks/plugin-host/README.md#drey-quits)).

If the window has not finished starting, loads anew or has crashed, nobody can answer. `ExitBridge` then lets it close at once, also when the question was already asked, and the stored session stays as it was.

**When Windows signs out or shuts down** nobody is asked. The window stores its texts at once, and Drey ends ([Windows signs out or shuts down](../../concepts/start-and-end.md#windows-signs-out-or-shuts-down)).

## Switching the workspace

Each workspace has a session of its own. A switch loads the window anew, so the unsaved text must be safe before that.

1. `WorkspaceService.switchTo` asks the plugins first (`LeaveGuardService`), because the new load of the window ends what they hold in it. The terminal asks you if a program is still running. The first *no* ends the switch, before you are asked anything else. Then the tabs that save by themselves write what is waiting. If one cannot, the switch does not take place.
2. If there is unsaved text, you are asked *Save*, *Don't save* or *Cancel*. If you chose *Save* and something is still unsaved afterwards, the switch does not take place.
3. `SessionService.leave` makes the editors take no more typing (`InputHold`), so that no letter falls between the last copy and the reload. It then stores the session under the key of the workspace you are leaving.
4. If that fails, you stay where you are, with a message, and you can type again.
5. The window loads anew with the session of the other workspace.

*Don't save* keeps your text in the session of the old workspace. It is there when you return.

**Removing the open workspace is different.** It is no longer in the list, so nobody would find a text that is kept for it. *Don't save* there means what it means when you close a tab: once the workspace is off the list, the tabs with unsaved text close and their copies are removed (`dropUnsaved`). If the workspace cannot be removed, your text is still in its tab. Parked tabs can hold unsaved text too, and nothing can save it while their folder is missing. Drey says so and asks whether to remove the workspace without it. The other tabs stay in the session, for the day you add the folder again. A workspace that is not open can keep unsaved text too. Drey asks before it removes it: *Open it* switches to it, so that you can save, and *Don't save* removes the copies.

## Deleting a note with unsaved changes

The question before a delete in the Files panel names the notes that have unsaved changes. The recycle bin gets the last saved text. The unsaved text is kept as a [version](versions.md), if the note is of a kind that has versions. The delete waits for running saves, because a save after the delete would create the note again. If the delete fails, the tab stays.

## What is written where

`<id>` is a random name for a copy. The workspace is part of the key when one is open.

| Where | What | Read by |
|---|---|---|
| `localStorage`, `drey.session:<workspace>` or `drey.session` | tabs, panes, and which copy belongs to which tab | the next start |
| `localStorage`, `drey.session…unread-<time>` | a damaged list of tabs, as it was | nobody. While it is there, the copies it names are not taken for lost ones |
| `localStorage`, `drey.session.released` | copies that may be removed | the next start |
| `session-backups/<id>.txt` in the user data folder | the unsaved text | the next start |
| `session-backups/<id>.base.json` | time and text of the file it was typed over; the path, for a file outside the vaults | the next start, and the main process before it opens such a path |
| `session-backups/`, one file with a fixed name | what plugins keep of typed and unsaved text, such as a half-written field (`PluginDraftsService`) | the plugin that kept it, when it draws the field again |
| `<vault>/.drafts/unnamed-N.md` | a draft | you, through its tab |

The message you have typed into a chat but not sent is not part of all this. [Conversations](../conversations.md) and [Private folders](../private-folders.md) say when it is kept.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **A restored tab remembers the state of the file you typed over**, and not the state the file has today. | Otherwise the first save would silently erase what came in while Drey was closed. | `session-backups.spec.ts` |
| **A text that cannot be given back now is parked, never dropped.** | The drive may be there again tomorrow. | `session-backups.spec.ts` |
| **A session stored while a folder is missing keeps every tab of that folder, in its place.** | It takes the place of the list from before. | `session-missing-folder.spec.ts`, `waiting-tabs.spec.ts` |
| **Tabs that wait are read before anything is held.** | A slow drive would lock the window. | `session-missing-folder.spec.ts` |
| **A missing folder is never created by a write.** | An empty one would pass for the real one, and its tabs would find no files. | `vault-manager.spec.ts`, `workspace-away.spec.ts` |
| **Of a damaged list, everything that can be read comes back, and the list is kept.** | It is the only thing that knows which copies are whose. | `session-backups.spec.ts` |
| ***Don't save* on removing the open workspace leaves no copy.** | Nothing would tell you that the text is still there. | `session.workspaces.spec.ts`, `workspace.service.spec.ts` |
| **Only a released copy is removed**, and none that another list names. | It can belong to another workspace. | `session-backups.spec.ts`, `session.workspaces.spec.ts` |
| **Store nothing before the session is back.** | An empty window would overwrite it. | `session-backups.spec.ts` |
| **Do not leave while a text is not stored**, or while a tab that saves by itself could not write. | It exists nowhere else. | `exit-confirm.service.spec.ts`, `workspace.service.spec.ts` |
| **The exit waits for a window that can answer, without a time limit.** | A limit would close the window while you read the question. | `exit-bridge.spec.ts` |
| **The exit never waits for a window that cannot answer.** | You could only kill Drey. | `exit-bridge.spec.ts`, `main-window.spec.ts` |
| **The list of tabs is on disk as soon as it names a new copy.** | A copy that no list names is never given back. | `session-handlers.spec.ts` |
| **The window may not name an outside path by itself.** | It could then read any file of your computer. | `session-handlers.spec.ts` |

## Where a change goes

**Something else about a tab shall survive**, such as the scroll position: add it to the stored tab in `session-snapshot.ts` and to both directions in `SessionService`. An older list without the field must still be read.

**Something else must be finished before the exit:** in the window, `ExitConfirmService`, before `flushNow`. A plugin has three places: `flush` of its kind of tab, `drafts` for text that the user has not saved, and a guard in its main part that can hold the exit back ([Drey quits](../../building-blocks/plugin-host/README.md#drey-quits)).

**A list of forgotten drafts or of texts from removed workspaces:** nothing of the kind exists. The files are where the table says. `SessionBackupStore.list` gives the ids of all copies, but not the workspace they belong to. That is only in the lists of tabs in `localStorage`.

## Architecture decisions

- [The session](../../../09_architecture_decisions/0043-session-history.md)
- [The workspace](../../../09_architecture_decisions/0116-the-workspace.md)
