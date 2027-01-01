# How Drey starts and ends

You double-click a note in the Explorer. A small picture with a bar appears, then the window with all your tabs. What has happened by then, and what is still going on behind it? In the evening you close Drey. What must be finished before it goes, and what if something hangs?

This page tells the start and the end of the whole program: who waits for whom. What single parts do there is on their own pages. [What survives a restart](../capabilities/saving/restart.md) tells how your tabs come back, and [The life of a plugin](../building-blocks/plugin-host/the-life-of-a-plugin.md) how a plugin starts and ends.

## The idea

**Show quickly, complete later.** The window waits only for what it needs to draw itself: the settings, the plugins with their panels, and your tabs. It does not wait for the lists of tags, tasks and links, because for these all notes have to be read.

**Side by side instead of one after another.** While the main process starts the plugins, the window already loads its page. So that neither sees the other half finished, requests wait until their other half is ready.

**At the end the window has the last word.** Your unsaved text is there and nowhere else. So nothing closes before the window has said that everything is safe. Only after that does nobody wait for anybody any more.

**Everything that must not be lost is written before, not at the end.** The end can fail to come: the power goes, a program hangs, you kill it. So Drey writes when something changes, and the end only makes up for the last seconds.

## The start

```mermaid
sequenceDiagram
    actor Y as You
    participant M as Main process
    participant P as Plugins
    participant W as Window
    participant N as Notes
    Y->>M: start
    M->>M: am I the only one?
    M->>Y: start picture
    M->>M: build the services
    par
        M->>P: activate the main parts
    and
        M->>W: load the page, still hidden
    end
    W->>P: which are there? (waits for the main parts)
    W->>P: activate the window parts
    W->>W: build the screen
    par
        W->>N: refresh: read all notes
    and
        W->>W: bring the tabs back
        W->>M: ready
        M->>Y: window instead of start picture
    end
    M->>M: MCP server, watcher, hotkey
    N-->>W: the lists are complete
    M->>M: after 10 seconds: is there an update?
```

*MCP server, watcher and hotkey follow as soon as the main parts of the plugins are active. This can be before or after the window is shown. [Updating Drey](../capabilities/updating.md) tells what the look for an update does.*

**1. Is Drey already running?** The first Drey takes a lock of the operating system. A second one hands its files to the first and ends itself. Several at once are possible only with a switch for developers.

**2. The services.** `buildAppServices` builds everything that has no window: settings, vaults, history, models, tools, and the plugin host. This order is fixed in two places. The history comes before `VaultManager`, because each write needs it. And the plugin host comes after the vault tools, which it hands on. Nothing runs by itself yet, with one exception: old versions are cleared from the history in the background ([versions](../capabilities/saving/versions.md)).

**3. The order of the two halves.** First `main.ts` registers all handlers for requests from the window, then it starts the plugins, and only then does it create the window. So no request arrives before somebody can answer it. A request about plugins waits until all main parts are active (`activationDone`). A plugin that takes longer than 30 seconds is set aside, in the window as well.

**4. The window builds itself up.** `PluginHostService` loads the window parts. Only then does Angular draw the first screen. The root component `App` opens its ears for the main process, among them those of `ExitConfirmService`. From now on Drey asks before it closes.

