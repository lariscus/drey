# Closing, crashes and leftovers

A server runs in a terminal. You quit Drey, or a part of it crashes, or somebody ends it in the Task Manager. What becomes of the server?

## The idea

The server goes on, unless you end it. But no shell shall run where you can never see or end it again. The PTY host, the process with the shells, therefore belongs to [Drey Service](../../../drey-service/README.md): it outlives Drey, and the service shows what runs in it. When you quit, the one question about the service decides about the terminals too.

That leaves one gap. If the PTY host itself is gone, nobody can end its shells in order. So while it runs, Drey writes down on Windows which shells there are. The next Drey reads this and looks for shells that were left over.

Here lies a danger, and it explains the caution of this part. **A process id says very little.** Windows gives a free number to the next program. The shell from yesterday had the number 4711, and today 4711 may be your editor. Whoever ends "4711" from a list will one day end the wrong program. So Drey ends a process only if several things prove that it is the shell from the record. If one is missing, it leaves it alone. Rather a forgotten shell than a killed editor.

| What happens | What you see | What becomes of the programs |
|---|---|---|
| You quit Drey, or close its window | A question about Drey Service, if something is running | The terminals of this Drey end, those of another Drey do not. If you keep it, they go on and come back at the next start |
| You turn on Zen mode, or move the panel to another dock | The terminals are hidden, or appear in the other dock | They run on |
| You switch the workspace | The terminals of the other workspace. No question | They run on, and their tabs are back when you return |
| The page of the window is loaded anew, or crashes | The same terminals, with what they printed | They run on |
| The PTY host crashes | All panes show their end. Your notes are not affected | On Windows they run on until Drey quits. Elsewhere they end at once |
| Drey is killed or crashes | Drey is gone, its service stays. The next start shows the same terminals | They run on |
| Drey is updated | The same terminals in the new version | They run on |
| You end Drey Service | All panes show their end | They end |
| The computer is restarted | New shells in the same tabs | They end with Windows |

This is the normal case. If Drey Service is switched off or could not start the host, the PTY host is a child of Drey. Then closing the window, a quit and a crash end the terminals, and only a switch of the workspace and a page that is loaded anew leave them running.

## Who takes part

| Component | Decides | Does not decide |
|---|---|---|
| `QuitWork` | what the question at the quit says about the terminals, and that this Drey's end when you say so or nothing runs in them | whether the service ends |
| `createQuitGuard` | whether you are asked before Drey quits, for terminals that end with Drey | |
| `TerminalPart`, in Drey Service | when the PTY host starts and ends, and that the service stays while a terminal waits for a Drey | who may use a terminal |
| `ServedHost`, in the PTY host | which Drey gets which terminals, and what of their output is kept | |
| `KeptTerminals` | which terminals go on while no page shows them, and who takes them back | whether a program may start |
| `RunningPrograms` | in how many terminals something runs that would end with them: the number in every question | whether you are asked |
| `WindowWatch` | that the page which started shells is gone: closed, crashed or loaded anew | what is ended then |
| `LeavingPage` | what a page that is gone leaves: its terminals wait for the next one; only a closed window ends its own, when they cannot outlive Drey | |
| `CommandRuns` | ends the commands of other plugins with everything they started | |
| `RunJob` | which processes belong to a command, also after its end (Windows, `job-source.ts`) | whether they are ended |
| `RunLeftovers` | which programs an ended command left running, and when the last one is gone | whether they are ended |
| `SessionEnd` | how one session ends on your word: what it started first, then its PTY | |
| `PtyHostClient` | that a crashed PTY host is started again once, and which sessions it reports as ended | what happens to shells that survived it |
| `LostShells` | keeps the shells of a crashed PTY host and ends them later | |
| `InstanceShellRecord` | writes down the running shells (Windows) | |
| `sweepEarlierDreys` | at the next start: which records count, and what is ended | |
| `classifyLeftover` | whether a running process is the one from the record. A pure function | |

