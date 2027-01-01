# Terminal

The Terminal plugin runs real shells in a panel of the window and owns their processes. It is a block of its own because a shell can do everything the owner can do on the computer: what may start, which window may use it and what ends it are decided in one place, which can be switched off.

This page opens the block *Terminal* of [Drey](../../../README.md#5-building-block-view), inside [Plugins](../README.md#the-plugins).

## Context and scope

### Responsibility

**It is responsible for**

- the panel with tabs and splits, and its settings page,
- finding the shells of the computer, the hosts of his ssh config and the owner's own profiles,
- deciding whether a shell may start, in which folder, and which window may use it,
- deciding whether a paste goes to the shell and whether a program may write to the clipboard,
- running the shells in a process of their own, which outlives Drey, and keeping their output in bounds,
- running a command for another plugin, or putting one at a prompt for the owner to run,
- bringing back what ran on after a crash or an update of Drey,
- ending what it started: at closing, at quit and with Drey Service.

**It is not responsible for**

- drawing the text of a terminal, with colors, fonts, copy and paste, search and links: the [Shell](../../shell/README.md), which hands the plugin a finished view,
- what a program does that runs in a shell,
- checking a command of another plugin: the plugin that hands it over, today Crew,
- giving a model access: the plugin offers no tool and no text for a context.

The plugin is off until the owner switches it on, and Drey has to be started again then.

A **profile** is a shell that can be started: a program with arguments, perhaps a fixed folder and variables. A **session** is one running shell. It belongs to the window that shows it. A **PTY** (pseudo terminal) makes a program believe that a person sits in front of it.

### Interfaces

**Offers**

| Interface | Who uses it | What it is for |
|---|---|---|
| Panel, settings page, commands such as `terminal.new`, *Open in terminal* in Files | Owner | Open, split and set up terminals |
| `CommandRuns`, the command runner | Crew, through the core | Run a checked command in a visible session |
| Hidden command `terminal.takeRun` | Crew | Move a running command into the panel |
| Hidden commands `terminal.typeCommand`, `terminal.canTypeCommand` | Any plugin | Put a command at the prompt of a new terminal without running it, and ask first whether that is possible |

**Uses**

| Neighbour | What for |
|---|---|
| [Plugin host](../../plugin-host/README.md) | Calls between the two parts, settings, quit guard, the slot for the command runner |
| [Vault layer](../../vault-layer/README.md) | The list of vaults, for the check of the start folder |
| [Drey Service](../../drey-service/README.md) | Runs the plugin's part (`TerminalPart`), which starts, shows and ends the process with the shells |
| [Shell](../../shell/README.md) | Panel, status bar, the terminal view |
| `node-pty` | Start and drive the shells |

## Building block view

![Terminal consists of TerminalPanel and PaneSession in the window, of TerminalService, ProfileCatalog, CommandRuns, PtyHostClient and the shell cleanup in the main process, of TerminalPart in Drey Service, and of ServedHost and HostCore in a process of their own](parts.svg)

*The window never reaches a shell directly; the main process decides, and a process that outlives both runs.*

### `TerminalPanel`: tabs and splits

It owns the tabs and their splits (`TerminalTabs`), the header, the menus and the status bar items, and starts one `PaneSession` per pane. `SessionKeeper` saves the layout and brings back at most 20 tabs, with new shells where the old ones are gone; the settings can switch this off. `chooseStartFolder` chooses the start folder: the first repository of the workspace, else its main folder, else the active vault. The panel asks before closing a pane in which a program runs. It tells its layout at every change (`LayoutTeller`), and the next page, be it of another workspace, after a crash or of the next Drey, takes its terminals again. If the panel leaves the page, because it moves to another dock for example, it keeps its sessions and shows them again where it appears next. The settings page for profiles and appearance belongs to it (`TerminalSettingsStore`).

### `PaneSession`: one pane, one shell

It connects one terminal view (`createXtermTerminal`, a part of the core) to one session: it sends keys and size, writes output and confirms it. It shows the end of a shell, or one sentence on why it did not start, with a button to try again. If the saved folder is refused, it tries the usual start folder once, but never for a prepared command or a folder the owner picked in Files. While the panel can be seen, it asks every 1.5 seconds whether a program runs. ([A shell from start to end](capabilities/a-shell.md))

Over the output it can show the `FindBar` and a question of `ClipboardAsk`. `mayPaste` decides about a paste. ([Pasting, the clipboard and links](capabilities/a-shell.md#pasting-the-clipboard-and-links))

### `TerminalService`: what may start

Every request of a window for a shell passes it; only taking over a run goes to `CommandRuns`, which checks the window itself. It turns a profile id into a program, checks the start folder after links are followed (`resolveStartFolder`), removes Drey's own variables (`shellEnvironment`) and notes which window owns the session (`SessionRegistry`). It refuses a call for another window's session and ignores a late one for an ended session. A new message between window and shell needs its check here.

A start can carry a command another plugin prepared. The service refuses more than one line and characters that cannot be seen, and starts only a shell that says when it is ready (`readyLaunch`): cmd and PowerShell mark their first prompt, and the line editors of bash, zsh and fish announce themselves. At that signal `TypedCommands` types the command, once and without Enter. If the owner typed first, or no signal comes within 30 seconds, it stays out and he is told.

### `ProfileCatalog`: the shells of this computer

It finds the shells on first use and on refresh, and Drey's start does not wait for it: the system's shells, PowerShell, Visual Studio, WSL, Git Bash and what Windows Terminal knows. It adds the owner's own profiles, hides the hidden ones and picks the default. On macOS and Linux there are only the login shell and own profiles. A new source of shells belongs here.

### `CommandRuns`: a command of another plugin

It runs a command of another plugin in a session of its own. It confirms the output itself and sends it to the caller, and keeps the last 256 K characters for the panel. When the panel takes the run over, the same session goes on, and the caller then only hears the end. Stop ends the whole family of processes, and so does closing the pane of a run that was taken over.

On Windows a helper (`RunJob`) keeps track of the family, so it stays known when the command itself has ended. What a command leaves running, such as an app it started, stays open: `RunLeftovers` tells the caller which programs these are until the last one is gone, and Stop still ends them. A browser the owner works in and Drey Service are let be. ([What a command leaves running](capabilities/closing-and-crashes.md#what-a-command-leaves-running))

### `KeptTerminals`: the terminals no page shows

A switch of the workspace loads the page again, but what runs in its terminals goes on. The same holds for a page that crashed, and for the terminals an earlier Drey left. `KeptTerminals` keeps them per window and workspace: the tabs as they stood, the last 512 K characters of each terminal, and how one ended meanwhile. It confirms the output, so no program stands still because nobody looks. When the workspace is in front again, its panel takes them back. The terminals of a workspace that was removed from the list go to the panel that is open, so that nobody loses sight of them.

### `PtyHostClient`: the main process's side of the PTY host

It starts the PTY host with the first shell, or takes back the one that runs already (`takeBack`). It matches replies to requests and turns a crash into an end for every session. It starts a crashed host again once; after a second crash the terminal stays off until Drey is started again.

### `ServiceTerminals` and `TerminalPart`: the host in Drey Service

The PTY host is a process of Drey Service, so that it goes on without Drey. `ServiceTerminals`, in the main process, has the service started with the first terminal, asks it for the host and connects to the host directly. `TerminalPart`, the plugin's [part of the service](../../drey-service/README.md#how-a-part-joins), starts the host, lists the terminals in the service window, and ends them when the owner ends the service. Output never passes the service, so a service that is replaced disturbs no terminal: the next one reads where the host is (`HostRecord`) and meets it again. ([A terminal outlives Drey](capabilities/closing-and-crashes.md#a-terminal-outlives-drey))

If the service is off, does not come up within 20 seconds, or could not keep the host over an update, `UtilityHostLauncher` starts the host as a child of Drey. Its terminals end with Drey.

### `QuitWork`, `InstanceShellRecord` and `LostShells`: nothing is left behind

`QuitWork` says what runs in the terminals when Drey quits. For a host of the service that goes into the one question about Drey Service. Terminals that end with Drey have a question of their own (`createQuitGuard`). On Windows `InstanceShellRecord` records the running shells in a file, and at the next start `sweepEarlierDreys` ends those that a killed Drey left behind, unless a program still runs in them. It ends a process only if parent, creation time and program prove that it is the recorded shell. `LostShells` ends the shells of a crashed host and what was started in them: on Windows when Drey quits, elsewhere at the crash. ([Closing, crashes and leftovers](capabilities/closing-and-crashes.md))

### `HostCore` and `ServedHost`: the PTY host

The PTY host is a separate process, and the only one that loads the native module `node-pty`. In the one of Drey Service, `HostServer` lets in who knows its key, and `ServedHost` holds the terminals for several Dreys that come and go: each gets those of its own data folder. It keeps the newest 512 K characters of each terminal, and takes the output itself while no Drey is there. `HostCore` holds one PTY per session. `OutputBatcher` collects output for 8 milliseconds or 64 K characters, and `FlowControl` pauses a program while more than 128 K characters are unconfirmed. The PTY host knows nothing about rights.

## Runtime view

The start of a shell, the way of its output, a quit and a crash are on the two capability pages. One flow crosses two plugins.

### A command of a ticket moves into the panel

```mermaid
sequenceDiagram
    participant C as Crew
    participant R as CommandRuns
    participant H as PtyHostClient
    participant P as TerminalPanel
    participant S as PaneSession
    C->>R: run this command, folder, window (through the core)
    R->>R: are the window and the folder there?
    R->>H: spawn a session for this window
    H-->>R: output
    R-->>C: output, confirmed by CommandRuns
    C->>P: take over this run
    P->>S: new tab for the run
    S->>R: adopt, with the size of the pane
    R-->>C: moved
    R-->>S: what was printed so far
    H-->>S: further output
```

Nothing is started again: the panel takes the running session. Only the window that started the run can take it. A run whose page is gone gets a tab in the next page. If the run has ended or was taken already, the pane shows only that the terminal could not be started, and offers a new shell. The rule about profiles does not hold here: the caller has checked the command, and only the window and the folder have to exist. For a window that is gone nothing is started, because nobody could see the command or end it. Closing the pane ends the command with everything it started, as Stop in Crew does.

## Crosscutting concepts

### Data and state

| Data | Kept where | Lifetime or what happens if it is lost |
|---|---|---|
| Own profiles, default, hidden ones, appearance, asking on close and before a paste, whether programs may write to the clipboard, bringing tabs back | The plugin's settings on this computer | Detected shells and defaults apply |
| Tabs, splits and their folders | The same place | The panel starts with one terminal |
| Detected shells, sessions and their windows | Memory of the main process | Detected again; sessions are taken back from the PTY host |
| Running terminals with folder, program and the layout of their tabs | Memory of the PTY host | They end with that process |
| Address and key of the PTY host (`HostRecord`) | `parts/terminal/host.json` in the home of Drey Service, removed when the host ends | No Drey finds the host again; it ends itself after ten minutes without anybody |
| Record of running shells (Windows only) | A file per running Drey, in the user data folder | After a hard end of Drey, shells may stay |
| What a shell printed | Memory of the window; its last part also in memory of the main process and of the PTY host, for the return | Gone when the pane closes; never written to disk |

### Rules

The rules of each flow are on its capability page. Three invariants hold for the whole plugin, and other documents refer to them by their number.

##### INV-TERM-01 The window and the vault never decide what runs

A shell starts from a profile that was found on this computer or that the owner made in the settings. It starts in a folder of the open workspace or in the home folder. The window sends only the name of the profile and a folder.

**Why:** A cloned repository could claim in its files that a profile is a certain command. If Drey believed that, opening a folder would be enough to run a stranger's program with the owner's rights.

**How:** `TerminalService` looks up the profile and refuses an unknown one. It follows links before it judges the folder, so a link inside a vault does not lead out of it. An own profile may have a fixed folder elsewhere, because the owner wrote it.

**Limits:** Own profiles are written by the settings page, which is in the window. A script in the window could therefore add one. It gains nothing by it: it could type into a shell anyway. A command of another plugin comes in on the other way described above.

**Held by:** `terminal-service.spec.ts` (unknown profile, folder outside), `start-folder.spec.ts` (links).

##### INV-TERM-02 A session belongs to one window, or waits where the owner sees it

⚠ proposed ([ADR-0230](../../../../09_architecture_decisions/0230-terminals-run-in-a-host-of-drey-service-and-outlive-drey.md)). Only the window that shows a session can write to it, resize it or end it, and only that window gets its output. A session without a window waits for the next one of the same Drey data folder, and meanwhile it stands in the window of Drey Service, where the owner can end it. When he ends the service, every session ends. A session whose host is a child of Drey ends with its window and with Drey. A program that a command of another plugin left running after its own end is no session: it stays until it ends, is stopped, or the owner agrees to end it when Drey quits.

**Why:** A build of three hours should not die because Drey crashed. But a server that goes on running where nobody sees it holds its port, and nobody can stop it.

**How:** `SessionRegistry` in the main process notes the window for each session, and every call is checked against it. `WindowWatch` tells when the page of a window is gone, and `LeavingPage` hands its sessions to `KeptTerminals` for the next page. The question at quit counts them. Without a Drey, `TerminalPart` keeps Drey Service running as long as a session does (`waitsForDrey`). If neither a service nor a Drey is there for ten minutes, the host ends itself with its shells. How sessions end in each case is on [Closing, crashes and leftovers](capabilities/closing-and-crashes.md).

**Held by:** `terminal-service.spec.ts` (only its own window, no shell for a page that is gone), `window-watch.spec.ts` (when a page is gone), `command-runs.spec.ts` (commands and everything they started), `lost-shells.spec.ts` (after a crash of the PTY host), `quit-guard.spec.ts` and `running-programs.spec.ts` (the question), `leaving-page.spec.ts` (what ends with a page), `kept-terminals.spec.ts` (what goes on after a switch), `found-terminals.spec.ts` (what an earlier Drey left), `host-server.spec.ts` (who gets in, whose terminals he gets, the end without anybody); `terminal-survives.spec.ts` in the built app.

##### INV-TERM-03 A model never touches a terminal

The plugin offers nothing to a model: no tool, no text for its context. Output goes to the window that owns the session, or to the plugin that started a command, and to nobody else.

**Why:** With a shell a model would have all the owner's rights. And what a terminal shows may contain passwords. The rules about [what a model may read](../../../README.md#inv-sys-05-the-core-decides-what-may-reach-a-model-connection) are about vaults and do not help here.

**Limits:** The plugin that started a command gets its output and is responsible for what it does with it. What a program does that the owner starts in a shell is outside the plugin, also if it is an AI program.

**Held by:** `no-terminal-tools.spec.ts`. It starts the plugin and checks that it registers no tool, and looks through the tools of a model call, of Drey's MCP server and of Mission Control's chat.

| Rule | Why | Held by |
|---|---|---|
| Load `node-pty` only in the PTY host. | A crash in native code would take the main process and unsaved notes with it. | *nothing* |
| Never end a process because of its id alone. | The id may belong to another program by now. | `leftover-shells.spec.ts`, `start-sweep.spec.ts`, `lost-shells.spec.ts` |
| Confirm each piece of output once, after the view has processed it. | The program waits for ever, or the window drowns. | *nothing* for the window; `host-core.spec.ts` proves the waiting |

## Architecture decisions

**The window names a profile and a folder, never a command line.** A compromised window or a cloned vault must not define what runs. The price is that every new way to start something needs its own check in the main process. ([ADR-0122](../../../../09_architecture_decisions/0122-terminal-plugin-node-pty-pty-host-and-shell-trust-boundary.md))

**The shells run in a process of their own.** A crash of native code or a flood of output must not take down the process that saves notes. The price is a second protocol and a confirmation for each piece of output. ([ADR-0122](../../../../09_architecture_decisions/0122-terminal-plugin-node-pty-pty-host-and-shell-trust-boundary.md))

**The process with the shells belongs to Drey Service.** ⚠ proposed. A crash or an update of Drey then ends no terminal, and what runs is still visible. The price is the memory of the service and a host that serves several Dreys. ([ADR-0230](../../../../09_architecture_decisions/0230-terminals-run-in-a-host-of-drey-service-and-outlive-drey.md))

**The plugin is off by default.** It runs programs with the owner's rights, so the owner has to switch it on. ([ADR-0122](../../../../09_architecture_decisions/0122-terminal-plugin-node-pty-pty-host-and-shell-trust-boundary.md))

**A command of another plugin is a terminal session.** It is then counted at quit, waits for the next page if its own is gone, and can move into the panel. A second process owner in Crew would have needed all of this again. The price is that the core accepts a command runner only from the plugin with the id `terminal`. ([ADR-0137](../../../../09_architecture_decisions/0137-a-command-a-plugin-runs-is-a-terminal-session.md))

**A leftover process is ended only with proof.** Windows gives a freed process id to the next program. The price is that a shell may stay alive when one piece of proof is missing. ([Closing, crashes and leftovers](capabilities/closing-and-crashes.md#the-idea))

## Risks and technical debt

- On macOS, for which Drey is not shipped, nothing tells a busy shell from an idle one.
- On Linux a program behind `nohup` or `disown` ends with its terminal, unlike in other terminals there. Drey asks before. `setsid` is the way to let one go on.
- On Windows each busy check starts a helper process, every 1.5 seconds for each terminal while the panel can be seen. It sees only the terminal's console, so the dot stays away for a window opened from the shell. The questions look closer.
- On Windows closing an idle terminal waits for PowerShell to list what its shell started, usually about a second.
- After a crash of the PTY host, or a hard end of a Drey that runs the host itself, shells can live until the next start, and those with a running program longer. On Linux the shells end with the host, and only a program that does not listen to the hangup goes on.
- Two Dreys of one user with separate data folders share the PTY host of one service. When one quits with nothing running and the other keeps the service, the idle shells of the first stay until its next start. They stand in the service window.
- A change of the messages between Drey and the PTY host breaks off the terminals that run over that update.
- At quit, ending the commands of other plugins may take six seconds, and five more for each one whose helper is missing or gone.
- On Windows each command of another plugin starts a PowerShell of its own that keeps track of what it starts. The command waits for it, about half a second to a second. If it takes more than three, the command starts without, and so does every later one until Drey is started again. The helper stays as long as something the command started runs.
- A command of another plugin is confirmed on arrival, so nothing holds back a flood of its output until the panel takes it over.
- Whether the core may know this plugin by name is not decided. ⚠ open. Recommendation: accept it and list it among the known exceptions of [INV-SYS-04](../../../README.md#inv-sys-04-the-core-and-the-plugins-meet-only-in-registries-and-the-sdk).
