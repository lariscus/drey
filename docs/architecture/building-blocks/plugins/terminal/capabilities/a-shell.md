# A shell from start to end

You press **New terminal**. What has to happen until you see a prompt, how does the output of a program reach the screen, and how does the shell end?

## The idea

Three processes work together, and each knows only what it needs. The **window** draws and passes on your keys. The **main process** decides what may run. The **PTY host** runs it. It is a process of Drey Service, so the shell goes on when Drey is gone.

The most interesting part is the output. Suppose you print a log file of a gigabyte by mistake. The shell delivers faster than any screen can draw. If all of it were sent on, it would pile up in the window until Drey stops responding. So the window confirms what it has processed. If too much is unconfirmed, the PTY host stops reading. The program then waits with its next line, just as it would in a slow terminal, and Drey stays quick. Ctrl+C works all the time.

## Who takes part

```mermaid
flowchart TB
    subgraph WIN["Window"]
        PS["PaneSession<br/>one pane"]
        X["Terminal view (core)"]
        SR["SessionRouter"]
    end
    subgraph MAIN["Main process"]
        TS["TerminalService<br/>and PtyHostClient"]
    end
    subgraph HOST["PTY host"]
        HC["HostCore<br/>with FlowControl"]
        OB["OutputBatcher"]
    end
    SH["Shell, through node-pty"]
    PS -->|"start, keys, size,<br/>processed"| TS
    TS --> HC --> SH
    SH -->|"output"| OB --> TS
    TS -->|"output"| SR --> X -->|"processed"| PS
```

*Keys go down on one way, output comes back on the other, and the confirmation "processed" goes the way of the keys.*

| Component | Decides | Does not decide |
|---|---|---|
| `PaneSession` | what one pane shows: a shell, its end, or why it did not start | |
| `SessionRouter` | which pane gets a piece of output | |
| `TerminalService` | whether the shell may start, and whether this window may use it | |
| `PtyHostClient` | whether the PTY host has to be started first | |
| `HostCore` | which PTY a message is for | whether it is allowed |
| `OutputBatcher` | when collected output is sent | |
| `FlowControl` | when the program must wait | |

## The start

```mermaid
sequenceDiagram
    participant P as PaneSession
    participant T as TerminalService
    participant C as PtyHostClient
    participant H as HostCore
    P->>P: build the view, measure columns and rows
    P->>T: spawn(profile, folder, size)
    T->>T: do I know this profile?
    T->>T: does the folder really lie in a vault or at home?
    alt no
        T-->>P: refused, with the reason
        P->>P: say why, offer Restart
    else yes
        T->>T: note the session and its window
        T->>C: program, arguments, variables
        C->>C: start the PTY host if there is none
        C->>H: spawn
        H-->>C: process id
        C-->>P: session id
    end
```

*The first terminal starts the PTY host, and Drey Service before it if that does not run. Without a terminal there is none.*

**1. The pane is built first**, because the shell wants to know its size from the beginning. The part of the core that draws terminals (`createXtermTerminal`) is loaded with the first one.

**2. The program.** The window sends the name of the profile. `TerminalService` looks it up in the catalog.

**3. The folder** (`resolveStartFolder`). Links are followed to their real place. This place must lie in a folder of the open workspace or in your home folder. A saved tab may point to a folder that is gone or no longer in the workspace. Then the pane tries the usual start folder, once, before it shows a refusal. A folder you picked with *Open in terminal* goes before the fixed folder of a profile, and no other one takes its place.

**4. The variables** (`shellEnvironment`). The shell gets your environment without the variables that belong to Drey. A Drey that you start from the terminal would otherwise take itself for a part of the running one. The variable with which Drey keeps Windows from starting a program out of an opened folder goes too: in your shell `gradlew` is found in the current folder as usual.

**5. The PTY host** is started by Drey Service, if it does not run yet: `ServiceTerminals` asks for it and connects to it. If the service cannot give one within 20 seconds, `UtilityHostLauncher` starts a host of Drey's own. The host starts the shell and answers with its process id. The first output can be faster than this answer. `SessionRouter` keeps it until the pane knows its session.

**If it fails**, the pane says why in one sentence: the shell was not found, the folder is not there or not allowed, the module for terminals did not load, the PTY host stopped, or the plugin was switched on and Drey has not been started again since. **Restart** tries again.

## The output

```mermaid
sequenceDiagram
    participant S as Shell
    participant H as PTY host
    participant M as Main process
    participant W as Window
    S->>H: many small pieces
    H->>H: collect for 8 ms or 64 K characters
    H->>M: one piece
    M->>W: only to the window of this session
    W->>W: draw it
    W-->>H: processed, this many (through the main process)
    Note over S,H: more than 128 K not yet processed
    H->>S: stop reading, the program waits
    W-->>H: processed
    H->>S: below 16 K, read on
```

*Collecting makes it quick. Confirming keeps it in bounds.*

The main process passes the pieces on and does not look inside. It stays free for saving notes, even if ten programs print at once.

The limit applies to each session. A flood in one terminal does not slow down the others.