The order of all this at a quit is wired in the plugin's `main/index.ts`. The question about unsaved notes, which comes first, belongs to the core (`MainWindowHost`).

## You quit Drey

```mermaid
sequenceDiagram
    actor Y as You
    participant D as Drey (core)
    participant G as serviceQuitGuard (core)
    participant Q as QuitWork
    participant H as PTY host
    participant S as Drey Service
    Y->>D: close the main window
    D->>Y: unsaved notes? save, discard, cancel
    D->>G: may I quit?
    G->>Q: what runs in the terminals?
    G->>Y: "A program is running in the terminal." Keep Drey Service running?
    alt Cancel
        G-->>D: no, Drey stays open
    else No (chosen already)
        G->>Q: end your work
        Q->>H: end each terminal with all it started
        G->>S: leave, if no other Drey needs you
    else Yes
        G-->>D: quit, the terminals go on
    end
    D->>D: end shells of a crashed host, close the record
```

*First your notes, then your programs. Nothing is ended before you have answered.*

**The question** is the one of [Drey Service](../../../drey-service/leaving-and-handing-over.md#you-close-drey), together with what other parts have to say. It comes once, with the number of terminals something was started from that still runs (`RunningPrograms`). A terminal in which only the shell waits does not count. A program that has the terminal counts, and so does one with a window of its own or in the background, such as an editor started from the shell, because it ends too. The terminal does not know such a program, so Drey looks once at what the idle shells started, for all of them together. If that fails, or the whole count is not there after four seconds, they count: a question too many costs less than lost text. A terminal whose console cannot be asked does not count by its console. Commands of other plugins always count. What an ended command left running is named in the same question. The setting for the question on closing applies here as well. If it is off, terminals and running commands end without a question, but what ended commands left stays: nobody was asked, and nothing else would tell that it ends.

**Without the service's host** the plugin asks by itself, "Quit Drey and end the programs started from the terminal?", and Drey ends the commands, the PTY host and its shells, in this order.

**The order matters.** A command may have opened a window of its own. This one does not hang on the terminal and would survive its end. So the whole family of processes is ended first, as long as the family can still be found. If Windows does not manage it, ten seconds at most when you close a terminal, the terminal ends anyway and the log says why.

**On Linux the family is more than parents and children** (`LinuxFamily`). A program that lost its parent, by `nohup` or `disown` for example, still is in the session the shell opened, and the number of a session is given to nobody else while one of it is left. So it is proven, counts in the question and ends with the terminal. What opened a session of its own and lost its parent, as with `setsid` or a program that runs as a service of the system, cannot be told from a stranger and goes on.

**Such a Drey waits** until the shells are gone, five seconds at most. On Windows what it could not reach stays in the record, and the next start takes care of it. The step before, ending the commands of other plugins and what they left, has six seconds for all of them together, and five more for each command whose helper is missing or gone.

## A terminal outlives Drey

```mermaid
sequenceDiagram
    participant D as Drey
    participant S as Drey Service
    participant H as PTY host
    participant N as The next Drey
    D->>S: start, for the first terminal
    S->>H: start, with a random key
    S->>S: note address and key (HostRecord)
    D->>H: connect with the key, start shells
    D->>H: the layout of the tabs, at every change
    Note over D: killed, or closed by an update
    H->>H: keep the newest output, hold nobody up
    S->>S: a terminal runs, so stay
    N->>H: connect with the key from the note
    H-->>N: the terminals, what they printed, the layout
    N->>N: the panel puts up the same tabs
```

*The service starts the host and keeps it in sight. Keys and output pass it by, so it can be replaced meanwhile.*

**If nothing runs in the terminals,** nobody asks, and the quit ends them all the same (`endIdle`). So a terminal without a Drey always means a Drey that crashed, closes for an update, or left the service running on your word. Drey waits up to five seconds until the host has told of each end. Then it asks the service whether a terminal is left. If one is, it belongs to another Drey, and the service stays.

**What comes back:** each terminal in its tab, with its folder, the newest 512 K characters, and the exit code if it ended meanwhile. The pane gives the terminal its own size. Output of before that is gone. Two Dreys on the same data folder each leave their own layout, and the next one takes both. The host forgets what ended only when a Drey has put it up, so a Drey that crashes at its start loses nothing. If the host is found after the panel was put up, its terminals come beside the tabs there are.

**Who gets in:** the host listens on a named pipe with a random name, on Linux on a socket in a folder that only this user may enter. Only who says the key first is let in. A Drey gets the terminals of its own data folder and no others. There is no port and no way for the phone. A program with the rights of the user could read the key, but it could start a shell anyway.

**Over an update** the host keeps its files. On Windows it runs from the [copies of Drey Service](../../../drey-service/starting-and-finding.md#the-folder-the-service-runs-from); if they cannot be kept, no such host is used. On Linux a program that runs [keeps the files](../../../drey-service/leaving-and-handing-over.md#you-install-an-update) it was started from.

**When the service ends for good,** by your answer at the quit, in its window or with *End terminals* in the menu of its icon, `TerminalPart` ends the host with everything started from the shells. If a new service cannot reach a host that still runs, it tries again every five seconds. If the service was killed, the host waits ten minutes for a service or a Drey. Then it ends its shells and itself, because nothing shows them any more.

## What a command leaves running

A step of a ticket starts an app and ends. The app stays open, because that is what the step was for. But it must not be forgotten: you see that it runs, and you can end it.

Windows does not help here by itself. A process knows the number of its parent, but once a starter in between has ended, the trail is cut. So on Windows a small PowerShell (`openRunJob`) is started for each command of another plugin before its shell. It checks that the shell is really a child of the PTY host and then keeps track in two ways:

- **A job object**, the system's own list of a process and everything it starts. It stays complete when a starter in between has ended at once.
- **Open handles.** What a program from the Store starts lies outside every job, and the usual PowerShell 7 is such a program. The helper looks at the list of processes, up to a hundred times a second while programs come up and once a second after the command has ended, and takes each one whose parent it knows. It keeps the parent open, and Windows gives a number out again only when nobody holds it open any more. So the parent is certain.

Stop and quit end processes through their open handles, never by a number. If the helper cannot be reached, a running command is ended along parent ids instead, but only while its shell is known to run. Once the helper has tried, the shell may be gone and its number may belong to somebody else, so then nothing more is ended. What Stop could not end is shown like anything else that was left.

**Two kinds of program are let be**, with everything below them. They are not named, and neither Stop nor quit ends them:

- **Drey Service**, known by its command line (`serviceLaunchCommand`). A step may start another Drey, and that one the service all Dreys share.
- **A web browser you go on working in**, known by the name of its program. A step that opens a page while no browser runs becomes its parent. A browser with a profile of its own or without a window was started by a test tool and is a leftover like any other.

Once such a program is there, a process whose starter was never seen may belong to it. It is let be too: rather a program too many stays.

When the command has ended, `RunLeftovers` looks half a second later whether something is left, and then every two seconds until nothing is. Without a leftover nobody asks anything. The plugin that ran the command hears the names of the programs, for Crew the step shows them.

**What it does not see:**

- a program that somebody else starts on request: one started as administrator, a container, a task of the Task Scheduler, a page in a browser that already runs,
- from PowerShell 7 of the Store: a program whose starter lived only a few hundredths of a second, or a tenth of one long after the last start. An older Windows, where a look costs more, misses starters of up to a second,
- anything, if the helper took more than three seconds once since Drey was started,
- anything, if PowerShell may not do this, for example under a policy of the company. The command runs all the same, Stop then ends the family along parent ids, and the log says so.

**What it sees although you may not expect it:** a build server that a build leaves for the next one, such as those of .NET.

If the window closes or its page loads anew, what an ended command left stays, and every window can stop it. If the helper is ended from outside, the programs run on and the display goes, because nobody can tell any more. If Drey is killed, it stays too, and the next Drey does not know it. On macOS and Linux nothing is shown.

## The panel disappears, but the window stays

The panel is only a view of its shells. If you close it with its icon, fold it or turn on Zen mode, it is hidden and the shells go on. If you move it to another dock, it is taken out of the page and drawn again at the new place, with the same shells. They end only when you close their pane or when you end them with Drey Service.

**Switching the workspace loads the page again.** No pane of the new page belongs to the old shells. Still they go on, because switching is only looking elsewhere:

1. At every change the panel tells the main process which tabs and panes there are and which terminal each one shows (`LayoutTeller`), and once more before the switch: for that the plugin is registered with the core as a leave guard (`LeaveGuardService`). It asks you nothing.
2. The page loads anew, and `WindowWatch` reports that the old one is gone.
3. `LeavingPage` takes the sessions the old page left and gives them to `KeptTerminals`, commands of other plugins included. From here on the main process confirms their output, so they do not stand still, and keeps the last 512 K characters of each. What the new page starts meanwhile is not among them, because `SessionRegistry` counts the pages of a window. A start that was still waiting for its folder check compares this count and gives up.
4. You return, and the panel asks what is there. Each pane takes its terminal back with what it printed. One that ended meanwhile shows its end. A command of another plugin gets a tab of its own.

The terminals you do not see are not forgotten: quitting Drey counts them in its question, and they end with the others. If you remove their workspace from the list, they come to the panel of the open one.

A page that is only loaded anew, or that crashes, goes the same way. The next page takes its terminals back at once. Two kinds do not come back: a shell you closed that is still ending, and one that was still starting. The second ends, because no pane had it yet, and its pane gets another one.

## The PTY host crashes

```mermaid
stateDiagram-v2
    state "No PTY host" as N
    state "Running" as R
    state "Running, second and last" as R2
    state "Off until Drey is started again" as X
    [*] --> N
    N --> R: first terminal
    R --> R2: crash, then a new terminal
    R2 --> X: crash
```

*Two crashes in one run of Drey, and the terminal gives up. It counts the whole run, not the last minutes.*

All sessions are reported as ended, so each pane shows its end and **Restart**. The first **Restart** starts a new PTY host. If that one crashes too, something is wrong, and the pane says that the terminal host stopped.

The shells themselves may have survived. On Windows Drey does not end them at once. You may have a server in there, and it is not to blame. They are ended when Drey quits, after the same proof as below. The question before quitting does not count what runs in them, because nobody can ask their terminal any more. On Linux the system hangs up their terminals at the crash, and they could not be recognized later, so what is left of them is ended right away.

## The PTY host is gone with its Drey

A Drey that had to run the PTY host itself takes it along when it is killed, and some shells may stay. While Drey runs on Windows, `InstanceShellRecord` keeps a file for this Drey: for each shell its process id, the PTY host it hangs on, the program, the times before and after the start, and which computer and which start of Windows this was.

**Three seconds after the window of the next Drey appears**, `sweepEarlierDreys` looks into the folder. Starting Drey does not wait for it.

```mermaid
flowchart TB
    A["Is the Drey that wrote the record still running?"] -->|no| B["This computer, this start of Windows?"]
    B -->|yes| C["Is it proven to be that shell?"]
    C -->|yes| E["Is a program running that it started?"]
    E -->|no| Z(["End the shell and its console, delete the record"])
    A -->|yes| K(["Leave the record alone"])
    B -->|no| DEL(["Delete the record"])
    C -->|no| K2(["End nothing"])
    E -->|yes| K3(["Leave it running, keep the record"])
```

*Only one of the five ways ends a process.*

**The proof:** the PTY host is dead (one of Drey Service that still runs keeps its shells, and the next Drey takes them back), the process names it as its parent, it was created between Drey's request and the answer, give or take a second, and it is the program from the record or the console window that belongs to it.

**Two Dreys side by side** do not disturb each other, because each uses only the records of dead ones.

**A shell in which a program is still running stays.** At this point nobody can ask you, and the program may be in the middle of something. At a normal quit you were asked, so there it is ended. The log names what was left running.

If something in a record goes on running, the record is deleted after a week.

On Linux there is no record and no sweep. When the PTY host is gone, the system hangs up its terminals, and the shells end by that. A program that does not listen to it, as behind `nohup`, goes on, as one in a shell that stays does on Windows.

## What is written where

| Where | What | Read by |
|---|---|---|
| `parts/terminal/host.json` in the home of Drey Service (`HostRecord`) | process id, address, key and files of the PTY host, removed when it ends | Drey and the next service |
| `plugins/terminal/shells/<process id>-<random id>.jsonl` in the user data folder | the running shells of one Drey, written anew with each start and end of a shell, removed with the last one | the next Drey |
| Drey's log | which leftover was ended, which was left and why | you |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Never end a process because of its number alone.** Go through `classifyLeftover`. | The number may belong to another program by now. | `leftover-shells.spec.ts`, `start-sweep.spec.ts`, `lost-shells.spec.ts` |
| **Never read the record of a Drey that is running.** | A second Drey would end the shells you are working in. | `start-sweep.spec.ts` |
| **End the commands and what they started before the PTY host.** | Their windows could not be found any more. | `command-runs.spec.ts` |
| **On Linux end only what `LinuxFamily` finds.** | A process without a parent and outside the sessions of the shell may be anybody's. | `linux-end.spec.ts`, `host-core.process.spec.ts` |
| **End what a command left only through an open handle.** | A number that was given out again belongs to somebody else. | `run-job.process.spec.ts` |
| **A crash of the PTY host must reach every session.** | A pane would look alive and swallow your keys. | `pty-host-client.spec.ts` |
| **A switch of the workspace ends nothing and loses no output.** | A build would die because you looked at another project. | `leaving-page.spec.ts`, `kept-terminals.spec.ts` |
| **The output of a terminal does not go through the service.** | Each new version of the service would break off the terminals. | `terminal-update.process.spec.ts` |
| **A host that nobody can reach ends itself.** | Shells would run that you can neither see nor end. | `host-server.spec.ts` |
| **Taking the panel out of the page ends nothing.** Only `dispose` of the panel does. | A running program would end because you moved a panel. | `terminal-panel.spec.ts` |
| **Ask `pageOf` again after each wait before a shell is started.** | A shell would come up for a page that is gone, and nobody could end it. | `terminal-service.spec.ts`; `command-runs.spec.ts` for a run |
| **After the second crash, stop trying.** | Drey would start and crash in a circle. | `pty-host-client.spec.ts` |
| **Give everything at quit a limit of time.** Ending the commands of other plugins has six seconds, and five more for each one without a helper, so several add up. | Drey would not close because of a stubborn program. | `lost-shells.spec.ts` for its share |

## Where a change goes

**What counts as running:** `NodePtySpawner` says for the dot whether a program has the terminal, `familyOf` for the questions what would end with the shell. On macOS both know nothing yet: no dot, and a question for every terminal.

**More evidence in the record:** add the field to `RecordedShell`, fill it in `InstanceShellRecord` and check it in `classifyLeftover`. An older record does not have it. It must then count as "not proven".

**A third try after a crash:** `MAX_RESTARTS` of `PtyHostClient`.

## Architecture decisions

- [A process of its own, and who may decide what runs](../../../../../09_architecture_decisions/0122-terminal-plugin-node-pty-pty-host-and-shell-trust-boundary.md)
- [Terminals run in a host of Drey Service and outlive Drey](../../../../../09_architecture_decisions/0230-terminals-run-in-a-host-of-drey-service-and-outlive-drey.md) (proposed)
- [A command of a plugin is a terminal session](../../../../../09_architecture_decisions/0137-a-command-a-plugin-runs-is-a-terminal-session.md)
