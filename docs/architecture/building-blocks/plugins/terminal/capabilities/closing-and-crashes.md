# Closing, crashes and leftovers

A server runs in a terminal. You quit Drey, or a part of it crashes, or somebody ends it in the Task Manager. What becomes of the server?

## The idea

No shell shall outlive Drey, and none shall run where you can never see or end it again. In a normal end this is a matter of order: ask first, then end the programs, then the shells.

It is harder when nobody is left to do it. If Drey is killed, none of its code runs any more. So while it runs, Drey writes down which shells it has started. The next Drey reads this and looks for shells that were left over.

Here lies a danger, and it explains the caution of this part. **A process id says very little.** Windows gives a free number to the next program. The shell from yesterday had the number 4711, and today 4711 may be your editor. Whoever ends "4711" from a list will one day end the wrong program. So Drey ends a process only if several things prove that it is the shell from the record. If one is missing, it leaves it alone. Rather a forgotten shell than a killed editor.

| What happens | What you see | What becomes of the programs |
|---|---|---|
| You quit Drey | A question, if something is running | They end with Drey |
| A window closes | The same question, if it is the main window | They end |
| You turn on Zen mode, or move the panel to another dock | The terminals are hidden, or appear in the other dock | They run on |
| You switch the workspace | The terminals of the other workspace. No question | They run on, and their tabs are back when you return |
| The page of the window is loaded anew, or crashes | New shells, without a question | What runs in the terminal ends. On Windows a window opened from it stays |
| The PTY host crashes | All panes show their end. Your notes are not affected | On Windows they run on until Drey quits. Elsewhere they end at once |
| Drey is killed or crashes | Drey is gone | Many shells end by themselves. On Windows the next start ends what is left, except a shell in which a program is still running |

## Who takes part

| Component | Decides | Does not decide |
|---|---|---|
| `createQuitGuard` | whether you are asked before Drey quits | |
| `KeptTerminals` | which terminals go on for a workspace that is not in front, and who takes them back | whether a program may start |
| `RunningPrograms` | in how many terminals something runs that would end with them: the number in every question | whether you are asked |
| `WindowWatch` | that the page which started shells is gone: closed, crashed or loaded anew | what is ended then |
| `LeavingPage` | why a page went: for another workspace, which keeps its terminals; with its window, which ends everything started from them; or for no reason you gave, which only hangs up | |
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
    participant G as createQuitGuard
    participant R as CommandRuns
    participant H as PtyHostClient
    participant L as LostShells and record
    Y->>D: close the main window
    D->>Y: unsaved notes? save, discard, cancel
    D->>G: may I quit?
    G->>G: does something started from a terminal run?
    G->>Y: "Quit Drey and end the programs started from the terminal?"
    alt Cancel
        G-->>D: no, Drey stays open
    else Quit
        D->>R: end the commands with all they started
        D->>H: end the PTY host and its shells
        D->>L: end shells of a crashed host, close the record
    end
