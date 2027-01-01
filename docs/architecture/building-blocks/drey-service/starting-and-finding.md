# How Drey and the service find each other

You open Drey in the morning. Is there a service from last night? Is it the right one? Can it be trusted? And if it breaks down at noon, who notices?

[Drey Service](README.md) tells what the service is and how a plugin brings its part. This page tells how Drey and the service meet.

## The idea

**The service leaves a note, and Drey reads it.** Two programs that do not know each other need a place where they can meet. This place is a file, `service.lock`, in the folder of the service. It says where the service can be reached and carries the password. Nobody has to search the network, and only somebody who may read your files can use the service.

**A note is not proof.** After a crash the file is still there. So Drey always knocks before it believes the note.

**A note that is gone means something too.** A service that leaves in order removes its file last. So Drey can tell a service that has left from one that has broken down, although nobody told it.

**One service, whoever starts it.** Two services would run the same parts on the same data. So a starting service first takes the right to start, and only one can have it.

## Who takes part

```mermaid
flowchart TB
    subgraph D["Drey"]
        PL["A plugin,<br/>one half of its part"] -->|"asks for a start"| DS["DreyService<br/>knows the parts"]
        DS --> ES["ServiceStart<br/>use, replace or start"]
        DS <--> SR["ServiceRevival<br/>brings it back"]
        DS <--> DP["DreyPresence<br/>says: a Drey is here"]
    end
    F[("service.lock")]
    subgraph S["Drey Service"]
        RS["runService<br/>may I start?"] --> SH["ServiceHost<br/>starts the parts"]
        SH --> LW["LockWriter"]
        SH --> CP["The part,<br/>its other half"]
    end
    ES -->|"reads"| F
    LW -->|"writes"| F
    ES -.->|"starts"| RS
    PL -->|"calls"| CP
    DP -->|"holds a line open"| SH
    DP -->|"the line is gone"| DS
```

*`DreyPresence` notices a broken line. A plugin that holds a line of its own to its part reports the loss of that one too (`lost`). `DreyService` then asks `ServiceRevival`.*

| Component | Decides | Does not decide |
|---|---|---|
| `DreyService` | that there is a service at all: only when a part asks for one or you press *Start*, and one start for all parts | what a part needs. It asks the part |
| `ServiceStart`, with `ServiceBuild` | whether Drey uses the running service, has it hand over, or starts one | when it is asked |
| `ServiceConnection` | how one part stands with the service: what its panels say, and how long a call that comes too early waits | how the service is started |
| `runService` with `claimBoot` | whether this process may become the service | |
| `ServiceHost` | in which order the parts start and end | what the parts do |
| `ServiceLooks`, `ServiceRevival` | whether a missing service has left or crashed, and whether it is started again | what becomes of the work of its parts. Each part decides that |

## The flow

### Drey needs a service

```mermaid
sequenceDiagram
    participant P as A plugin in Drey
    participant E as DreyService
    participant L as service.lock
    participant S as Service
    P->>E: start, for my part
    E->>E: wait until all plugins are active
    E->>L: read
    opt there is a note, and the service answers
        E->>P: one is there already
        E->>E: is it too old, or without a part of mine?
        opt it is
            E->>S: please hand over
        end
    end
    opt no service answers, or it has left
        E->>P: get ready
        P->>L: write the part's settings beside the note
        E->>S: start a new program
        E->>L: look every quarter of a second, up to two minutes
    end
    E->>P: here is the address
    P->>S: connect, send settings and keys
    E->>S: a Drey is here
```

**1. Drey does not wait for this.** The window is there, and `ServiceConnection` tells the plugin's panels that the part is connecting. The start itself waits until all plugins are active, so that one start serves every part. A call that needs the service waits in `ServiceConnection` until the start has succeeded or failed.

**2. Is the service too old?** Drey computes a stamp over the file of the service and the files of every part, with whatever lies beside a plugin's part and the folders that the part names (`ServiceBuild`). The window side of a plugin and its settings do not count. The service is one file that holds what it uses and nothing else (`scripts/bundle-service.mjs`), so a change elsewhere in Drey does not count. If the running service is of an older build, it is asked to hand over. If it is busy, Drey uses it as it is. A service is not replaced because it is newer, or two versions of Drey would take turns in throwing out each other's service.

The age alone does not decide when a part is missing. If the service runs without a part that this Drey has, or that part did not start in it, the service is asked to hand over. Otherwise the plugin would have nobody to talk to. There is one exception: work never goes to an older program. A newer service that is needed stays, and the plugin and the settings page say that a newer Drey runs it.