A command of another plugin has no pane that could confirm, and neither has a terminal of a workspace that is not in front. There the main process itself confirms each piece as soon as it arrives. While no Drey is connected, the PTY host does it (`ServedHost`). The other plugin can therefore never slow the command down, and nothing keeps a flood of output away from it.

## Pasting, the clipboard and links

What a program prints is not trusted. A log file or a server at the other end of ssh can print anything, also a sequence that asks the terminal to do something.

**A paste** goes through one place, whichever way it was made (`TerminalClipboard` in the core), and that place asks the plugin (`mayPaste`). Many shells mark a paste as one block and wait for your Enter. Such a shell gets the text whole. In others, such as cmd, each line break is an Enter. There you see the lines and confirm them, and a text with characters that cannot be seen is refused. A control character is refused everywhere, because it could end the mark of the block early. The limit: a program says itself that it takes blocks, and so can anything that is printed. After that the lines are not shown, and in a shell that does not know the mark they run.

**The clipboard.** A program may ask the terminal to write to the clipboard. `ClipboardAsk` shows the text and asks once per shell; the settings can allow or forbid it for all. Old output that is drawn again when a pane takes its terminal back writes nothing, and neither does what an ended shell still prints. The system takes nothing from a window in the background; then the card offers the text to copy. A program that asks what is on the clipboard gets no answer.

**A link** a program made can carry any text. So its real target shows at the pointer, with the host first. Only `http` and `https` open, with Ctrl and a click.

**A file and a line** (`path:12`, `path(12,5):`) open as a tab with Ctrl and a click. The core finds the places in a line (`filePlaces`, `fileLinkProvider`), the plugin asks its main process whether there is such a file (`locateFile`). Only a file in a folder of the open workspace is one, and only such a file is underlined. A document that Drey would hand to another program, such as a Word file, is none: a printed line starts nothing through Windows. Nothing outside these folders is even looked at, so a printed address of another computer is never visited. A relative path is read against the folder the shell started in. The terminal does not learn of a later `cd`.

## The end

- **The shell ends itself**, because you type `exit` or the program is done. The PTY host sends what it still holds, then the exit code. The pane stays, so you can read the last lines, and shows **Exited** with **Restart**.
- **You close the pane or the tab.** If something started from it is still running, also in a window of its own or in the background, Drey asks first (`askBeforeClosing`). The setting can switch the question off. Then everything that belongs to the shell ends (`SessionEnd`): first the whole family of processes, a window opened from the shell included, then the PTY. On Linux each program of the family hears the hangup of a closed terminal and has one second to put itself in order, then it is killed (`endLinuxFamily`). If the program was just waiting because of too much output, it is released first, so that it can end. A program that has cut itself loose from the shell, as an editor started through a small starter program does, goes on.

What happens when the window closes, Drey quits or something crashes is on [Closing, crashes and leftovers](closing-and-crashes.md).

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **The window sends the name of a profile, never a program** ([INV-TERM-01](../README.md#inv-term-01-the-window-and-the-vault-never-decide-what-runs)). | A script in the window, or a cloned folder, could start anything. | `terminal-service.spec.ts` |
| **Judge the folder only after links are followed.** | A link in a vault could lead anywhere. | `start-folder.spec.ts` |
| **Look at a path from the output only when it lies in a folder of the workspace.** | Looking at a path on another computer sends the Windows login there. | `locate-file.spec.ts` |
| **Each call checks the window it comes from.** A late call for an ended session is ignored without an error. | Another window could type into your shell. | `terminal-service.spec.ts` |
| **Each piece of output is confirmed once, after the view has processed it.** | If a confirmation is missing, the program waits for ever. If it comes too early, the window drowns. | `host-core.spec.ts` for waiting and going on. *No test for the confirming in the window.* |
| **Every paste and every clipboard write passes the plugin's question.** | A copied text could run a command, or a program could swap what you copied. | `typed-command.spec.ts`, `asks.spec.ts`, `osc.spec.ts`; `terminal-find.spec.ts` in the built app |
| **Send what is collected before the end.** | The last line often holds the error message. | `host-core.spec.ts` |
| **Load `node-pty` only in the PTY host.** It is native code. | A crash in it would take the main process down, and your unsaved notes with it. | *No test.* |
| **Remove Drey's own variables.** | See step 4. | `shell-environment.spec.ts` |

## Where a change goes

**Another source of shells**, for example a package manager: a new source in `plugins/terminal/main/profiles/`, entered in `ProfileCatalog`. It may read what is installed on the computer, but nothing from a vault.

**A new message between window and shell:** add it to `shared/protocol.ts` of the plugin with a check of its content, a channel in `main/index.ts`, a method in `TerminalService` that checks the window, and a `HostCommand` if it goes on to the PTY host.

**Other limits for the output:** `BATCH_INTERVAL_MS`, `BATCH_MAX_SIZE`, `FLOW_HIGH_WATERMARK` and `FLOW_LOW_WATERMARK`. A longer time for collecting makes typing feel slow, because the echo of your keys is output, too.

## Architecture decisions

- [A process of its own, and who may decide what runs](../../../../../09_architecture_decisions/0122-terminal-plugin-node-pty-pty-host-and-shell-trust-boundary.md)