```

*First your notes, then your programs. Nothing is ended before you have answered.*

**The question** comes once, with the number of terminals something was started from that still runs (`RunningPrograms`). A terminal in which only the shell waits does not count. A program on the terminal's console counts, and on Windows also one with a window of its own, such as an editor started from the shell, because it ends too. The console does not know such a window, so Drey looks once at what the idle shells started, for all of them together and ten seconds at most. If that fails, they count: a question too many costs less than lost text. A terminal whose console cannot be asked does not count by its console. Commands of other plugins always count. What an ended command left running is named in the same question. The setting for the question on closing applies here as well. If it is off, terminals and running commands end without a question, but what ended commands left stays: nobody was asked, and nothing else would tell that it ends.

**The order matters.** A command may have opened a window of its own. This one does not hang on the terminal and would survive its end. So the whole family of processes is ended first, as long as the family can still be found. If Windows does not manage it, ten seconds at most when you close a terminal, the terminal ends anyway and the log says why.

**On Windows Drey waits** until the shells are gone, five seconds at most. What it could not reach stays in the record, and the next start takes care of it. The step before, ending the commands of other plugins and what they left, has six seconds for all of them together, and five more for each command whose helper is missing or gone.

**On macOS and Linux Drey does not wait.** The PTY host gets the message and ends its shells itself. It takes up to three seconds for that, but if Drey is gone earlier, the PTY host ends too.

**A window that closes** ends its own sessions only, each with all it started. If one of its shells is just being started, it ends as soon as the PTY host has it.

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

The panel is only a view of its shells. If you close it with its icon, fold it or turn on Zen mode, it is hidden and the shells go on. If you move it to another dock, it is taken out of the page and drawn again at the new place, with the same shells. They end only when you close their pane, when the plugin is switched off, or when the page of the window goes for another reason than a switch.

**Switching the workspace loads the page again.** No pane of the new page belongs to the old shells. Still they go on, because switching is only looking elsewhere:

1. The plugin is registered with the core as a leave guard (`LeaveGuardService`). It asks you nothing. It tells the main process which tabs and panes there are and which terminal each one shows.
2. The page loads anew, and `WindowWatch` reports that the old one is gone.
3. `LeavingPage` takes the sessions the old page left. Another workspace is open now, so it gives them to `KeptTerminals`, commands of other plugins included. From here on the main process confirms their output, so they do not stand still, and keeps the last 512 K characters of each. What the new page starts meanwhile is not among them, because `SessionRegistry` counts the pages of a window. A start that was still waiting for its folder check compares this count and gives up.
4. You return, and the panel asks what is there. Each pane takes its terminal back with what it printed. One that ended meanwhile shows its end. A command of another plugin gets a tab of its own.

The terminals you do not see are not forgotten: quitting Drey counts them in its question, and closing the window ends them. If you remove their workspace from the list, they come to the panel of the open one.

A page that is only loaded anew, or that crashes, asks nobody. Its shells and what runs on their consoles end, because no pane shows them any more, and so do commands of other plugins. But a window you opened from a shell stays, with the text you have in it.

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

The shells themselves may have survived. On Windows Drey does not end them at once. You may have a server in there, and it is not to blame. They are ended when Drey quits, after the same proof as below. The question before quitting does not count what runs in them, because nobody can ask their terminal any more. On macOS and Linux they could not be recognized later, so they are ended right away.

## Drey is killed

While Drey runs on Windows, `InstanceShellRecord` keeps a file for this Drey: for each shell its process id, the PTY host it hangs on, the program, the times before and after the start, and which computer and which start of Windows this was.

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

**The proof:** the PTY host is dead, the process names it as its parent, it was created between Drey's request and the answer, give or take a second, and it is the program from the record or the console window that belongs to it.

**Two Dreys side by side** do not disturb each other, because each uses only the records of dead ones.

**A shell in which a program is still running stays.** At this point nobody can ask you, and the program may be in the middle of something. At a normal quit you were asked, so there it is ended. The log names what was left running.

If something in a record goes on running, the record is deleted after a week.

On macOS and Linux there is no record and no sweep.

## What is written where

| Where | What | Read by |
|---|---|---|
| `plugins/terminal/shells/<process id>-<random id>.jsonl` in the user data folder | the running shells of one Drey, written anew with each start and end of a shell, removed with the last one | the next Drey |
| Drey's log | which leftover was ended, which was left and why | you |

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **Never end a process because of its number alone.** Go through `classifyLeftover`. | The number may belong to another program by now. | `leftover-shells.spec.ts`, `start-sweep.spec.ts`, `lost-shells.spec.ts` |
| **Never read the record of a Drey that is running.** | A second Drey would end the shells you are working in. | `start-sweep.spec.ts` |
| **End the commands and what they started before the PTY host.** | Their windows could not be found any more. | `command-runs.spec.ts` |
| **End what a command left only through an open handle.** | A number that was given out again belongs to somebody else. | `run-job.process.spec.ts` |
| **A crash of the PTY host must reach every session.** | A pane would look alive and swallow your keys. | `pty-host-client.spec.ts` |
| **A switch of the workspace ends nothing and loses no output.** | A build would die because you looked at another project. | `leaving-page.spec.ts`, `kept-terminals.spec.ts` |
| **Taking the panel out of the page ends nothing.** Only `dispose` of the panel does. | A running program would end because you moved a panel. | `terminal-panel.spec.ts` |
| **Ask `pageOf` again after each wait before a shell is started.** | A shell would come up for a page that is gone, and nobody could end it. | `terminal-service.spec.ts`; `command-runs.spec.ts` for a run |
| **After the second crash, stop trying.** | Drey would start and crash in a circle. | `pty-host-client.spec.ts` |
| **Give everything at quit a limit of time.** Ending the commands of other plugins has six seconds, and five more for each one without a helper, so several add up. | Drey would not close because of a stubborn program. | `lost-shells.spec.ts` for its share |

## Where a change goes

**The question for running programs on macOS and Linux:** the PTY host answers whether a session is busy (`NodePtySpawner`). Today it always says no there. If it answers correctly, the question at closing and at quitting works without another change.

**More evidence in the record:** add the field to `RecordedShell`, fill it in `InstanceShellRecord` and check it in `classifyLeftover`. An older record does not have it. It must then count as "not proven".

**A third try after a crash:** `MAX_RESTARTS` of `PtyHostClient`.

## Architecture decisions

- [A process of its own, and who may decide what runs](../../../../../09_architecture_decisions/0122-terminal-plugin-node-pty-pty-host-and-shell-trust-boundary.md)
- [A command of a plugin is a terminal session](../../../../../09_architecture_decisions/0137-a-command-a-plugin-runs-is-a-terminal-session.md)
