# Drey Service

Drey Service is Drey's one background process. It does no work of its own: the work comes in as **parts**, which plugins bring, and the service starts them, keeps them running and ends them. So work can go on after the window has closed, and Drey needs to know nothing about what the work is.

This page opens the block *Drey Service* of [Drey](../../README.md#5-building-block-view). It is not part of the core. It stands beside it as a process of its own, and the core holds its other half.

| Page | The question |
|---|---|
| [How Drey and the service find each other](starting-and-finding.md) | How does Drey find the service, how does it start one, and how does it notice that the service is gone? |
| [How the service leaves](leaving-and-handing-over.md) | When does the service leave, in which order does it let go, and how does it hand over? |

## Introduction and goals

Some work takes longer than somebody wants to keep a window open. If each plugin started a background process for it, there would be several, each with a lock file, a log and an icon of its own, and nobody would know which of them is still running. Drey has one instead, and it is visible: an icon, a window, a page in the settings.

| Term | Meaning |
|---|---|
| Part | what a plugin runs in the service, behind the contract [`ServicePart`](../../../../shared/plugin-api/service-part.ts) |
| Shell | Drey's own code of the service, everything that is not a part |
| Background mode | the switch that lets the service outlive Drey. It is off until the owner switches it on |
| Handover | an older service passes its work to a new one that takes its place |

Today two plugins bring a part: Crew, the plugin for coding agents, and the [Terminal](../plugins/terminal/README.md). That is a fact and not a rule.

## Context and scope

**It is responsible for**

- one service for each user of the computer, and that Drey finds it again;
- starting, asking and ending the parts, so that one that fails or hangs stops no other;
- the settings, the log and the state of the service;
- background mode, the start with Windows, and leaving when nobody needs the service;
- the handover to a newer service;
- the icon next to the clock and the service window.

**It is not responsible for**

- what a part does, which data it keeps and how it passes its work on: the part;
- what a part may read of the notes: the [read point](../read-point/README.md) decides, and the service hands its answer on (`partNotes`);
- which skills there are: Drey keeps them, and the service reads the versions in use and judges their folders at each read (`SkillsForAgents`, [ADR-0235](../../../09_architecture_decisions/0235-drey-owns-the-skills-and-agents-read-the-version-in-use.md));
- access of other programs to the notes over MCP: the [MCP server](../mcp-server/README.md);
- calls to models, simple local ones included: the [model connection](../model-connection/README.md).

**MCP and models.** Both belong to Drey, and both run in Drey's main process. They end with Drey. **Target:** the MCP server moves into the service as a part that Drey brings itself, so that other programs reach the notes without an open window. The contract allows such a built-in part. **Today:** it is not built ([ADR-0145](../../../09_architecture_decisions/0145-drey-service-is-dreys-a-plugin-adds-its-part.md)). The service window only shows whether the local model server answers (`LocalModelProbe`). It sends no request to a model.

## Solution strategy

**The service knows no plugin.** The shell imports none. It gets the file of each part on its command line, loads it, and from then on asks it a fixed set of questions: what is your state, do you need me, can you hand over, stop. What the owner sees of a part comes from the part as well, in finished words.

**A part has two halves.** One runs in Drey, in the plugin, and knows the owner's settings. The other runs in the service and does the work. Drey connects the two and stays out of what they say to each other.

**Drey starts the service, a plugin never does.** A plugin asks for a start. One start then serves the parts of all plugins, and nobody has to agree with anybody.

**Without a part there is no service.** Drey starts none, and Settings has no page *Drey Service*. A part that is not needed yet does not start it either: the one of the Terminal asks for it with the first terminal. A service that can load none of its parts leaves again.

## Building block view

![Drey's side of the service and the quit question; below them the shell with the parts and the decision to stay; below that the control door, the settings and the window processes](parts.svg)

*The top row runs in Drey's main process, everything below it in the service.*

### `DreyService`: Drey's side

`DreyService` keeps the parts that plugins registered. It decides that there is a service at all, and it makes one start out of all requests. Plugins see it as `ctx.service`. `ServiceStart` carries out the start, `ServiceRevival` brings a crashed service back, and `ServiceControl` answers the settings page. When a plugin ends, its part leaves with it.

### `serviceQuitGuard`: the question before Drey closes

With background mode off, the service follows Drey. `serviceQuitGuard` asks every part how much work would end with it, and if there is any, it asks the owner before the window closes.

### `ServiceHost`: the shell

`ServiceHost` puts the service together: the parts, the settings, the door for control, the lock file and the icon, in this order. Every five seconds it looks whether something changed. It also carries out the end, and there the order matters even more ([How the service leaves](leaving-and-handing-over.md#the-order-of-the-end)).

### `ServiceParts`: the parts as one

`ServiceParts` asks all parts at once or one after the other, and turns their answers into one. Each call has a limit (`PART_LIMITS_MS`). A part that throws, refuses or takes too long is written into the log, and the others get their turn. It also refuses a part that cannot run beside the others: one with a name that is taken, or one built for another major version of the plugin SDK.

### `ServiceStay`: stay or leave

`ServiceStay` answers one question: may the service leave now? It knows whether a Drey is connected, whether a part has a reason to stay, and which mode is on. It does not know how to leave.

### `ControlServer`: the door

`ControlServer` listens only on this computer, on a free port, and asks for the service's password on every request. Drey and the service window use it for the state, the settings, the log, stop, restart and handover. The uninstaller of Drey uses it to stop the service of the Drey it removes (`build/stop-drey-service.ps1`), and the installer to say that Drey is about to be replaced (`build/announce-update.ps1`). A part that talks to its other half opens a port of its own.

### `FileConfigStore`: the shared settings

`FileConfigStore` keeps `config.json`. Each key in it has one owner: the shell, or one part, whose keys carry its name (`PartSettings`). What a part names as a secret stays in memory and never reaches the file. After a start without Drey the service therefore has no secrets until a Drey connects.

One part may own the folder of the service and write its keys without a prefix. It says so when it registers (`ownsHome`). The home remembers the id of its owner in its settings (`service.homeOwner`, [`home-owner.ts`](../../../../packages/drey-service/src/home-owner.ts)), so the order in which plugins start decides nothing. Any other part that asks for the home stays out of the service and hears why, also while the owner is switched off or removed. Drey looks at every start, and the shell checks the same when it loads the parts.

A home from before this note belongs to the part that knows settings lying there. Such a part names its old keys when it registers (`homeKeys`). When nobody names one of them, nobody gets the home, and the error says which line the user can add to the settings by hand; only a home without any settings of a part goes to the first that asks. Crew is the owner today, because its files are older than the parts.

### `ServiceRuntime` and `RuntimeCleaning`: the service's own folder

An installed Drey on Windows does not start the service from its own folder, because the installer of an update ends every program there and replaces the files. `ServiceRuntime`, in Drey, copies what the service needs into `runtime` in the home of the service, and the start uses the copies. A part that comes with Drey is copied too, with the native packages it names. `RuntimeCleaning`, in the service, removes the versions nobody uses any more. [What is written where](starting-and-finding.md#the-folder-the-service-runs-from) shows the folder. On Linux, where an update ends no running program, and in a checkout the service runs from Drey's files.

### `WindowProcesses`: icon and window

`WindowProcesses` starts the icon as a process of its own from Drey's program file. It starts it again when it dies, each time after a longer pause, and gives up after five failures. While an update replaces Drey it starts none. See [below](#the-icon-and-the-window).

## Runtime view

### How a part joins

```mermaid
sequenceDiagram
    participant P as Plugin in Drey
    participant D as DreyService
    participant H as ServiceHost
    participant W as The part in the service
    P->>D: register: id, file, what it needs
    P->>D: start
    D->>P: prepare your settings
    D->>H: start, with the file of each part
    H->>H: load each file, check it
    H->>W: start, with folder, settings, log, access to notes
    W-->>H: running
    H->>H: write the lock file
    H->>W: ready: you can be reached
    D->>P: connect to this service
```

*The plugin gives two things: its half in Drey ([`PluginServicePart`](../../../../shared/plugin-api/plugin-service.ts)) and the path of a file that exports the other half as `servicePart`.*

A part gets a folder for its data, its own section of the settings, a way to write into the log, the service's password for a port of its own, the read point's answer to what it may read, and the owner's skills for its agents (`PartContexts`). When it starts a process that outlives the service, it can have the files of that process kept (`keepFiles`). It gets nothing of another part.

The file of a part must lie in Drey's own build, in a plugin folder of Drey, or among the copies of plugins in the service's own folder. A copy is loaded only while the plugin it was made from is there. This guards against a wrong file, not against an attacker: a part runs with all rights of the user, as every plugin does.

A new version of one part makes the whole service hand over, because all parts live in one process. For the same reason a crash or an endless loop in one part takes the others with it. No limit helps against that.

### Start with Windows

The switch *Start with Windows* belongs to background mode. Switching it on switches background mode on as well, and without background mode nothing starts at sign-in. A part can say that it has nothing to do before Drey runs (`startsWithWindows`), as the Terminal does.

`AppliedSettings` applies it: `setAutostart` writes a small script into the folder of the service and names it in the user's list of programs that Windows starts at sign-in. Windows runs the script, and it starts the service without a window. Four things take the entry away again:

- the switch;
- the uninstaller of Drey;
- a Drey that starts and has no plugin with a part that needs it any more, because the last one was switched off or removed (`endUnneededAutostart`);
- a service that can load none of its parts, because their files are gone.

In the third case the switch goes off as well. A plugin that is switched on again does not bring the start with Windows back, you switch it on yourself. Drey does this once all plugins have had their turn, so it takes effect with the restart that the change of a plugin needs anyway. It leaves the entry alone in these cases:

- A plugin failed to start, needs a newer Drey, or lies on the disk and cannot be read. That may be the one with the part. A plugin whose folder is not there counts as removed.
- The part of a plugin that is switched off stays in the running service, because another Drey is connected or you kept it (`LeftOnParts`).
- The entry starts the service of another Drey. `autostartOwner` tells a Drey by its program, or by its service file where the service is not a copy, and by its plugins folder, so a second checkout on the same data does not touch the entry of the first.
- A second Drey runs on the same data. It leaves the entry to the first.

When the program or the service file of the other Drey, or every part its entry names, is gone from the disk, the entry can start nothing and goes too, unless a service still runs. So an entry does not outlive a Drey that was moved or deleted. A drive that is not connected does not count as gone.

An entry that Windows keeps is logged and shown as an error, and the next start of Drey tries again.

In the fourth case no Drey is there to ask. The entry goes and the switch stays, until the next start of Drey settles it.

A service that Windows has started runs without Drey. It has the settings from its file and no secrets.

It exists for Windows only.

### The icon and the window

While the service runs, Drey's icon sits next to the clock with a dot.

| Dot | Means |
|---|---|
| green | The service runs. A part that rests counts as well. |
| amber | A part says that something waits for you. |
| red | Something in it has failed or did not start, or the service does not answer. The icon says what when the pointer is on it. |
| grey | The service has gone. A few seconds later the icon goes too. |

`trayVerdictOf` decides the colour, from the lock file and from what the service says about itself. Red comes before amber.

A part can also give news (`ServiceNotice`), so that you hear of it while Drey is closed. `PartNotices` shows each piece once as a notification without a sound, and one about the same thing takes the place of the earlier one. What a part lists at the very first look counts as told, and of many new ones only the newest few come. What was told, and where a notification that still stands leads, is kept in a small file without any title (`NoticeFile`). So a restart of the icon repeats nothing, loses nothing that came meanwhile, and a click on an older notification still opens the right thing. A click on the notification starts Drey or brings it forward, with the part and a word of that part on Drey's command line. Any program can write such a line, so Drey takes the word as data: it goes only to the plugin that brought the part, which looks it up among what it knows (`ctx.app.onOpenRequest`). Without the icon there are no notifications. Only an installed Drey shows them, because Windows has to know their sender and only the uninstaller takes that entry away again.

A click on the icon opens the service window (`ServiceWindowController`). It has three pages: the components of the parts, their sessions, and the log. The sessions come from each part itself, with its own words around them, over an interface the contract describes (`ServicePartSessions`). The menu of the icon (`TrayController`) opens Drey, starts the service with Windows or ends it.

What stands there about a part, the part says itself ([`ServicePartView`](../../../../shared/plugin-api/service-view.ts)): the name, the line and the buttons of each component, blocks of figures below them, entries for the menu, and its rows in the settings. The shell asks for it with `GET /view` and sends a choice back with `POST /parts/<id>/choose`. It takes nothing unchecked: a piece that is not as the contract says is left out and logged once, and a row of another part's component is none. While a part does not answer, its last good view stands. A choice that asks first is taken to the part only when the window has said that the user agreed. `PartLooks` puts it together with the state the shell knows. While the service is gone, it draws what the part has said for that case. A part that says nothing is shown by the names of its components.

Icon and window hold nothing but which news were told. Every number comes from the service, and every press goes back to it. So a crash of the icon harms no work, and hiding it in the settings does not stop the service.

## Architecture decisions

| Decision | What it settles here |
|---|---|
| [ADR-0092](../../../09_architecture_decisions/0092-drey-service-the-shipped-background-process.md) | There is one background process, it is visible, and how long it stays |
| [ADR-0145](../../../09_architecture_decisions/0145-drey-service-is-dreys-a-plugin-adds-its-part.md) | The service is Drey's, and how a plugin gets work into it |
| [ADR-0141](../../../09_architecture_decisions/0141-one-read-point.md) | A part reads notes only by the one place that judges it |
| [ADR-0164](../../../09_architecture_decisions/0164-drey-service-runs-from-a-folder-of-its-own.md) (proposed) | On Windows the service runs from its own folder, and an update that does not change it leaves it alone |

## Risks and technical debt

- **A plugin that is switched off can still run in the service.** Its part ends [at the next start of Drey](starting-and-finding.md#the-plugin-of-a-part-is-switched-off), unless another Drey is connected or you keep it. And if you never open Drey again after the switch, the service still comes at sign-in. See [Start with Windows](#start-with-windows).
- **All parts share one process.** See [How a part joins](#how-a-part-joins).