The running service may also have a part that this Drey does not have. Either a second Drey with more plugins brought it, and replacing the service would take it away from that one. Or you have removed the plugin, and nobody will ever ask for the part again. `ServiceBuild` does not tell the two apart, so it goes by whether the service is needed, as in the exception above: a Drey is connected, a part has work, or the service is younger than two minutes and its Drey may be on the way.

| The part this Drey does not have | The service is needed | Nobody needs it |
|---|---|---|
| runs | It is used as it is, also when it is older. | It hands over to one with the parts there are. |
| did not start in the service | It is judged as if the part were not there, because nobody loses it. | It hands over as well. |

If the second Drey comes back later, it finds a service without its part and has it hand over in turn, unless this service is newer and needed. What is at work then goes on in the new service, as in [every handover](leaving-and-handing-over.md#the-order-of-the-end).

**3. The settings are written before the start.** A part begins its work while the service starts, and nobody can call it yet. So the plugin gets the chance to write the settings of its part into the file `config.json` first (`prepare`). What the part names as a secret is left out. It is sent only when the service answers.

**4. The service is started as a program of its own.** An installed Drey on Windows first copies what it needs into the service's own folder ([below](#the-folder-the-service-runs-from)). If that fails, the service runs from Drey's folder and the log says so. If it breaks down before it can write a log, `service-start.log` says why. Drey stops waiting as soon as the program is gone and nobody else is starting one, at the latest after two minutes.

**5. A part has only its own failure.** If one cannot get ready or cannot connect, its plugin learns why, and another part goes on. If no part has anything to start the service for, Drey starts none. Drey also waits for no part without a limit (`PartAsks`, `PLUGIN_PART_LIMITS_MS`): one that hangs has failed for itself, and at a quit it counts as having no work. It has 30 seconds to get ready and 60 to connect. If it connects later than that, it counts from then on, as long as the same service runs. A part whose plugin ends during the start is not connected any more.

**6. Your settings of the service have one writer at a time.** The running service writes them itself. Without one Drey does, and it holds the right to start meanwhile (`writeToHome`). A service that is just starting has read its settings already and would put its own copy back, so Drey waits until it is there, two minutes at most, and gives it the change. It waits in the same way for a service that runs and does not answer at the moment. If the change was not stored, the settings page shows the old value again and the reason.

### The plugin of a part is switched off

A start for the parts of this Drey never looks at such a part alone, and a Drey without any part starts nothing. So `LeftOnParts` looks once at every start, after all plugins have had their turn. The service tells the file each of its parts came from. If that file lies in a plugin folder of this Drey (`pluginOfPart`) and its plugin is switched off or removed, the part is to end.

```mermaid
flowchart TD
    F["A part of a plugin that is<br/>switched off or removed"] --> D{"Is another Drey<br/>connected?"}
    D -->|yes| K["It stays, and the row of<br/>the plugin says why"]
    D -->|no| W{"Has it sessions, or<br/>a reason to stay?"}
    W -->|"yes, or not certain"| Q{"You are asked"}
    Q -->|Cancel| K
    Q -->|End it| E
    W -->|no| E["It ends its work and stops.<br/>With the last part the service leaves"]
```

After your answer Drey looks again, because another Drey may have come meanwhile. The end itself takes its turn between two starts of the service, so no handover crosses it. Other parts go on in the same process (`ServiceHost.endPart`). Neither a restart nor the start with Windows brings the ended one back.

An older service does not say where its parts come from. Then Drey asks in every case, because the part may be another Drey's. The part of a plugin that is switched on and did not start is left alone, and so is one that came from the plugin folder of another Drey.

### The service starts

`runService` asks three questions in this order. Is there a service that answers? Can I have the right to start, that is, can I create `service.starting`? (It tries for two seconds, because a Drey may hold this right for a moment to write a setting, and once more after a last look for a service.) And, after I have it: is there really still no service? The third question is there because another one may have come up while the first two were answered.

If none of the parts it was started with can be loaded, for example because the plugin was removed, the service has nothing to do. It writes the reasons into its log and leaves, and it no longer starts with Windows. Your setting stays, and the next service with a part registers itself again (`leaveWithNothing`).

Otherwise `ServiceHost` goes through these steps:

| Order | What | Why here |
|---|---|---|
| 1 | The parts, all at the same time | What comes next shows their state |
| 2 | The settings of the service: background mode, log level, start with Windows | They hold before anybody can find the service |
| 3 | The door for control: stop, restart, log | It shows the state of the parts, so they must exist |
| 4 | `service.lock` | From here on the service can be found, and it is complete |
| 5 | The icon next to the clock | It finds the service through `service.lock` |
| 6 | Each part is told that the service can be found (`ready`), and takes up what waits for it | It may take a while, and nobody has to wait for it |

A part has 90 seconds for step 1. One that fails or takes longer is shown as failed, and the service runs without it.

After the start `ServiceHost` looks every five seconds whether something has changed: its settings, what its parts have to do (`tick`), and whether it is still needed.

### The line that says a Drey is here

`DreyPresence` keeps one connection to the service open. It serves both sides. The service counts these lines in `DreyRoutes` and so knows whether a Drey is there, and Drey notices by the end of its line that the service is gone. The service sends a sign of life over it every 25 seconds, because a line without any traffic is given up after five minutes. If the line breaks, Drey tries again every two seconds.

### The service is gone

```mermaid
flowchart TD
    L["The line is gone"] --> Q{"Is there a<br/>service.lock?"}
    Q -->|no| O["It left in order.<br/>Leave it alone"]
    Q -->|yes| A{"Does it<br/>answer?"}
    A -->|yes| F["Connect to it, perhaps<br/>it is a successor"]
    A -->|no| P{"Is its program<br/>still there?"}
    P -->|"yes, or not certain"| W["It is starting, leaving or<br/>stuck. Look again later"]
    P -->|no| C{"Fourth crash in<br/>ten minutes?"}
    C -->|no| S["Start it again"]
    C -->|yes| G["Give up and say so"]
```

*`ServiceLooks` answers the questions, `ServiceRevival` decides. There is no clock of its own: each failed try to open the line leads to one look. A start that fails also ends the tries.*

A service that is stuck is therefore never replaced. Drey cannot know whether it is still writing.

If you press *Stop*, Drey starts nothing again until you start the service yourself. Another Drey may do so. Then this one simply connects.

## What is written where

All of this is in the folder `.drey-engine` in your user folder.

| File | What | Built, checked, thrown away |
|---|---|---|
| `service.lock` | process, version, addresses, password, state of the parts | Written when the start is complete and whenever a part changes. Checked by knocking. Removed as the last step of an orderly end |
| `service.starting` | the number of the process that is starting | Created at the start and removed when the start is over. If its process is gone, or its number belongs to a younger program, the next start throws it away. Only one start at a time may do that: it holds `service.starting.taking` for this moment |
| `service.starting.mark` | Linux only: the start of the computer and the ticks from it to the start of that process | Written and removed with `service.starting`. It tells the process even after the clock was set, which a creation time does not. `service.lock` holds the same as `mark` |
| `config.json` | the settings that Drey sent, the service's own preferences, what a part keeps there, the password. No secret of a part | What Drey sends is written anew at each connection, the rest when it changes |
| `config.json.unreadable-…` | a copy of a `config.json` that could not be read | Made once for each such content. Nobody removes it |
| `runtime/` | what the service runs from, Windows only ([below](#the-folder-the-service-runs-from)) | Copied by Drey before a start, removed by the service when nobody uses it. The uninstaller removes it |
| `parts/<id>/` | the data of a part. Crew is older than the parts and has its files directly in the folder | The part decides |
| `start-service.vbs` | starts the service when you sign in to Windows, without a window | Written when *Start with Windows* is switched on |
| `service-start.log` | when each service started, what it prints while it starts, and later only what goes past its log, such as the error of a crash. How it ended stands there too, with the exit code, if the Drey that started it still runs. For a start that broke down before there was a log it is the only trace | Each start adds to it. When it is over 1 MB at a start, only the last half stays |
| `logs/` | what the service and its parts say, one file for each component and day | Kept for 14 days |
| `service.log` | the same lines, all together | When it grows over 1 MB, only the last half stays |

**The password** is made once and kept over restarts. It protects the service against web pages and other users of the computer, not against a program that may read your files.

### The folder the service runs from

The installer of an update ends each program that runs from Drey's folder. So on Windows an installed Drey copies the service into `runtime`:

| In `runtime/` | What | Its name changes when |
|---|---|---|
| `electron-<version>/` | Electron's program as `drey-service.exe`, and the two files it does not start without. About 260 MB | Drey takes a new Electron |
| `service/<hash>/` | the service, one file | the service changes |
| `parts/<id>/<hash>/` | the whole plugin that brought the part, without its settings. Of a plugin that Drey ships: its part and the native packages that one names | the plugin changes |
| `users/<pid>.json` | the versions the service runs from | |
| `users/<pid>.<hash>.json` | the versions a process runs from that a part started, and the program of the Drey whose service noted it last | the process runs from other versions as well |

**A version is whole or it is not there.** `ServiceRuntime` writes it under another name, checks it and renames it. At each start it checks it again, by the content or, for Electron's program, by the sizes, and replaces one that is damaged. It also runs the copied program for a moment, because a rule of the computer may forbid it. A part that cannot be copied stays out of the service until Drey starts again, so that no later start replaces the service for want of it.

**It is copied and not linked.** A link is the same file as the one in Drey's folder, and the service would read what the installer writes there.

**Nothing of another place comes in.** Only a plugin in a plugin folder of Drey is copied, and none that contains a link or uses a file from outside. The folder has the rights of the home it lies in.

**It is cleaned by the service.** Every hour `RuntimeCleaning` removes a version that no running process has noted as its own, that the start with Windows does not name, and that is older than an hour. A service that cannot note itself removes nothing and says so in its log.

**A process that outlives the service keeps its files.** A part that starts one says so with `keepFiles` (`ServicePartContext`), and the versions stay until that process ends. A note and a round of cleaning take turns (`RuntimeUsers`), so a version is never noted while it is being removed. If the service runs from Drey's folder, the answer is no, because the next update replaces the files there, and the part does without such a process. An update leaves the process alone. The uninstaller of the Drey that the note names ends it, if its program lies in `runtime` and no other Drey's service is there. While anything else runs from `runtime`, the folder stays.

The icon and the window are Drey's program and need all of it, so they still run from Drey's folder.

## Rules for changes

| Rule | Why | Held by |
|---|---|---|
| **`service.lock` comes last at the start and goes last at the end.** | Drey would find half a service, or take an orderly end for a crash. | `service-host.spec.ts` |
| **Only one service starts.** | Two would do the same work twice. | `boot-claim.spec.ts` |
| **Drey never ends a service by force.** It asks. Only the uninstaller ends one that does not leave, and what its parts left running. | No part could write down what is to go on. | *nothing* |
| **The work of a part is never ended without a yes, and no part while another Drey is connected.** | Agents would be cut off, perhaps those of the other Drey. | `left-on-parts.spec.ts` |
| **Only a crash starts the service again.** | You press Stop, and it is back. | `electron/service/service-revival.spec.ts` |
| **A `config.json` that cannot be read is not written over.** | You would lose your settings and what the parts keep there. | `file-config-unreadable.spec.ts` |
| **The service and its parts use nothing in Drey's folder.** | It is gone during an update. | `service-runtime.process.spec.ts` |
| **A version in `runtime` goes only when nobody uses it.** | The service would miss a file it reads late. | `runtime-cleaning.spec.ts` |
| **No secret in `config.json`.** | It is a text file that is easily copied somewhere. | `config-secrets.spec.ts` |

## Where a change goes

**Another part of the service:** it has two halves. In Drey the plugin registers a `PluginServicePart` with `ctx.service.register` (`shared/plugin-api/plugin-service.ts`): what it gets ready, how it connects, how much work it has. It asks for the start with `start` of the link it gets back. In the service runs its `ServicePart` (`shared/plugin-api/service-part.ts`), in a file that lies in Drey's own build or in a plugin folder of Drey. The head of each of these two files says what is promised. `ServiceHost` starts it before `service.lock` is written and shows the state its `components` answer. Its `keepsAlive` decides whether it keeps the service awake.

**Another setting:** decide first whose it is, because each key of `config.json` has one owner. A preference of the service itself, such as background mode or the number of heavy tasks, belongs to the service: `shared/service-settings.ts`, written through `ServicePreferences`. Everything else belongs to a part: what its plugin keeps in Drey is handed over at each connection, and the rest Drey never writes. A part names its keys and passwords as `secrets`, or they land in the file.

## Architecture decisions

- [Drey Service as a shipped background program](../../../09_architecture_decisions/0092-drey-service-the-shipped-background-process.md)
- [Drey Service is Drey's, a plugin adds its part](../../../09_architecture_decisions/0145-drey-service-is-dreys-a-plugin-adds-its-part.md)
- [Drey Service runs from a folder of its own](../../../09_architecture_decisions/0164-drey-service-runs-from-a-folder-of-its-own.md) (proposed)