**5. The tabs come back**, as soon as the settings and the list of vaults are known ([Starting the window](../building-blocks/shell/README.md#starting-the-window)). After that come the files you have double-clicked, so that they stand in front. If there is nothing, today's note opens, if you want that.

**6. The window is shown.** `reportStartupReady` tells the main process. It shows the window and closes the start picture. Now come the messages about what went wrong at the start: damaged settings, a key that can no longer be read. Before, nobody would have seen them.

### Who must be ready before whom

| This | needs before it | because |
|---|---|---|
| Any write to a note | the locks and the history | the old text must be kept |
| The window | the handlers for its requests | a request would find nobody |
| The window parts of the plugins | all main parts | they ask them at once |
| The first screen | the window parts | the layout names their panels and kinds of tabs |
| The tabs | the settings and the list of vaults | nobody would know where the files are |
| The first round over the notes | the main parts | their indexes would miss it |
| Messages to you | the window | a message behind the start picture is not seen |

### What is built at the start

| What | When it is complete | When it is thrown away |
|---|---|---|
| Lists of tags, tasks and links, in memory | after the first round over all notes, in the background. Until then a list says that it is being built, or is incomplete | at the end, and for a workspace when you leave it. [How they are built and kept up to date](../capabilities/search.md#the-indexes-in-memory) |
| The list of files in the panel | with the first refresh | at the end |
| The dictionaries for spelling | when a note first needs them | at the end |
| Drawn diagrams, a folder on disk | is not built at the start. A picture is added when it is drawn, under a key made of its source text | the oldest go when there are too many (`PlantUmlDiskStore`) |

Drey keeps no index of your notes on disk. So none can be out of date after a crash. (Only the history has one, of its own [versions](../capabilities/saving/versions.md).) The price is that all notes are read at every start ([Large vaults](large-vaults.md)).

### What does not belong to Drey's start

**Drey Service** is a program of its own. When a plugin asks for it, today Crew or the Terminal, `DreyService` waits until all plugins are active and then looks for a running service or starts one. Nobody waits for that ([How Drey and the service find each other](../building-blocks/drey-service/starting-and-finding.md)). **External tool servers** are started in the background when the settings name some.

## The end

```mermaid
sequenceDiagram
    actor Y as You
    participant M as MainWindowHost
    participant X as ExitConfirmService
    participant S as SessionService
    participant P as Plugins
    participant D as DreyService
    Y->>M: close
    M->>M: hold it back
    M->>X: may I? (without a time limit)
    X->>X: tabs that save by themselves: write (5 seconds)
    opt something is not written yet
        opt a file, a comment or a tab that saves by itself
            X->>Y: save, exit without saving, cancel?
        end
        X->>S: store unsaved text
    end
    X-->>M: yes
    M->>P: may I? one after another
    P-->>M: yes
    M->>D: does work end with Drey Service?
    opt background mode is off, and agents are at work
        M->>Y: stop them, keep them running, cancel?
    end
    M->>M: close the window
    S->>S: store which tabs are open
    M->>M: end command-line models that still answer
    M-)M: MCP server, tool servers, watcher
    M->>P: onWillQuit
    M->>D: let go of the service
    M->>P: deactivate of all at once
    P-->>M: done (2 seconds at most)
    M-)M: update, if one is ready
```

*Every way of closing goes through here: the cross, Alt+F4, the taskbar, a restart, an update. A cancel at any point leaves Drey open, and forgets the restart or the update you asked for. Drafts, chats and tabs without a name are kept without a question. Only [the end of Windows itself](#windows-signs-out-or-shuts-down) goes another way.*

**Only a window that can answer is asked.** While it loads anew, for example after a switch of the workspace, or after it has crashed, there is nobody to ask. Then Drey closes at once, even if the question was already on the screen. The text of the old window is in the session copies.

### What must be written before the end

| What | Who writes it | When, if everything goes well | After a crash |
|---|---|---|---|
| Unsaved text | `SessionService` | about a second after you type, at the latest every three seconds, and at the end | a few seconds are missing |
| Which tabs are open, and where | `SessionService` | with each change, and when the window closes | as after the last change |
| A diagram or another tab that saves by itself | the tab itself (`flush`) | shortly after each change, and at the end | the last change is missing |
| Comments | with the change; what could not be written waits in the `CommentOutbox` | the next start writes it, and you are asked before the end | the next start writes it |
| Settings | with the change | | as after the last change |
| A half finished message to a model | the draft of the conversation | while you type | [see there](../capabilities/conversations/drafts.md) |

### What is cut off

- **An answer of a model that is still being written.** Drey does not ask about it. It ends with the program. A model that runs as a program of its own, such as Claude Code, would work on unseen, so Drey ends it and everything it started (`endRunningClis`). It does not stop the turn as *Stop* does, because that would take your question out of the chat note. What of it is in the chat note is described in [Conversations](../capabilities/conversations.md#what-survives-what).
- **A round over the notes.** It wrote nothing, so nothing is missing.
- **What a plugin does after its first wait in `onWillQuit`.**
- **Agents of Crew are not cut off without a question.** They work in Drey Service. If they would end with Drey, Drey asks you, as the last question before the window closes. After that Drey Service decides for itself when it leaves ([How the service leaves](../building-blocks/drey-service/leaving-and-handing-over.md)).

### Windows signs out or shuts down

Here nobody asks you anything. Windows asks each program first whether it agrees, and then ends them. Drey always agrees. It gets no close of the window, and `will-quit` does not run.

So Drey uses the moment in between (`watchSessionEnd`). At the first message the window stores its unsaved text at once and does not wait for the pause in your typing. At the second, `SessionBackupStore` writes what has arrived but is not on disk yet. A note that is being saved at this moment is either the old one or the new one, never half of it, and its text is in the session copy.

Drey does not hold Windows up. For the last second of typing you would get the page that says a program prevents the shutdown.

## When something hangs

| What hangs | What happens |
|---|---|
| The window loads but does not report ready | 15 seconds after the page has loaded, the window is shown as it is |
| Not even the page loads, or it loads very late | the same 30 seconds after the start, whichever comes first |
| The window crashes during the start | the start picture goes at once. The log says why |
| A plugin does not finish its start | the window stays empty for 30 seconds and can be closed at once, because there is nothing to ask yet. Then the plugin is set aside, and the rest goes on |
| A step of the start throws | a message from the operating system, and the log |
| A plugin throws at the start | it is set aside. The rest goes on |
| A vault is on a drive that is missing | the window opens. The vault says that it cannot be read. Unsaved text from there waits for the next start |
| At the end: a tab that saves by itself | after 5 seconds it counts as not saved, and you are asked |
| At the end: the window loads anew or has crashed | Drey closes at once |
| At the end: the window is there but no longer answers | Drey stays open, without a time limit. You have to kill it. The unsaved text is in the session copies |
| At the end: a plugin does not answer | the same, there is no time limit |
| At the end: Drey Service is still being connected, or does not say how much work it has | after 5 seconds for each of the two Drey closes without the question |
| At the end: the agents you want to stop do not end | after 60 seconds Drey closes. The service ends them when it leaves |
| After the window has closed: a plugin does not end | after two seconds Drey goes on without it (`QuitWait`). The system ends what is left |

*Why no time limit before the window closes?* A limit would decide for you. It would run out while you are reading the question. So a write that never ends, on a drive that is gone, is shown to you after about ten seconds, and you decide ([The exit](../capabilities/saving/restart.md#the-exit)).

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Nothing long before the window is shown.** | You wait for it at each start. | *nothing*. The log has the times of each step (`startupMark`) |
| **A new request that shows something of a plugin waits for `activationDone`.** | The window can ask before the plugin is there. | *nothing* |
| **Do not save anything in `will-quit`.** | Only the plugins are waited for there, and two seconds at most. | *nothing* |
| **Every way of closing goes through the close of the window.** | Another way would lose unsaved text. | `main-window.spec.ts` |
| **What shall happen after the end, such as a restart, goes through `MainWindowHost.quitThen`.** | It must be forgotten when you cancel. | `main-window.spec.ts`, `update-service.spec.ts`, `app-handlers.spec.ts` |
| **A turn is not stopped at the end, only its program.** | A stopped turn takes your question out of the chat note. | `cli-base.process.spec.ts` |
| **Nothing in the end of Windows waits for an answer.** | Electron ends Drey right after the second message. | `session-end.spec.ts` |
| **The start picture always goes away.** | A window that never becomes ready would hide Drey. | *nothing* |

## Where a change goes

**A new service** is built in `buildAppServices`. If it runs by itself, it is started in `main.ts`, after the plugins, and stopped in `will-quit`.

**Something to do after the start** goes behind `reportStartupReady` in the window or behind the activation in `main.ts`.

**Something to save before the end:** in the window in `ExitConfirmService`, in a plugin in `flush` or in a guard.

## What is not good yet

- **A window that hangs can only be killed.** Drey does not offer to close it, as other Windows programs do.
- **A real sign-out was not tried.** `⚠ open` The way described above was measured with Windows' two messages sent to a small Electron program, not with Drey and not with a real sign-out. How much time lies between the two messages then is not known. Recommendation: type into a note, sign out at once, and look whether the text is back.
- **There is no target for the time of a start** ([Large vaults](large-vaults.md#deviations-and-debts)).

## Architecture decisions

- [The window comes first](../../09_architecture_decisions/0061-window-first-startup.md)
- [The session](../../09_architecture_decisions/0043-session-history.md)
- [Plugins at run time](../../09_architecture_decisions/0044-runtime-plugin-system.md)
